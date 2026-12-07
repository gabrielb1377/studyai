import "server-only";

import { randomUUID } from "node:crypto";
import type { AttemptAnswer } from "@/features/exam-studio/attempts/contracts";
import type { QuestionInput } from "@/features/exam-studio/authoring";
import { formatExpectedAnswer } from "@/features/exam-studio/grading/contracts";
import { normalizeRoomCode } from "@/features/exam-studio/live/contracts";
import {
  buildTutorDraft,
  liveStudyId,
  liveStudyTitle,
  mapErrorsToEntries,
  mapErrorsToFlashcards,
  mapErrorsToTopics,
  type LiveStudyActionResult,
  type LiveStudyPayload,
  type LiveWrongAnswer,
  type StudyActionType,
} from "@/features/exam-studio/live/studyBridgeContracts";
import { transaction } from "@/server/database/Postgres";
import { LiveRoomError, loadExamQuestionsSnapshot } from "./ExamLiveRoomStore";

function describeGivenAnswer(question: QuestionInput, answer: AttemptAnswer): string {
  switch (answer.kind) {
    case "true_false":
      return answer.value ? "Verdadeiro" : "Falso";
    case "single_choice": {
      if (question.kind !== "single_choice") break;
      return question.fields.options.find((o) => o.id === answer.optionId)?.text ?? answer.optionId;
    }
    case "multiple_choice": {
      if (question.kind !== "multiple_choice") break;
      const ids = new Set(answer.optionIds);
      return question.fields.options.filter((o) => ids.has(o.id)).map((o) => o.text).join("; ") || "(nenhuma opção)";
    }
    case "ordering": {
      if (question.kind !== "ordering") break;
      return answer.entryIds.map((id) => question.fields.entries.find((e) => e.id === id)?.text ?? id).join(" → ");
    }
    case "matching": {
      if (question.kind !== "matching") break;
      return answer.pairs
        .map((p) => {
          const left = question.fields.left.find((l) => l.id === p.leftId)?.text ?? p.leftId;
          const right = question.fields.right.find((r) => r.id === p.rightId)?.text ?? p.rightId;
          return `${left} → ${right}`;
        })
        .join("; ");
    }
    default:
      break;
  }
  const { justification: _ignored, ...rest } = answer as AttemptAnswer & { justification?: string };
  void _ignored;
  return JSON.stringify(rest).slice(0, 300);
}

function buildPayload(
  action: StudyActionType,
  roomId: string,
  roomTitle: string,
  errors: LiveWrongAnswer[],
): LiveStudyPayload {
  if (action === "spaced_review") {
    return { action, entries: mapErrorsToEntries(roomId, errors), topics: mapErrorsToTopics(errors) };
  }
  if (action === "flashcards") return { action, cards: mapErrorsToFlashcards(roomId, errors) };
  return { action, draft: buildTutorDraft(roomTitle, errors) };
}

export const LiveStudyBridgeService = {
  /**
   * Somente após `finished`, somente sobre os erros do próprio participante autenticado.
   * Idempotente por (user, sala, ação): chamadas repetidas devolvem o payload já registrado.
   * Nenhuma chamada de IA; o cliente aplica o payload nos módulos locais de estudo.
   */
  async run(
    userId: string,
    sessionId: string,
    rawCode: string,
    action: StudyActionType,
  ): Promise<LiveStudyActionResult> {
    const code = normalizeRoomCode(rawCode);
    if (!code) throw new LiveRoomError("NOT_FOUND", 404);

    return transaction(async (client) => {
      const session = await client.query(
        "SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE",
        [sessionId, userId],
      );
      if (!session.rowCount) throw new LiveRoomError("AUTH_REQUIRED", 401);

      const roomRes = await client.query<{
        id: string;
        title: string;
        status: string;
        host_user_id: string;
        exam_version_id: string;
      }>(
        "SELECT id, title, status, host_user_id, exam_version_id FROM exam_studio_live_rooms WHERE code = $1 FOR SHARE",
        [code],
      );
      const room = roomRes.rows[0];
      if (!room) throw new LiveRoomError("NOT_FOUND", 404);

      // Serializa cliques duplos do mesmo participante; host e quem está fora recebem 404.
      const partRes = await client.query<{ id: string }>(
        "SELECT id FROM exam_studio_live_participants WHERE room_id = $1 AND user_id = $2 FOR UPDATE",
        [room.id, userId],
      );
      const participant = partRes.rows[0];
      if (!participant) throw new LiveRoomError("NOT_FOUND", 404);

      if (room.status !== "finished") throw new LiveRoomError("ROOM_NOT_FINISHED", 409);

      const wrongRes = await client.query<{ question_index: number; item_id: string; answer: AttemptAnswer }>(
        `SELECT question_index, item_id, answer FROM exam_studio_live_answers
         WHERE participant_id = $1 AND is_correct = FALSE
         ORDER BY question_index ASC`,
        [participant.id],
      );
      if (wrongRes.rows.length === 0) return { status: "no_errors", action, errorCount: 0 };

      const { items, questionsById } = await loadExamQuestionsSnapshot(client, room.host_user_id, room.exam_version_id);
      const errors: LiveWrongAnswer[] = [];
      for (const row of wrongRes.rows) {
        const item = items.find((i) => i.id === row.item_id);
        const question = item ? questionsById.get(item.questionVersionId) : undefined;
        if (!item || !question) continue;
        errors.push({
          itemId: item.id,
          questionIndex: row.question_index,
          discipline: question.discipline,
          topic: question.topics[0] ?? question.discipline,
          prompt: question.prompt,
          givenAnswer: describeGivenAnswer(question, row.answer),
          expectedAnswer: formatExpectedAnswer(question),
          explanation: question.correction.explanation ?? "",
        });
      }
      if (errors.length === 0) return { status: "no_errors", action, errorCount: 0 };

      const study = {
        studyId: liveStudyId(room.id),
        title: liveStudyTitle(room.title),
        subject: errors[0].discipline || "Geral",
      };

      const existing = await client.query<{ payload: LiveStudyPayload; error_count: number }>(
        "SELECT payload, error_count FROM exam_studio_live_study_actions WHERE user_id = $1 AND room_id = $2 AND action = $3",
        [userId, room.id, action],
      );
      if (existing.rows[0]) {
        return {
          status: "ok",
          action,
          errorCount: existing.rows[0].error_count,
          alreadyApplied: true,
          study,
          payload: existing.rows[0].payload,
        };
      }

      const payload = buildPayload(action, room.id, room.title, errors);
      await client.query(
        `INSERT INTO exam_studio_live_study_actions (id, user_id, room_id, action, error_count, payload)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (user_id, room_id, action) DO NOTHING`,
        [randomUUID(), userId, room.id, action, errors.length, JSON.stringify(payload)],
      );
      return { status: "ok", action, errorCount: errors.length, alreadyApplied: false, study, payload };
    });
  },
};
