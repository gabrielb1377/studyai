import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { ExamInput, ParticipantQuestion } from "@/features/exam-studio/contracts";
import type { QuestionInput } from "@/features/exam-studio/authoring";
import { ATTEMPT_CONTRACT_VERSION, validateAttemptAnswer, type AttemptAnswer, type AttemptSnapshot } from "@/features/exam-studio/attempts/contracts";
import type { ExamApplicationStatus, LateEntryPolicy, ReconnectPolicy } from "@/features/exam-studio/applications/contracts";
import { transaction } from "@/server/database/Postgres";
import { secureHash } from "@/server/security/Crypto";
import { projectQuestion } from "./validation";
import { attemptDisposition, startWindow } from "./attempt-policy";

export class AttemptError extends Error {
  constructor(readonly code: string, readonly status: number, readonly revision?: number) {
    super(code);
  }
}

type Access = {
  id: string; owner_id: string; exam_version_id: string; status: ExamApplicationStatus;
  opens_at: Date | null; closes_at: Date | null; duration_minutes: number | null; max_attempts: number;
  late_entry_policy: LateEntryPolicy; reconnect_policy: ReconnectPolicy; reconnect_grace_seconds: number;
  participant_id: string; session_family: string;
};
type Attempt = {
  id: string; application_id: string; exam_version_id: string; participant_id: string; user_id: string;
  attempt_number: number; status: AttemptSnapshot["status"]; started_at: Date; deadline_at: Date | null;
  submitted_at: Date | null; finalized_at: Date | null; last_saved_at: Date | null; last_activity_at: Date;
  session_id: string; revision: number; answers: Record<string, AttemptAnswer>; start_key: string; start_hash: string;
};

async function access(client: PoolClient, userId: string, sessionId: string, applicationId: string): Promise<Access> {
  const session = await client.query<{ id: string; family_id: string }>(
    "SELECT id, COALESCE(family_id, id) AS family_id FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE",
    [sessionId, userId],
  );
  if (!session.rows[0]) throw new AttemptError("AUTH_REQUIRED", 401);
  const app = await client.query<Omit<Access, "participant_id" | "session_family">>(
    `SELECT id, owner_id, exam_version_id, status, opens_at, closes_at, duration_minutes, max_attempts,
            late_entry_policy, reconnect_policy, reconnect_grace_seconds
     FROM exam_studio_applications WHERE id = $1 FOR SHARE`, [applicationId],
  );
  if (!app.rows[0]) throw new AttemptError("NOT_FOUND", 404);
  const participant = await client.query<{ id: string }>(
    `SELECT id FROM exam_studio_application_participants
     WHERE application_id = $1 AND user_id = $2 AND status = 'accepted' FOR SHARE`,
    [applicationId, userId],
  );
  if (!participant.rows[0]) throw new AttemptError("NOT_FOUND", 404);
  return { ...app.rows[0], participant_id: participant.rows[0].id, session_family: session.rows[0].family_id };
}

async function now(client: PoolClient): Promise<Date> {
  return (await client.query<{ at: Date }>("SELECT clock_timestamp() AS at")).rows[0].at;
}

async function lockedAttempt(client: PoolClient, accessRow: Access, userId: string, attemptId: string): Promise<Attempt> {
  const result = await client.query<Attempt>(
    `SELECT * FROM exam_studio_application_attempts
     WHERE id = $1 AND application_id = $2 AND user_id = $3 AND participant_id = $4 FOR UPDATE`,
    [attemptId, accessRow.id, userId, accessRow.participant_id],
  );
  if (!result.rows[0]) throw new AttemptError("NOT_FOUND", 404);
  return result.rows[0];
}

async function questions(client: PoolClient, accessRow: Access): Promise<AttemptSnapshot["questions"]> {
  const version = await client.query<{ payload: ExamInput }>(
    "SELECT payload FROM exam_studio_exam_versions WHERE id = $1 AND owner_id = $2",
    [accessRow.exam_version_id, accessRow.owner_id],
  );
  const items = version.rows[0]?.payload.items;
  if (!Array.isArray(items)) throw new AttemptError("INVALID_REFERENCE", 409);
  const rows = await client.query<{ id: string; payload: QuestionInput }>(
    "SELECT id, payload FROM exam_studio_question_versions WHERE owner_id = $1 AND id = ANY($2::uuid[])",
    [accessRow.owner_id, items.map((item) => item.questionVersionId)],
  );
  const byId = new Map(rows.rows.map((row) => [row.id, row.payload]));
  return items.map((item) => {
    const question = byId.get(item.questionVersionId);
    if (!question) throw new AttemptError("INVALID_REFERENCE", 409);
    return { itemId: item.id, questionVersionId: item.questionVersionId, maxUnits: item.maxUnits, question: projectQuestion(question) };
  });
}

