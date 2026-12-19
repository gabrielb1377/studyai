import "server-only";

import {
  computePerformanceStats,
  computeQuestionAnalytics,
  EXAM_ANALYTICS_CONTRACT_VERSION,
  rankValidAttempts,
  type ExamApplicationAnalytics,
  type InvalidatedAttemptEntry,
} from "@/features/exam-studio/analytics/contracts";
import type { ExamApplicationStatus } from "@/features/exam-studio/applications/contracts";
import type { AttemptStatus } from "@/features/exam-studio/attempts/contracts";
import type { QuestionInput } from "@/features/exam-studio/authoring";
import type { ExamInput } from "@/features/exam-studio/contracts";
import type { AttemptGradingStatus } from "@/features/exam-studio/grading/contracts";
import { transaction } from "@/server/database/Postgres";
import { AttemptError } from "./ExamAttemptStore";

type ApplicationHeaderRow = {
  id: string;
  owner_id: string;
  exam_version_id: string;
  name: string;
  status: ExamApplicationStatus;
  server_now: Date;
};

type AnalyticsAttemptRow = {
  id: string;
  participant_id: string;
  user_id: string;
  display_name: string;
  email: string;
  attempt_number: number;
  status: AttemptStatus;
  grading_status: AttemptGradingStatus;
  total_score: number | null;
  max_total_score: number | null;
  started_at: Date;
  submitted_at: Date | null;
  finalized_at: Date | null;
  released_at: Date | null;
  invalidated_reason: string | null;
};

