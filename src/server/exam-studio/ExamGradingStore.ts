import "server-only";

import type { PoolClient } from "pg";
import type { AnswerKeyVisibility, ExamApplicationStatus, ScoreVisibility } from "@/features/exam-studio/applications/contracts";
import type { AttemptAnswer, AttemptStatus } from "@/features/exam-studio/attempts/contracts";
import type { QuestionInput } from "@/features/exam-studio/authoring";
import type { ExamInput } from "@/features/exam-studio/contracts";
import type { GradeAssistResult, SyntheticAnswerPayload } from "@/features/exam-studio/ai/contracts";
import { evaluateDeterministically } from "@/features/exam-studio/ai/deterministicGrader";
import {
  computeGradingRollup,
  projectParticipantAttemptResult,
  resolveParticipantRelease,
  toSyntheticAnswer,
  type AttemptGradingStatus,
  type AttemptItemGrade,
  type ItemGradingSource,
  type OrganizerGradingAttempt,
  type OrganizerGradingOverview,
  type ParticipantAttemptResult,
} from "@/features/exam-studio/grading/contracts";
import { rankValidAttempts } from "@/features/exam-studio/analytics/contracts";
import { transaction } from "@/server/database/Postgres";
import { AttemptError } from "./ExamAttemptStore";

type GradeRow = {
  attempt_id: string;
  item_id: string;
  question_version_id: string;
  auto_score: number | null;
  ai_suggested_score: number | null;
  final_score: number | null;
  max_score: number;
  grading_source: ItemGradingSource;
  feedback: string;
  ai_rationale: string;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  updated_at: Date;
};

type AttemptRow = {
  id: string;
  application_id: string;
  exam_version_id: string;
  participant_id: string;
  user_id: string;
  attempt_number: number;
  status: AttemptStatus;
  submitted_at: Date | null;
  finalized_at: Date | null;
  answers: Record<string, AttemptAnswer>;
  grading_status: AttemptGradingStatus;
  total_score: number | null;
  max_total_score: number | null;
  released_at: Date | null;
  display_name: string;
  email: string;
};

type AppMeta = {
  id: string;
  owner_id: string;
  exam_version_id: string;
  status: ExamApplicationStatus;
  closes_at: Date | null;
  score_visibility: ScoreVisibility;
  answer_key_visibility: AnswerKeyVisibility;
};

function toGrade(row: GradeRow): AttemptItemGrade {
  return {
    attemptId: row.attempt_id,
    itemId: row.item_id,
    questionVersionId: row.question_version_id,
    autoScore: row.auto_score,
    aiSuggestedScore: row.ai_suggested_score,
    finalScore: row.final_score,
    maxScore: row.max_score,
    gradingSource: row.grading_source,
    feedback: row.feedback,
    aiRationale: row.ai_rationale,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at?.toISOString() ?? null,
    updatedAt: row.updated_at.toISOString(),
  };
}

async function assertSession(client: PoolClient, sessionId: string, userId: string) {
  const res = await client.query(
    "SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE",
    [sessionId, userId],
  );
  if (!res.rowCount) throw new AttemptError("AUTH_REQUIRED", 401);
}

async function loadExamSnapshot(client: PoolClient, ownerId: string, examVersionId: string) {
  const versionRes = await client.query<{ payload: ExamInput }>(
    "SELECT payload FROM exam_studio_exam_versions WHERE id = $1 AND owner_id = $2",
    [examVersionId, ownerId],
  );
  const items = versionRes.rows[0]?.payload.items;
  if (!Array.isArray(items)) throw new AttemptError("INVALID_REFERENCE", 409);

  const qIds = [...new Set(items.map((item) => item.questionVersionId))];
  const qRes = await client.query<{ id: string; payload: QuestionInput }>(
    "SELECT id, payload FROM exam_studio_question_versions WHERE owner_id = $1 AND id = ANY($2::uuid[])",
    [ownerId, qIds],
  );
  const questionsById = new Map(qRes.rows.map((row) => [row.id, row.payload]));
  return { items, questionsById };
}