function snapshot(attempt: Attempt, items: AttemptSnapshot["questions"], serverNow: Date): AttemptSnapshot {
  return {
    contractVersion: ATTEMPT_CONTRACT_VERSION, attemptId: attempt.id, applicationId: attempt.application_id,
    examVersionId: attempt.exam_version_id, participantId: attempt.participant_id, attemptNumber: attempt.attempt_number,
    status: attempt.status, startedAt: attempt.started_at.toISOString(), deadlineAt: attempt.deadline_at?.toISOString() ?? null,
    submittedAt: attempt.submitted_at?.toISOString() ?? null, lastSavedAt: attempt.last_saved_at?.toISOString() ?? null,
    revision: attempt.revision, serverNow: serverNow.toISOString(), answers: attempt.answers,
    questions: serverNow.getTime() < attempt.started_at.getTime() ? [] : items,
  };
}

async function enforceState(client: PoolClient, app: Access, attempt: Attempt, sessionId: string, serverNow: Date) {
  if (attempt.status !== "in_progress") return attempt;
  const disposition = attemptDisposition(app.status, attempt.deadline_at, serverNow);
  if (disposition === "expired") {
    const result = await client.query<Attempt>(
      `UPDATE exam_studio_application_attempts SET status = 'expired', finalized_at = clock_timestamp(), revision = revision + 1
       WHERE id = $1 RETURNING *`, [attempt.id],
    );
    return result.rows[0];
  }
  if (disposition === "paused") throw new AttemptError("APPLICATION_PAUSED", 409);
  if (app.reconnect_policy === "single_session_lock" && attempt.session_id !== sessionId) {
    throw new AttemptError("SESSION_LOCKED", 409);
  }
  if (app.reconnect_policy === "allow_resume_within_grace" &&
      serverNow.getTime() - attempt.last_activity_at.getTime() > app.reconnect_grace_seconds * 1000) {
    throw new AttemptError("RECONNECT_GRACE_EXPIRED", 409);
  }
  return attempt;
}