export const ExamAnalyticsStore = {
  async getApplicationAnalytics(
    ownerId: string,
    sessionId: string,
    applicationId: string,
  ): Promise<ExamApplicationAnalytics> {
    return transaction(async (client) => {
      const sessionRes = await client.query(
        "SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp()",
        [sessionId, ownerId],
      );
      if (!sessionRes.rowCount) throw new AttemptError("AUTH_REQUIRED", 401);

      const appRes = await client.query<ApplicationHeaderRow>(
        `SELECT id, owner_id, exam_version_id, name, status, clock_timestamp() AS server_now
         FROM exam_studio_applications
         WHERE id = $1 AND owner_id = $2`,
        [applicationId, ownerId],
      );
      const app = appRes.rows[0];
      if (!app) throw new AttemptError("NOT_FOUND", 404);

      const inviteCountsRes = await client.query<{
        invites_total: string;
        active_invites: string;
      }>(
        `SELECT COUNT(*)::text AS invites_total,
                COUNT(*) FILTER (
                  WHERE revoked_at IS NULL
                    AND expires_at > clock_timestamp()
                    AND used_count < max_uses
                )::text AS active_invites
         FROM exam_studio_application_invites
         WHERE application_id = $1 AND owner_id = $2`,
        [applicationId, ownerId],
      );
      const inviteCounts = inviteCountsRes.rows[0] ?? { invites_total: "0", active_invites: "0" };

      const participantCountsRes = await client.query<{
        authorized_participants: string;
        declined_participants: string;
        revoked_participants: string;
      }>(
        `SELECT COUNT(*) FILTER (WHERE status = 'accepted')::text AS authorized_participants,
                COUNT(*) FILTER (WHERE status = 'declined')::text AS declined_participants,
                COUNT(*) FILTER (WHERE status = 'revoked')::text AS revoked_participants
         FROM exam_studio_application_participants
         WHERE application_id = $1`,
        [applicationId],
      );
      const participantCounts = participantCountsRes.rows[0] ?? {
        authorized_participants: "0",
        declined_participants: "0",
        revoked_participants: "0",
      };

      const versionRes = await client.query<{ payload: ExamInput }>(
        "SELECT payload FROM exam_studio_exam_versions WHERE id = $1 AND owner_id = $2",
        [app.exam_version_id, ownerId],
      );
      const examItems = versionRes.rows[0]?.payload.items ?? [];
      const qVersionIds = examItems.map((item) => item.questionVersionId);
      const questionsById = new Map<string, QuestionInput>();
      if (qVersionIds.length > 0) {
        const qRes = await client.query<{ id: string; payload: QuestionInput }>(
          "SELECT id, payload FROM exam_studio_question_versions WHERE owner_id = $1 AND id = ANY($2::uuid[])",
          [ownerId, qVersionIds],
        );
        for (const row of qRes.rows) {
          questionsById.set(row.id, row.payload);
        }
      }

      const attemptsRes = await client.query<AnalyticsAttemptRow>(
        `SELECT t.id, t.participant_id, t.user_id,
                COALESCE(NULLIF(BTRIM(pr.name), ''), SPLIT_PART(u.email, '@', 1), 'Participante') AS display_name,
                u.email,
                t.attempt_number, t.status, t.grading_status,
                t.total_score, t.max_total_score,
                t.started_at, t.submitted_at, t.finalized_at, t.released_at,
                inv_rev.rationale AS invalidated_reason
         FROM exam_studio_application_attempts AS t
         JOIN users AS u ON u.id = t.user_id
         LEFT JOIN user_profiles AS pr ON pr.user_id = t.user_id
         LEFT JOIN LATERAL (
           SELECT r.rationale
           FROM exam_studio_integrity_reviews AS r
           WHERE r.attempt_id = t.id AND r.status = 'invalidated'
           ORDER BY r.created_at DESC, r.id DESC
           LIMIT 1
         ) AS inv_rev ON true
         WHERE t.application_id = $1
         ORDER BY t.started_at ASC, t.attempt_number ASC, t.id ASC`,
        [applicationId],
      );

      const attemptRows = attemptsRes.rows;
      let inProgressAttempts = 0;
      let submittedAttempts = 0;
      let expiredAttempts = 0;
      let pendingGradingAttempts = 0;
      let gradedAttempts = 0;
      let releasedAttempts = 0;
      let invalidatedAttemptsCount = 0;

      for (const row of attemptRows) {
        if (row.status === "in_progress") {
          inProgressAttempts += 1;
          continue;
        }
        if (row.status === "invalidated") {
          invalidatedAttemptsCount += 1;
          continue;
        }
        if (row.status === "submitted") submittedAttempts += 1;
        else if (row.status === "expired") expiredAttempts += 1;

        if (row.grading_status === "pending" || row.grading_status === "partial") {
          pendingGradingAttempts += 1;
        } else if (row.grading_status === "graded" || row.grading_status === "released") {
          gradedAttempts += 1;
        }
        if (row.released_at !== null || row.grading_status === "released") {
          releasedAttempts += 1;
        }
      }

      const rankableInputs = attemptRows.map((row) => ({
        attemptId: row.id,
        participantId: row.participant_id,
        userId: row.user_id,
        displayName: row.display_name,
        email: row.email,
        attemptNumber: row.attempt_number,
        status: row.status,
        gradingStatus: row.grading_status,
        totalScore: row.total_score,
        maxTotalScore: row.max_total_score,
        startedAt: row.started_at.toISOString(),
        submittedAt: row.submitted_at?.toISOString() ?? null,
        finalizedAt: row.finalized_at?.toISOString() ?? null,
        releasedAt: row.released_at?.toISOString() ?? null,
      }));

      const { ranking, invalidated } = rankValidAttempts(rankableInputs);
      const invalidatedReasonMap = new Map(
        attemptRows.map((row) => [row.id, row.invalidated_reason ?? "Tentativa invalidada após revisão humana."]),
      );

      const invalidatedAttempts: InvalidatedAttemptEntry[] = invalidated.map((entry) => ({
        attemptId: entry.attemptId,
        participantId: entry.participantId,
        userId: entry.userId,
        displayName: entry.displayName,
        email: entry.email,
        attemptNumber: entry.attemptNumber,
        startedAt: entry.startedAt,
        submittedAt: entry.submittedAt,
        finalizedAt: entry.finalizedAt,
        reason: invalidatedReasonMap.get(entry.attemptId) ?? "Tentativa invalidada após revisão humana.",
      }));

      const { performance, bands } = computePerformanceStats(
        ranking.map((entry) => ({
          totalScore: entry.totalScore,
          maxTotalScore: entry.maxTotalScore,
        })),
      );

      const gradeRowsRes = await client.query<{
        item_id: string;
        final_score: number | null;
        max_score: number;
      }>(
        `SELECT g.item_id, g.final_score, g.max_score
         FROM exam_studio_attempt_grades AS g
         JOIN exam_studio_application_attempts AS t ON t.id = g.attempt_id
         WHERE t.application_id = $1
           AND t.status NOT IN ('in_progress', 'invalidated')
           AND g.final_score IS NOT NULL`,
        [applicationId],
      );

      const questions = computeQuestionAnalytics(
        examItems.map((item, idx) => {
          const question = questionsById.get(item.questionVersionId);
          return {
            itemId: item.id,
            position: idx + 1,
            prompt: question?.prompt ?? `Questão ${idx + 1}`,
            kind: question?.kind ?? "short_answer",
            maxScore: item.maxUnits,
          };
        }),
        gradeRowsRes.rows.map((row) => ({
          itemId: row.item_id,
          finalScore: row.final_score,
          maxScore: row.max_score,
        })),
      );

      return {
        contractVersion: EXAM_ANALYTICS_CONTRACT_VERSION,
        applicationId: app.id,
        applicationName: app.name,
        applicationStatus: app.status,
        generatedAt: app.server_now.toISOString(),
        funnel: {
          invitesTotal: Number(inviteCounts.invites_total) || 0,
          activeInvites: Number(inviteCounts.active_invites) || 0,
          authorizedParticipants: Number(participantCounts.authorized_participants) || 0,
          declinedParticipants: Number(participantCounts.declined_participants) || 0,
          revokedParticipants: Number(participantCounts.revoked_participants) || 0,
          startedAttempts: attemptRows.length,
          inProgressAttempts,
          submittedAttempts,
          expiredAttempts,
          pendingGradingAttempts,
          gradedAttempts,
          releasedAttempts,
          invalidatedAttempts: invalidatedAttemptsCount,
        },
        performance,
        bands,
        questions,
        ranking,
        invalidatedAttempts,
      };
    });
  },
};