async function ensureGradesForAttempt(
  client: PoolClient,
  app: AppMeta,
  attempt: Pick<AttemptRow, "id" | "status" | "answers" | "released_at">,
  items: ExamInput["items"],
  questionsById: Map<string, QuestionInput>,
): Promise<GradeRow[]> {
  const existingRes = await client.query<GradeRow>(
    "SELECT * FROM exam_studio_attempt_grades WHERE attempt_id = $1",
    [attempt.id],
  );
  if (existingRes.rows.length < items.length) {
    const existingIds = new Set(existingRes.rows.map((r) => r.item_id));
    for (const item of items) {
      if (existingIds.has(item.id)) continue;
      const question = questionsById.get(item.questionVersionId);
      if (!question) throw new AttemptError("INVALID_REFERENCE", 409);
      const maxScore = Math.max(1, item.maxUnits);
      const det = evaluateDeterministically(
        { ...question, maxUnits: maxScore },
        toSyntheticAnswer(attempt.answers?.[item.id]),
      );
      const autoScore = det.canFinalizeDeterministically ? det.result.suggestedUnits : null;
      const finalScore = autoScore;
      const source: ItemGradingSource = det.canFinalizeDeterministically ? "deterministic" : "pending";
      const feedback = det.canFinalizeDeterministically ? det.result.pedagogicalFeedback.slice(0, 2000) : "";

      await client.query(
        `INSERT INTO exam_studio_attempt_grades (
           attempt_id, item_id, question_version_id, auto_score, ai_suggested_score, final_score,
           max_score, grading_source, feedback, ai_rationale
         ) VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, '')
         ON CONFLICT (attempt_id, item_id) DO NOTHING`,
        [attempt.id, item.id, item.questionVersionId, autoScore, finalScore, maxScore, source, feedback],
      );
    }
  }

  const gradesRes = await client.query<GradeRow>(
    "SELECT * FROM exam_studio_attempt_grades WHERE attempt_id = $1",
    [attempt.id],
  );
  const rollup = computeGradingRollup(
    gradesRes.rows.map((r) => ({ finalScore: r.final_score, maxScore: r.max_score })),
    attempt.released_at !== null,
  );
  const autoRelease =
    attempt.status !== "invalidated" &&
    app.score_visibility === "immediate" &&
    rollup.allGraded &&
    attempt.released_at === null;

  await client.query(
    `UPDATE exam_studio_application_attempts
     SET total_score = $2,
         max_total_score = $3,
         grading_status = $4,
         released_at = CASE WHEN $5 THEN COALESCE(released_at, clock_timestamp()) ELSE released_at END
     WHERE id = $1`,
    [
      attempt.id,
      rollup.totalScore,
      rollup.maxTotalScore,
      autoRelease ? "released" : rollup.gradingStatus,
      autoRelease,
    ],
  );
  return gradesRes.rows;
}

async function recomputeAttemptRollup(client: PoolClient, attemptId: string, alreadyReleased: boolean) {
  const gradesRes = await client.query<{ final_score: number | null; max_score: number }>(
    "SELECT final_score, max_score FROM exam_studio_attempt_grades WHERE attempt_id = $1",
    [attemptId],
  );
  const rollup = computeGradingRollup(
    gradesRes.rows.map((r) => ({ finalScore: r.final_score, maxScore: r.max_score })),
    alreadyReleased,
  );
  await client.query(
    `UPDATE exam_studio_application_attempts
     SET total_score = $2,
         max_total_score = $3,
         grading_status = $4
     WHERE id = $1`,
    [attemptId, rollup.totalScore, rollup.maxTotalScore, rollup.gradingStatus],
  );
  return rollup;
}