export const ExamAttemptStore = {
  async start(userId: string, sessionId: string, applicationId: string, requestId: string) {
    return transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('ex2b-start'), hashtext($1))", [userId]);
      const app = await access(client, userId, sessionId, applicationId);
      const requestHash = secureHash({ applicationId });
      const replay = await client.query<Attempt>(
        "SELECT * FROM exam_studio_application_attempts WHERE user_id = $1 AND start_key = $2 FOR UPDATE",
        [userId, requestId],
      );
      if (replay.rows[0]) {
        if (replay.rows[0].start_hash !== requestHash || replay.rows[0].application_id !== applicationId) {
          throw new AttemptError("IDEMPOTENCY_CONFLICT", 409);
        }
        const checked = await enforceState(client, app, replay.rows[0], app.session_family, await now(client));
        return snapshot(checked, await questions(client, app), await now(client));
      }
      const current = await client.query<Attempt>(
        `SELECT * FROM exam_studio_application_attempts WHERE application_id = $1 AND user_id = $2
         AND status = 'in_progress' FOR UPDATE`, [applicationId, userId],
      );
      if (current.rows[0]) {
        const checked = await enforceState(client, app, current.rows[0], app.session_family, await now(client));
        if (checked.status === "in_progress") throw new AttemptError("ALREADY_IN_PROGRESS", 409);
        // Continue na mesma transação: a nova chave deve identificar a nova
        // tentativa, inclusive quando a resposta inicial for perdida e repetida.
      }
      const at = await now(client);
      const window = startWindow({
        status: app.status, opensAt: app.opens_at, closesAt: app.closes_at,
        durationMinutes: app.duration_minutes, lateEntryPolicy: app.late_entry_policy,
      }, at);
      if (!window.allowed) throw new AttemptError(window.reason, 409);
      const count = await client.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM exam_studio_application_attempts WHERE application_id = $1 AND user_id = $2",
        [applicationId, userId],
      );
      if (count.rows[0].count >= app.max_attempts) throw new AttemptError("ATTEMPT_LIMIT", 409);
      const result = await client.query<Attempt>(
        `INSERT INTO exam_studio_application_attempts
         (id, application_id, exam_version_id, participant_id, user_id, attempt_number, started_at, deadline_at, session_id, start_key, start_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [randomUUID(), applicationId, app.exam_version_id, app.participant_id, userId, count.rows[0].count + 1,
          window.startsAt, window.deadline, app.session_family, requestId, requestHash],
      );
      return snapshot(result.rows[0], await questions(client, app), await now(client));
    });
  },

  async latest(userId: string, sessionId: string, applicationId: string) {
    return transaction(async (client) => {
      const app = await access(client, userId, sessionId, applicationId);
      const result = await client.query<Attempt>(
        `SELECT * FROM exam_studio_application_attempts WHERE application_id = $1 AND user_id = $2
         ORDER BY attempt_number DESC LIMIT 1 FOR UPDATE`, [applicationId, userId],
      );
      if (!result.rows[0]) return null;
      const at = await now(client);
      const checked = await enforceState(client, app, result.rows[0], app.session_family, at);
      if (checked.status === "in_progress") {
        await client.query("UPDATE exam_studio_application_attempts SET last_activity_at = clock_timestamp() WHERE id = $1", [checked.id]);
      }
      return snapshot(checked, await questions(client, app), at);
    });
  },

  async read(userId: string, sessionId: string, applicationId: string, attemptId: string) {
    return transaction(async (client) => {
      const app = await access(client, userId, sessionId, applicationId);
      const attempt = await lockedAttempt(client, app, userId, attemptId);
      const at = await now(client);
      const checked = await enforceState(client, app, attempt, app.session_family, at);
      if (checked.status === "in_progress") {
        await client.query("UPDATE exam_studio_application_attempts SET last_activity_at = clock_timestamp() WHERE id = $1", [attemptId]);
      }
      return snapshot(checked, await questions(client, app), at);
    });
  },

  async authorizedAsset(userId: string, sessionId: string, applicationId: string, attemptId: string, fileId: string) {
    const result = await transaction(async (client) => {
      const app = await access(client, userId, sessionId, applicationId);
      const attempt = await lockedAttempt(client, app, userId, attemptId);
      const checked = await enforceState(client, app, attempt, app.session_family, await now(client));
      if (checked.status !== "in_progress" || checked.started_at.getTime() > (await now(client)).getTime()) return null;
      const items = await questions(client, app);
      const asset = items.flatMap((item) => item.question.assets).find((item) => item.fileId === fileId);
      return asset ? { ownerId: app.owner_id, asset } : null;
    });
    if (!result) throw new AttemptError("NOT_FOUND", 404);
    return result;
  },

  async write(userId: string, sessionId: string, applicationId: string, attemptId: string, requestId: string,
    expectedRevision: number, action: "save" | "submit", answers?: Record<string, unknown>) {
    const result = await transaction(async (client) => {
      const app = await access(client, userId, sessionId, applicationId);
      const attempt = await lockedAttempt(client, app, userId, attemptId);
      const requestHash = secureHash({ action, expectedRevision, answers });
      const prior = await client.query<{ request_hash: string; operation: string }>(
        "SELECT request_hash, operation FROM exam_studio_attempt_operations WHERE attempt_id = $1 AND request_key = $2",
        [attemptId, requestId],
      );
      if (prior.rows[0] && (prior.rows[0].request_hash !== requestHash || prior.rows[0].operation !== action)) {
        throw new AttemptError("IDEMPOTENCY_CONFLICT", 409);
      }
      const checked = await enforceState(client, app, attempt, app.session_family, await now(client));
      const items = await questions(client, app);
      if (prior.rows[0]) return { value: snapshot(checked, items, await now(client)) };
      if (checked.status !== "in_progress") return { value: snapshot(checked, items, await now(client)), terminal: true };
      if (checked.started_at.getTime() > (await now(client)).getTime()) throw new AttemptError("NOT_STARTED", 409);
      if (checked.revision !== expectedRevision) throw new AttemptError("REVISION_CONFLICT", 409, checked.revision);
      if (action === "save") {
        const map = new Map(items.map((item) => [item.itemId, item.question]));
        for (const [id, answer] of Object.entries(answers ?? {})) {
          const question = map.get(id) as ParticipantQuestion | undefined;
          if (!question || !validateAttemptAnswer(question, answer)) throw new AttemptError("INVALID_ANSWER", 400);
        }
      }
      const updated = await client.query<Attempt>(
        action === "save"
          ? `UPDATE exam_studio_application_attempts SET answers = answers || $2::jsonb,
               revision = revision + 1, last_saved_at = clock_timestamp(), last_activity_at = clock_timestamp()
             WHERE id = $1 AND (deadline_at IS NULL OR deadline_at > clock_timestamp()) RETURNING *`
          : `UPDATE exam_studio_application_attempts SET status = 'submitted', revision = revision + 1,
               submitted_at = clock_timestamp(), finalized_at = clock_timestamp(), last_activity_at = clock_timestamp()
             WHERE id = $1 AND (deadline_at IS NULL OR deadline_at > clock_timestamp()) RETURNING *`,
        action === "save" ? [attemptId, JSON.stringify(answers ?? {})] : [attemptId],
      );
      if (!updated.rows[0]) {
        const expired = await client.query<Attempt>(
          "UPDATE exam_studio_application_attempts SET status = 'expired', finalized_at = clock_timestamp(), revision = revision + 1 WHERE id = $1 RETURNING *",
          [attemptId],
        );
        return { value: snapshot(expired.rows[0], items, await now(client)), terminal: true };
      }
      await client.query(
        `INSERT INTO exam_studio_attempt_operations (attempt_id, request_key, request_hash, operation, result_revision)
         VALUES ($1,$2,$3,$4,$5)`, [attemptId, requestId, requestHash, action, updated.rows[0].revision],
      );
      return { value: snapshot(updated.rows[0], items, await now(client)) };
    });
    if (result.terminal) throw new AttemptError("ATTEMPT_TERMINAL", 409, result.value.revision);
    return result.value;
  },
};
