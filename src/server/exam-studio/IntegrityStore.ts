import "server-only";
import { randomUUID } from "node:crypto";
import { transaction } from "@/server/database/Postgres";
import { AttemptError } from "./ExamAttemptStore";
import type { IntegrityEventType, IntegrityReviewStatus } from "@/features/exam-studio/integrity/contracts";

export const IntegrityStore = {
  async record(userId: string, sessionId: string, applicationId: string, attemptId: string, eventType: IntegrityEventType, clientTimestamp: string) {
    return transaction(async client => {
      const session = await client.query<{family_id: string}>("SELECT COALESCE(family_id,id) AS family_id FROM refresh_tokens WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE", [sessionId, userId]);
      if (!session.rowCount) throw new AttemptError("AUTH_REQUIRED", 401);
      const row = await client.query<{started_at: Date; deadline_at: Date | null; last_activity_at: Date; status: string; app_status: string; participant_status: string; session_id: string; reconnect_policy: string; reconnect_grace_seconds: number}>(
        `SELECT t.started_at,t.deadline_at,t.last_activity_at,t.status,t.session_id,a.reconnect_policy,a.reconnect_grace_seconds,a.status AS app_status,p.status AS participant_status
         FROM exam_studio_application_attempts t JOIN exam_studio_applications a ON a.id=t.application_id
         JOIN exam_studio_application_participants p ON p.id=t.participant_id
         WHERE t.id=$1 AND t.application_id=$2 AND t.user_id=$3 AND p.user_id=$3
         FOR UPDATE OF t FOR SHARE OF a,p`, [attemptId, applicationId, userId]);
      const attempt = row.rows[0];
      if (!attempt || attempt.participant_status !== "accepted") throw new AttemptError("NOT_FOUND", 404);
      if (attempt.reconnect_policy === "single_session_lock" && attempt.session_id !== session.rows[0].family_id) throw new AttemptError("SESSION_LOCKED", 409);
      const check = await client.query<{now: Date; total: number; recent: number}>(
        `SELECT clock_timestamp() AS now, count(*)::int AS total,
         count(*) FILTER (WHERE server_recorded_at > clock_timestamp() - interval '1 second')::int AS recent
         FROM exam_studio_integrity_events WHERE attempt_id=$1`, [attemptId]);
      const {now, total, recent} = check.rows[0];
      if (attempt.status !== "in_progress" || attempt.app_status !== "open" || now < attempt.started_at || (attempt.deadline_at && now >= attempt.deadline_at)) throw new AttemptError("ATTEMPT_TERMINAL", 409);
      if (attempt.reconnect_policy === "allow_resume_within_grace" && now.getTime() - attempt.last_activity_at.getTime() > attempt.reconnect_grace_seconds * 1000) throw new AttemptError("RECONNECT_GRACE_EXPIRED", 409);
      const timestamp = new Date(clientTimestamp);
      if (timestamp < attempt.started_at || timestamp.getTime() > now.getTime() + 60_000) throw new AttemptError("INVALID_INPUT", 400);
      if (total >= 300 || recent >= 5) throw new AttemptError("RATE_LIMITED", 429);
      const result = await client.query("INSERT INTO exam_studio_integrity_events (id,attempt_id,event_type,client_timestamp) VALUES ($1,$2,$3,$4) RETURNING id,server_recorded_at", [randomUUID(), attemptId, eventType, timestamp]);
      return result.rows[0];
    });
  },

  async timeline(ownerId: string, sessionId: string, applicationId: string) {
    return transaction(async client => {
      const session = await client.query("SELECT 1 FROM refresh_tokens WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE", [sessionId, ownerId]);
      if (!session.rowCount) throw new AttemptError("AUTH_REQUIRED", 401);
      const app = await client.query("SELECT id FROM exam_studio_applications WHERE id=$1 AND owner_id=$2 FOR SHARE", [applicationId, ownerId]);
      if (!app.rowCount) throw new AttemptError("NOT_FOUND", 404);
      const attempts = await client.query("SELECT id,participant_id,user_id,attempt_number,status FROM exam_studio_application_attempts WHERE application_id=$1 ORDER BY started_at DESC LIMIT 100", [applicationId]);
      const ids = attempts.rows.map(row => row.id);
      const events = await client.query("SELECT id,attempt_id,event_type,client_timestamp,server_recorded_at FROM exam_studio_integrity_events WHERE attempt_id=ANY($1::uuid[]) ORDER BY server_recorded_at,id", [ids]);
      const reviews = await client.query("SELECT id,attempt_id,reviewer_user_id,status,rationale,created_at FROM exam_studio_integrity_reviews WHERE attempt_id=ANY($1::uuid[]) ORDER BY created_at,id", [ids]);
      return {attempts: attempts.rows, events: events.rows, reviews: reviews.rows};
    });
  },

  async review(ownerId: string, sessionId: string, applicationId: string, attemptId: string, status: IntegrityReviewStatus, rationale: string) {
    return transaction(async client => {
      const session = await client.query("SELECT 1 FROM refresh_tokens WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE", [sessionId, ownerId]);
      if (!session.rowCount) throw new AttemptError("AUTH_REQUIRED", 401);
      const attempt = await client.query(`SELECT t.id FROM exam_studio_application_attempts t JOIN exam_studio_applications a ON a.id=t.application_id
        WHERE t.id=$1 AND t.application_id=$2 AND a.owner_id=$3 FOR UPDATE OF t FOR SHARE OF a`, [attemptId, applicationId, ownerId]);
      if (!attempt.rowCount) throw new AttemptError("NOT_FOUND", 404);
      if (status === "invalidated") {
        await client.query("UPDATE exam_studio_application_attempts SET status='invalidated', finalized_at=COALESCE(finalized_at,clock_timestamp()), revision=revision+1 WHERE id=$1 AND status <> 'invalidated'", [attemptId]);
      }
      const result = await client.query("INSERT INTO exam_studio_integrity_reviews (id,attempt_id,reviewer_user_id,status,rationale) VALUES ($1,$2,$3,$4,$5) RETURNING id,created_at", [randomUUID(), attemptId, ownerId, status, rationale.trim()]);
      return result.rows[0];
    });
  },
};