export const ExamGradingStore = {
  async organizerOverview(ownerId: string, sessionId: string, applicationId: string): Promise<OrganizerGradingOverview> {
    return transaction(async (client) => {
      await assertSession(client, sessionId, ownerId);
      const appRes = await client.query<AppMeta>(
        `SELECT id, owner_id, exam_version_id, status, closes_at, score_visibility, answer_key_visibility
         FROM exam_studio_applications
         WHERE id = $1 AND owner_id = $2
         FOR SHARE`,
        [applicationId, ownerId],
      );
      const app = appRes.rows[0];
      if (!app) throw new AttemptError("NOT_FOUND", 404);

      const { items, questionsById } = await loadExamSnapshot(client, ownerId, app.exam_version_id);

      const attemptsRes = await client.query<AttemptRow>(
        `SELECT t.id, t.application_id, t.exam_version_id, t.participant_id, t.user_id,
                t.attempt_number, t.status, t.submitted_at, t.finalized_at, t.answers,
                t.grading_status, t.total_score, t.max_total_score, t.released_at,
                COALESCE(NULLIF(BTRIM(pr.name), ''), SPLIT_PART(u.email, '@', 1), 'Participante') AS display_name,
                u.email
         FROM exam_studio_application_attempts AS t
         JOIN users AS u ON u.id = t.user_id
         LEFT JOIN user_profiles AS pr ON pr.user_id = t.user_id
         WHERE t.application_id = $1 AND t.status <> 'in_progress'
         ORDER BY t.finalized_at DESC NULLS LAST, t.attempt_number DESC
         FOR UPDATE OF t`,
        [applicationId],
      );

      const attempts: OrganizerGradingAttempt[] = [];
      for (const att of attemptsRes.rows) {
        const gradeRows = await ensureGradesForAttempt(client, app, att, items, questionsById);
        const byItem = new Map(gradeRows.map((g) => [g.item_id, toGrade(g)]));
        const refreshedRes = await client.query<{
          grading_status: AttemptGradingStatus;
          total_score: number | null;
          max_total_score: number | null;
          released_at: Date | null;
        }>(
          "SELECT grading_status, total_score, max_total_score, released_at FROM exam_studio_application_attempts WHERE id = $1",
          [att.id],
        );
        const refreshed = refreshedRes.rows[0];

        const mappedItems = items.map((item) => {
          const question = questionsById.get(item.questionVersionId)!;
          const grade = byItem.get(item.id)!;
          const answer = att.answers?.[item.id] ?? null;
          const det = evaluateDeterministically({ ...question, maxUnits: grade.maxScore }, toSyntheticAnswer(answer ?? undefined));
          return {
            ...grade,
            prompt: question.prompt,
            kind: question.kind,
            answer,
            needsManualOrAi: !det.canFinalizeDeterministically,
          };
        });

        attempts.push({
          attemptId: att.id,
          participantId: att.participant_id,
          userId: att.user_id,
          displayName: att.display_name,
          email: att.email,
          attemptNumber: att.attempt_number,
          status: att.status,
          submittedAt: att.submitted_at?.toISOString() ?? null,
          finalizedAt: att.finalized_at?.toISOString() ?? null,
          gradingStatus: refreshed.grading_status,
          totalScore: refreshed.total_score,
          maxTotalScore: refreshed.max_total_score ?? mappedItems.reduce((s, i) => s + i.maxScore, 0),
          releasedAt: refreshed.released_at?.toISOString() ?? null,
          items: mappedItems,
        });
      }

      return {
        applicationId: app.id,
        applicationStatus: app.status,
        scoreVisibility: app.score_visibility,
        answerKeyVisibility: app.answer_key_visibility,
        attempts,
      };
    });
  },

  async saveManualGrade(
    ownerId: string,
    sessionId: string,
    applicationId: string,
    attemptId: string,
    itemId: string,
    finalScore: number,
    feedback: string,
  ): Promise<AttemptItemGrade> {
    return transaction(async (client) => {
      await assertSession(client, sessionId, ownerId);
      const attRes = await client.query<{
        id: string;
        owner_id: string;
        exam_version_id: string;
        status: AttemptStatus;
        answers: Record<string, AttemptAnswer>;
        released_at: Date | null;
        app_status: ExamApplicationStatus;
        closes_at: Date | null;
        score_visibility: ScoreVisibility;
        answer_key_visibility: AnswerKeyVisibility;
      }>(
        `SELECT t.id, a.owner_id, a.exam_version_id, t.status, t.answers, t.released_at,
                a.status AS app_status, a.closes_at, a.score_visibility, a.answer_key_visibility
         FROM exam_studio_application_attempts AS t
         JOIN exam_studio_applications AS a ON a.id = t.application_id
         WHERE t.id = $1 AND t.application_id = $2 AND a.owner_id = $3
         FOR UPDATE OF t FOR SHARE OF a`,
        [attemptId, applicationId, ownerId],
      );
      const row = attRes.rows[0];
      if (!row) throw new AttemptError("NOT_FOUND", 404);
      if (row.status === "in_progress") throw new AttemptError("ATTEMPT_IN_PROGRESS", 409);

      const { items, questionsById } = await loadExamSnapshot(client, ownerId, row.exam_version_id);
      await ensureGradesForAttempt(
        client,
        {
          id: applicationId,
          owner_id: ownerId,
          exam_version_id: row.exam_version_id,
          status: row.app_status,
          closes_at: row.closes_at,
          score_visibility: row.score_visibility,
          answer_key_visibility: row.answer_key_visibility,
        },
        row,
        items,
        questionsById,
      );

      const gradeRes = await client.query<GradeRow>(
        "SELECT * FROM exam_studio_attempt_grades WHERE attempt_id = $1 AND item_id = $2 FOR UPDATE",
        [attemptId, itemId],
      );
      const grade = gradeRes.rows[0];
      if (!grade) throw new AttemptError("NOT_FOUND", 404);
      if (!Number.isInteger(finalScore) || finalScore < 0 || finalScore > grade.max_score) {
        throw new AttemptError("INVALID_INPUT", 400);
      }

      const updated = await client.query<GradeRow>(
        `UPDATE exam_studio_attempt_grades
         SET final_score = $3,
             grading_source = 'manual',
             feedback = $4,
             reviewed_by = $5,
             reviewed_at = clock_timestamp(),
             updated_at = clock_timestamp()
         WHERE attempt_id = $1 AND item_id = $2
         RETURNING *`,
        [attemptId, itemId, finalScore, feedback, ownerId],
      );

      await recomputeAttemptRollup(client, attemptId, row.released_at !== null);
      return toGrade(updated.rows[0]);
    });
  },

  async prepareAiAssist(
    ownerId: string,
    sessionId: string,
    applicationId: string,
    attemptId: string,
    itemId: string,
  ): Promise<{ question: QuestionInput; answer: SyntheticAnswerPayload }> {
    return transaction(async (client) => {
      await assertSession(client, sessionId, ownerId);
      const attRes = await client.query<{
        id: string;
        exam_version_id: string;
        status: AttemptStatus;
        answers: Record<string, AttemptAnswer>;
        released_at: Date | null;
        app_status: ExamApplicationStatus;
        closes_at: Date | null;
        score_visibility: ScoreVisibility;
        answer_key_visibility: AnswerKeyVisibility;
      }>(
        `SELECT t.id, a.exam_version_id, t.status, t.answers, t.released_at,
                a.status AS app_status, a.closes_at, a.score_visibility, a.answer_key_visibility
         FROM exam_studio_application_attempts AS t
         JOIN exam_studio_applications AS a ON a.id = t.application_id
         WHERE t.id = $1 AND t.application_id = $2 AND a.owner_id = $3
         FOR SHARE OF t, a`,
        [attemptId, applicationId, ownerId],
      );
      const row = attRes.rows[0];
      if (!row) throw new AttemptError("NOT_FOUND", 404);
      if (row.status === "in_progress") throw new AttemptError("ATTEMPT_IN_PROGRESS", 409);

      const { items, questionsById } = await loadExamSnapshot(client, ownerId, row.exam_version_id);
      const item = items.find((i) => i.id === itemId);
      if (!item) throw new AttemptError("NOT_FOUND", 404);
      const question = questionsById.get(item.questionVersionId);
      if (!question) throw new AttemptError("INVALID_REFERENCE", 409);

      return {
        question: { ...question, maxUnits: Math.max(1, item.maxUnits) },
        answer: toSyntheticAnswer(row.answers?.[itemId]),
      };
    });
  },

  async saveAiSuggestion(
    ownerId: string,
    applicationId: string,
    attemptId: string,
    itemId: string,
    result: GradeAssistResult,
  ): Promise<AttemptItemGrade> {
    return transaction(async (client) => {
      const attRes = await client.query<{
        id: string;
        exam_version_id: string;
        status: AttemptStatus;
        answers: Record<string, AttemptAnswer>;
        released_at: Date | null;
        app_status: ExamApplicationStatus;
        closes_at: Date | null;
        score_visibility: ScoreVisibility;
        answer_key_visibility: AnswerKeyVisibility;
      }>(
        `SELECT t.id, a.exam_version_id, t.status, t.answers, t.released_at,
                a.status AS app_status, a.closes_at, a.score_visibility, a.answer_key_visibility
         FROM exam_studio_application_attempts AS t
         JOIN exam_studio_applications AS a ON a.id = t.application_id
         WHERE t.id = $1 AND t.application_id = $2 AND a.owner_id = $3
         FOR UPDATE OF t FOR SHARE OF a`,
        [attemptId, applicationId, ownerId],
      );
      const row = attRes.rows[0];
      if (!row) throw new AttemptError("NOT_FOUND", 404);
      const { items, questionsById } = await loadExamSnapshot(client, ownerId, row.exam_version_id);
      await ensureGradesForAttempt(
        client,
        {
          id: applicationId,
          owner_id: ownerId,
          exam_version_id: row.exam_version_id,
          status: row.app_status,
          closes_at: row.closes_at,
          score_visibility: row.score_visibility,
          answer_key_visibility: row.answer_key_visibility,
        },
        row,
        items,
        questionsById,
      );

      const updated = await client.query<GradeRow>(
        `UPDATE exam_studio_attempt_grades
         SET ai_suggested_score = LEAST(max_score, GREATEST(0, $3)),
             final_score = COALESCE(final_score, LEAST(max_score, GREATEST(0, $3))),
             grading_source = CASE WHEN grading_source = 'manual' THEN 'manual' ELSE 'ai_assisted' END,
             ai_rationale = $4,
             feedback = CASE WHEN BTRIM(feedback) = '' THEN $5 ELSE feedback END,
             reviewed_by = COALESCE(reviewed_by, $6),
             reviewed_at = COALESCE(reviewed_at, clock_timestamp()),
             updated_at = clock_timestamp()
         WHERE attempt_id = $1 AND item_id = $2
         RETURNING *`,
        [
          attemptId,
          itemId,
          Math.round(result.suggestedUnits),
          result.justification.slice(0, 2000),
          result.pedagogicalFeedback.slice(0, 2000),
          ownerId,
        ],
      );
      if (!updated.rows[0]) throw new AttemptError("NOT_FOUND", 404);
      await recomputeAttemptRollup(client, attemptId, row.released_at !== null);
      return toGrade(updated.rows[0]);
    });
  },

  async releaseResults(
    ownerId: string,
    sessionId: string,
    applicationId: string,
    attemptIds?: string[],
  ): Promise<{ releasedCount: number }> {
    return transaction(async (client) => {
      await assertSession(client, sessionId, ownerId);
      const appRes = await client.query<AppMeta>(
        `SELECT id, owner_id, exam_version_id, status, closes_at, score_visibility, answer_key_visibility
         FROM exam_studio_applications
         WHERE id = $1 AND owner_id = $2
         FOR SHARE`,
        [applicationId, ownerId],
      );
      const app = appRes.rows[0];
      if (!app) throw new AttemptError("NOT_FOUND", 404);

      const { items, questionsById } = await loadExamSnapshot(client, ownerId, app.exam_version_id);
      const filterClause = attemptIds?.length ? "AND id = ANY($2::uuid[])" : "";
      const params: unknown[] = attemptIds?.length ? [applicationId, attemptIds] : [applicationId];
      const targets = await client.query<AttemptRow>(
        `SELECT id, application_id, exam_version_id, participant_id, user_id, attempt_number,
                status, submitted_at, finalized_at, answers, grading_status, total_score, max_total_score, released_at,
                '' AS display_name, '' AS email
         FROM exam_studio_application_attempts
         WHERE application_id = $1 ${filterClause}
         FOR UPDATE`,
        params,
      );
      if (attemptIds?.length && targets.rows.length === 0) {
        throw new AttemptError("NOT_FOUND", 404);
      }

      let releasedCount = 0;
      for (const att of targets.rows) {
        if (att.status === "in_progress" || att.status === "invalidated") {
          if (attemptIds?.length === 1) throw new AttemptError("CANNOT_RELEASE_ATTEMPT", 409);
          continue;
        }
        const grades = await ensureGradesForAttempt(client, app, att, items, questionsById);
        const rollup = computeGradingRollup(
          grades.map((g) => ({ finalScore: g.final_score, maxScore: g.max_score })),
          true,
        );
        if (!rollup.allGraded) {
          if (attemptIds?.length === 1) throw new AttemptError("GRADING_INCOMPLETE", 409);
          continue;
        }
        await client.query(
          `UPDATE exam_studio_application_attempts
           SET grading_status = 'released',
               total_score = $2,
               max_total_score = $3,
               released_at = COALESCE(released_at, clock_timestamp()),
               released_by = COALESCE(released_by, $4)
           WHERE id = $1`,
          [att.id, rollup.totalScore, rollup.maxTotalScore, ownerId],
        );
        releasedCount += 1;
      }
      return { releasedCount };
    });
  },

  async participantResult(
    userId: string,
    sessionId: string,
    applicationId: string,
    attemptId: string,
  ): Promise<ParticipantAttemptResult> {
    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const res = await client.query<{
        id: string;
        status: AttemptStatus;
        submitted_at: Date | null;
        finalized_at: Date | null;
        answers: Record<string, AttemptAnswer>;
        grading_status: AttemptGradingStatus;
        total_score: number | null;
        max_total_score: number | null;
        released_at: Date | null;
        owner_id: string;
        exam_version_id: string;
        app_status: ExamApplicationStatus;
        closes_at: Date | null;
        score_visibility: ScoreVisibility;
        answer_key_visibility: AnswerKeyVisibility;
        server_now: Date;
      }>(
        `SELECT t.id, t.status, t.submitted_at, t.finalized_at, t.answers,
                t.grading_status, t.total_score, t.max_total_score, t.released_at,
                a.owner_id, a.exam_version_id, a.status AS app_status, a.closes_at,
                a.score_visibility, a.answer_key_visibility, clock_timestamp() AS server_now
         FROM exam_studio_application_attempts AS t
         JOIN exam_studio_applications AS a ON a.id = t.application_id
         JOIN exam_studio_application_participants AS p ON p.id = t.participant_id
         WHERE t.id = $1 AND t.application_id = $2 AND t.user_id = $3 AND p.user_id = $3 AND p.status = 'accepted'
         FOR UPDATE OF t FOR SHARE OF a, p`,
        [attemptId, applicationId, userId],
      );
      const row = res.rows[0];
      if (!row) throw new AttemptError("NOT_FOUND", 404);

      if (row.status === "in_progress") {
        return {
          attemptId: row.id,
          status: row.status,
          submittedAt: null,
          finalizedAt: null,
          invalidated: false,
          released: false,
          answerKeyReleased: false,
          gradingStatus: "pending",
          totalScore: null,
          maxTotalScore: null,
          releasedAt: null,
          rankPosition: null,
          rankTotal: null,
          message: "Tentativa ainda em andamento.",
          items: [],
        };
      }

      const { items, questionsById } = await loadExamSnapshot(client, row.owner_id, row.exam_version_id);
      const gradeRows = await ensureGradesForAttempt(
        client,
        {
          id: applicationId,
          owner_id: row.owner_id,
          exam_version_id: row.exam_version_id,
          status: row.app_status,
          closes_at: row.closes_at,
          score_visibility: row.score_visibility,
          answer_key_visibility: row.answer_key_visibility,
        },
        row,
        items,
        questionsById,
      );

      const refreshed = (
        await client.query<{
          grading_status: AttemptGradingStatus;
          total_score: number | null;
          max_total_score: number | null;
          released_at: Date | null;
        }>(
          "SELECT grading_status, total_score, max_total_score, released_at FROM exam_studio_application_attempts WHERE id = $1",
          [row.id],
        )
      ).rows[0];

      const allGraded =
        items.length > 0 && gradeRows.length === items.length && gradeRows.every((g) => g.final_score !== null);
      const releaseState = resolveParticipantRelease({
        attemptStatus: row.status,
        gradingStatus: refreshed.grading_status,
        releasedAt: refreshed.released_at?.toISOString() ?? null,
        allGraded,
        appStatus: row.app_status,
        closesAt: row.closes_at?.toISOString() ?? null,
        scoreVisibility: row.score_visibility,
        answerKeyVisibility: row.answer_key_visibility,
        serverNowMs: row.server_now.getTime(),
      });

      let rankPosition: number | null = null;
      let rankTotal: number | null = null;
      if (releaseState.scoreReleased && !releaseState.invalidated) {
        const rankRows = await client.query<{
          id: string;
          participant_id: string;
          user_id: string;
          attempt_number: number;
          status: AttemptStatus;
          grading_status: AttemptGradingStatus;
          total_score: number | null;
          max_total_score: number | null;
          started_at: Date;
          submitted_at: Date | null;
          finalized_at: Date | null;
          released_at: Date | null;
        }>(
          `SELECT id, participant_id, user_id, attempt_number, status, grading_status,
                  total_score, max_total_score, started_at, submitted_at, finalized_at, released_at
           FROM exam_studio_application_attempts
           WHERE application_id = $1
             AND status NOT IN ('in_progress', 'invalidated')
             AND grading_status IN ('graded', 'released')
             AND total_score IS NOT NULL
             AND max_total_score IS NOT NULL
             AND max_total_score > 0
             AND (released_at IS NOT NULL OR $2 <> 'manual' OR id = $3)`,
          [applicationId, row.score_visibility, row.id],
        );
        const { ranking } = rankValidAttempts(
          rankRows.rows.map((item) => ({
            attemptId: item.id,
            participantId: item.participant_id,
            userId: item.user_id,
            displayName: "",
            email: "",
            attemptNumber: item.attempt_number,
            status: item.status,
            gradingStatus: item.grading_status,
            totalScore: item.total_score,
            maxTotalScore: item.max_total_score,
            startedAt: item.started_at.toISOString(),
            submittedAt: item.submitted_at?.toISOString() ?? null,
            finalizedAt: item.finalized_at?.toISOString() ?? null,
            releasedAt: item.released_at?.toISOString() ?? null,
          })),
        );
        const match = ranking.find((entry) => entry.attemptId === row.id);
        if (match && ranking.length > 0) {
          rankPosition = match.rank;
          rankTotal = ranking.length;
        }
      }

      const gradesByItem = new Map(gradeRows.map((g) => [g.item_id, g]));
      return projectParticipantAttemptResult({
        attemptId: row.id,
        attemptStatus: row.status,
        submittedAt: row.submitted_at?.toISOString() ?? null,
        finalizedAt: row.finalized_at?.toISOString() ?? null,
        gradingStatus: refreshed.grading_status,
        totalScore: refreshed.total_score,
        maxTotalScore: refreshed.max_total_score,
        releasedAt: refreshed.released_at?.toISOString() ?? null,
        rankPosition,
        rankTotal,
        appStatus: row.app_status,
        closesAt: row.closes_at?.toISOString() ?? null,
        scoreVisibility: row.score_visibility,
        answerKeyVisibility: row.answer_key_visibility,
        serverNowMs: row.server_now.getTime(),
        items: items.map((item) => {
          const question = questionsById.get(item.questionVersionId)!;
          const grade = gradesByItem.get(item.id);
          return {
            itemId: item.id,
            prompt: question.prompt,
            kind: question.kind,
            maxScore: grade?.max_score ?? item.maxUnits,
            finalScore: grade?.final_score ?? null,
            feedback: grade?.feedback ?? "",
            question,
          };
        }),
      });
    });
  },
};
