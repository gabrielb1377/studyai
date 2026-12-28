import "server-only";

import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { evaluateDeterministically } from "@/features/exam-studio/ai/deterministicGrader";
import { validateAttemptAnswer, type AttemptAnswer } from "@/features/exam-studio/attempts/contracts";
import type { QuestionInput } from "@/features/exam-studio/authoring";
import type { ExamInput } from "@/features/exam-studio/contracts";
import { formatExpectedAnswer, toSyntheticAnswer } from "@/features/exam-studio/grading/contracts";
import {
  EX3A_CONTRACT_VERSION,
  computeLivePoints,
  isLiveAnswerWithinDeadline,
  LIVE_POINTS_PER_UNIT,
  liveTeamsFor,
  normalizeRoomCode,
  normalizeTeamKey,
  pickBalancedTeam,
  rankLiveParticipants,
  rankLiveTeams,
  resolveLiveRoomTransition,
  validateDeterministicExamCompatibility,
  validateLiveRoomConfig,
  type EligibleLiveExamVersion,
  type LiveLeaderboardEntry,
  type LiveMatchMode,
  type LiveRoomState,
  type LiveRoomStatus,
  type LiveRoomsDashboard,
  type LiveRoomSummary,
  type LiveRoomTransitionAction,
} from "@/features/exam-studio/live/contracts";
import { transaction } from "@/server/database/Postgres";
import { secureHash } from "@/server/security/Crypto";
import { projectQuestion } from "./validation";

const LIVE_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export class LiveRoomError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly field?: string,
  ) {
    super(code);
  }
}

type LiveRoomRow = {
  id: string;
  code: string;
  host_user_id: string;
  exam_id: string;
  exam_version_id: string;
  title: string;
  status: LiveRoomStatus;
  question_duration_seconds: number;
  question_count: number;
  current_question_index: number;
  question_started_at: Date | null;
  question_ends_at: Date | null;
  revision: number;
  request_key: string;
  request_hash: string;
  started_at: Date | null;
  finished_at: Date | null;
  match_mode: LiveMatchMode;
  team_count: number | null;
  server_now: Date;
  elapsed_ms: string | null;
};

type ExamVersionRow = {
  id: string;
  owner_id: string;
  exam_id: string;
  source_revision: number;
  payload: ExamInput;
};

function generateShortCode(length = 6): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += LIVE_CODE_ALPHABET[bytes[i] % LIVE_CODE_ALPHABET.length];
  }
  return out;
}

async function assertSession(client: PoolClient, sessionId: string, userId: string) {
  const res = await client.query(
    "SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE",
    [sessionId, userId],
  );
  if (!res.rowCount) throw new LiveRoomError("AUTH_REQUIRED", 401);
}

export async function loadExamQuestionsSnapshot(client: PoolClient, ownerId: string, examVersionId: string) {
  const versionRes = await client.query<ExamVersionRow>(
    "SELECT id, owner_id, exam_id, source_revision, payload FROM exam_studio_exam_versions WHERE id = $1 AND owner_id = $2",
    [examVersionId, ownerId],
  );
  const version = versionRes.rows[0];
  if (!version) throw new LiveRoomError("NOT_FOUND", 404);
  const items = version.payload.items ?? [];
  const qVersionIds = items.map((item) => item.questionVersionId);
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
  return { version, items, questionsById };
}

async function loadUserDisplayName(client: PoolClient, userId: string): Promise<string> {
  const res = await client.query<{ display_name: string }>(
    `SELECT COALESCE(NULLIF(BTRIM(pr.name), ''), SPLIT_PART(u.email, '@', 1), 'Participante') AS display_name
     FROM users AS u
     LEFT JOIN user_profiles AS pr ON pr.user_id = u.id
     WHERE u.id = $1`,
    [userId],
  );
  return (res.rows[0]?.display_name ?? "Participante").slice(0, 80);
}

export const ExamLiveRoomStore = {
  async listDashboard(userId: string, sessionId: string): Promise<LiveRoomsDashboard> {
    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);

      // Latest published version of each non-archived exam owned by user
      const versionsRes = await client.query<ExamVersionRow>(
        `SELECT DISTINCT ON (ev.exam_id) ev.id, ev.owner_id, ev.exam_id, ev.source_revision, ev.payload
         FROM exam_studio_exam_versions AS ev
         JOIN exam_studio_exams AS e ON e.id = ev.exam_id AND e.owner_id = ev.owner_id
         WHERE ev.owner_id = $1 AND e.archived = FALSE
         ORDER BY ev.exam_id, ev.source_revision DESC`,
        [userId],
      );

      const allQIds = Array.from(
        new Set(versionsRes.rows.flatMap((v) => (v.payload.items ?? []).map((item) => item.questionVersionId))),
      );
      const qKinds = new Map<string, QuestionInput["kind"]>();
      if (allQIds.length > 0) {
        const qRes = await client.query<{ id: string; payload: QuestionInput }>(
          "SELECT id, payload FROM exam_studio_question_versions WHERE owner_id = $1 AND id = ANY($2::uuid[])",
          [userId, allQIds],
        );
        for (const row of qRes.rows) {
          qKinds.set(row.id, row.payload.kind);
        }
      }

      const eligibleExams: EligibleLiveExamVersion[] = versionsRes.rows.map((v) => {
        const items = v.payload.items ?? [];
        const resolved = items
          .map((item) => ({ itemId: item.id, kind: qKinds.get(item.questionVersionId) }))
          .filter((x): x is { itemId: string; kind: QuestionInput["kind"] } => Boolean(x.kind));
        const compat =
          resolved.length === items.length
            ? validateDeterministicExamCompatibility(resolved)
            : ({ ok: false, error: "Versão contém questões indisponíveis.", unsupportedKinds: [] } as const);
        return {
          examId: v.exam_id,
          examVersionId: v.id,
          title: v.payload.title,
          versionNumber: v.source_revision,
          questionCount: items.length,
          compatible: compat.ok,
          incompatibilityReason: compat.ok ? null : compat.error,
        };
      });

      const roomsRes = await client.query<{
        id: string;
        code: string;
        title: string;
        status: LiveRoomStatus;
        host_user_id: string;
        question_duration_seconds: number;
        question_count: number;
        current_question_index: number;
        created_at: Date;
        participant_count: string;
        match_mode: LiveMatchMode;
        team_count: number | null;
      }>(
        `SELECT r.id, r.code, r.title, r.status, r.host_user_id,
                r.question_duration_seconds, r.question_count, r.current_question_index, r.created_at,
                r.match_mode, r.team_count,
                (SELECT COUNT(*)::text FROM exam_studio_live_participants AS p WHERE p.room_id = r.id) AS participant_count
         FROM exam_studio_live_rooms AS r
         WHERE r.host_user_id = $1
            OR EXISTS (SELECT 1 FROM exam_studio_live_participants AS p WHERE p.room_id = r.id AND p.user_id = $1)
         ORDER BY r.created_at DESC
         LIMIT 30`,
        [userId],
      );

      const rooms: LiveRoomSummary[] = roomsRes.rows.map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        status: r.status,
        viewerRole: r.host_user_id === userId ? "host" : "participant",
        questionDurationSeconds: r.question_duration_seconds,
        questionCount: r.question_count,
        currentQuestionIndex: r.current_question_index,
        participantCount: Number(r.participant_count) || 0,
        matchMode: r.match_mode,
        teamCount: r.team_count,
        createdAt: r.created_at.toISOString(),
      }));

      return {
        contractVersion: EX3A_CONTRACT_VERSION,
        eligibleExams,
        rooms,
      };
    });
  },

  async createRoom(
    hostUserId: string,
    sessionId: string,
    input: {
      examVersionId: string;
      title: string;
      questionDurationSeconds: number;
      matchMode?: unknown;
      teamCount?: unknown;
      requestId: string;
    },
  ): Promise<{ id: string; code: string; status: LiveRoomStatus }> {
    const parsed = validateLiveRoomConfig(input);
    if (!parsed.ok) throw new LiveRoomError("INVALID_INPUT", 400, parsed.field);

    return transaction(async (client) => {
      await assertSession(client, sessionId, hostUserId);
      const requestHash = secureHash({
        examVersionId: parsed.examVersionId,
        title: parsed.title,
        questionDurationSeconds: parsed.questionDurationSeconds,
        matchMode: parsed.matchMode,
        teamCount: parsed.teamCount,
      });

      const existing = await client.query<{
        id: string;
        code: string;
        status: LiveRoomStatus;
        request_hash: string;
      }>(
        "SELECT id, code, status, request_hash FROM exam_studio_live_rooms WHERE host_user_id = $1 AND request_key = $2",
        [hostUserId, input.requestId],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].request_hash !== requestHash) {
          throw new LiveRoomError("IDEMPOTENCY_CONFLICT", 409);
        }
        return {
          id: existing.rows[0].id,
          code: existing.rows[0].code,
          status: existing.rows[0].status,
        };
      }

      const { version, items, questionsById } = await loadExamQuestionsSnapshot(
        client,
        hostUserId,
        parsed.examVersionId,
      );
      const itemKinds = items
        .map((item) => {
          const q = questionsById.get(item.questionVersionId);
          return q ? { itemId: item.id, kind: q.kind } : null;
        })
        .filter((x): x is { itemId: string; kind: QuestionInput["kind"] } => x !== null);
      if (itemKinds.length !== items.length) {
        throw new LiveRoomError("INVALID_EXAM_VERSION", 400, "examVersionId");
      }
      const compat = validateDeterministicExamCompatibility(itemKinds);
      if (!compat.ok) {
        throw new LiveRoomError("UNSUPPORTED_QUESTION_FORMAT", 400, "examVersionId");
      }

      let createdCode: string | null = null;
      const roomId = randomUUID();
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = generateShortCode(6);
        const dup = await client.query("SELECT 1 FROM exam_studio_live_rooms WHERE code = $1", [candidate]);
        if (!dup.rowCount) {
          createdCode = candidate;
          break;
        }
      }
      if (!createdCode) throw new LiveRoomError("UNAVAILABLE", 503);

      await client.query(
        `INSERT INTO exam_studio_live_rooms (
           id, code, host_user_id, exam_id, exam_version_id, title,
           status, question_duration_seconds, question_count, current_question_index,
           request_key, request_hash, match_mode, team_count
         ) VALUES ($1,$2,$3,$4,$5,$6,'lobby',$7,$8,-1,$9,$10,$11,$12)`,
        [
          roomId,
          createdCode,
          hostUserId,
          version.exam_id,
          version.id,
          parsed.title,
          parsed.questionDurationSeconds,
          items.length,
          input.requestId,
          requestHash,
          parsed.matchMode,
          parsed.teamCount,
        ],
      );

      return { id: roomId, code: createdCode, status: "lobby" };
    });
  },

  async joinRoom(
    userId: string,
    sessionId: string,
    rawCode: string,
    requestId: string,
  ): Promise<{ roomId: string; code: string; status: LiveRoomStatus; participantId: string }> {
    const code = normalizeRoomCode(rawCode);
    if (!code) throw new LiveRoomError("NOT_FOUND", 404);

    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);

      const roomRes = await client.query<{
        id: string;
        code: string;
        host_user_id: string;
        status: LiveRoomStatus;
        team_count: number | null;
      }>(
        "SELECT id, code, host_user_id, status, team_count FROM exam_studio_live_rooms WHERE code = $1 FOR UPDATE",
        [code],
      );
      const room = roomRes.rows[0];
      if (!room) throw new LiveRoomError("NOT_FOUND", 404);
      if (room.host_user_id === userId) throw new LiveRoomError("HOST_CANNOT_JOIN", 409);

      const existing = await client.query<{ id: string }>(
        "SELECT id FROM exam_studio_live_participants WHERE room_id = $1 AND user_id = $2",
        [room.id, userId],
      );
      if (existing.rows[0]) {
        return {
          roomId: room.id,
          code: room.code,
          status: room.status,
          participantId: existing.rows[0].id,
        };
      }

      if (room.status !== "lobby") {
        throw new LiveRoomError("ROOM_NOT_IN_LOBBY", 409);
      }

      const displayName = await loadUserDisplayName(client, userId);
      const participantId = randomUUID();
      let teamKey: string | null = null;
      let teamLabel: string | null = null;
      if (room.team_count !== null) {
        const counts = await client.query<{ team_key: string; n: string }>(
          `SELECT team_key, COUNT(*)::text AS n FROM exam_studio_live_participants
           WHERE room_id = $1 AND team_key IS NOT NULL GROUP BY team_key`,
          [room.id],
        );
        const memberCounts = Object.fromEntries(counts.rows.map((r) => [r.team_key, Number(r.n)]));
        teamKey = pickBalancedTeam(room.team_count, memberCounts);
        teamLabel = liveTeamsFor(room.team_count).find((t) => t.key === teamKey)?.label ?? null;
      }
      await client.query(
        `INSERT INTO exam_studio_live_participants (id, room_id, user_id, display_name, request_key, team_key, team_label)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [participantId, room.id, userId, displayName, requestId, teamKey, teamLabel],
      );

      return { roomId: room.id, code: room.code, status: room.status, participantId };
    });
  },

  async setTeam(
    userId: string,
    sessionId: string,
    rawCode: string,
    rawTeamKey: unknown,
  ): Promise<{ code: string; teamKey: string; teamLabel: string }> {
    const code = normalizeRoomCode(rawCode);
    if (!code) throw new LiveRoomError("NOT_FOUND", 404);

    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const roomRes = await client.query<{
        id: string;
        code: string;
        status: LiveRoomStatus;
        match_mode: LiveMatchMode;
        team_count: number | null;
      }>(
        "SELECT id, code, status, match_mode, team_count FROM exam_studio_live_rooms WHERE code = $1 FOR UPDATE",
        [code],
      );
      const room = roomRes.rows[0];
      if (!room) throw new LiveRoomError("NOT_FOUND", 404);

      const partRes = await client.query<{ id: string }>(
        "SELECT id FROM exam_studio_live_participants WHERE room_id = $1 AND user_id = $2 FOR UPDATE",
        [room.id, userId],
      );
      const participant = partRes.rows[0];
      // Host e usuários de fora recebem 404: a sala não existe para eles.
      if (!participant) throw new LiveRoomError("NOT_FOUND", 404);

      if (room.match_mode !== "teams") throw new LiveRoomError("NOT_TEAM_MODE", 409);
      if (room.status !== "lobby") throw new LiveRoomError("TEAM_LOCKED", 409);
      const teamKey = normalizeTeamKey(rawTeamKey, room.team_count);
      if (!teamKey) throw new LiveRoomError("INVALID_INPUT", 400, "teamKey");
      const teamLabel = liveTeamsFor(room.team_count).find((t) => t.key === teamKey)?.label ?? teamKey;

      await client.query(
        "UPDATE exam_studio_live_participants SET team_key = $2, team_label = $3 WHERE id = $1",
        [participant.id, teamKey, teamLabel],
      );
      // Sem bump de revision: trocar de equipe não deve invalidar o expectedRevision do host.
      return { code: room.code, teamKey, teamLabel };
    });
  },

  async getRoomState(userId: string, sessionId: string, rawCode: string): Promise<LiveRoomState> {
    const code = normalizeRoomCode(rawCode);
    if (!code) throw new LiveRoomError("NOT_FOUND", 404);

    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);

      const roomRes = await client.query<LiveRoomRow>(
        `SELECT id, code, host_user_id, exam_id, exam_version_id, title,
                status, question_duration_seconds, question_count, current_question_index,
                question_started_at, question_ends_at, revision, request_key, request_hash,
                started_at, finished_at, match_mode, team_count, clock_timestamp() AS server_now,
                FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - question_started_at)) * 1000)::bigint AS elapsed_ms
         FROM exam_studio_live_rooms
         WHERE code = $1`,
        [code],
      );
      const room = roomRes.rows[0];
      if (!room) throw new LiveRoomError("NOT_FOUND", 404);

      const isHost = room.host_user_id === userId;
      const participantsRes = await client.query<{
        id: string;
        user_id: string;
        display_name: string;
        joined_at: Date;
        team_key: string | null;
        team_label: string | null;
        total_points: number;
      }>(
        `SELECT id, user_id, display_name, joined_at, team_key, team_label, total_points
         FROM exam_studio_live_participants
         WHERE room_id = $1
         ORDER BY joined_at ASC, id ASC`,
        [room.id],
      );
      const selfParticipant = participantsRes.rows.find((p) => p.user_id === userId);
      if (!isHost && !selfParticipant) {
        throw new LiveRoomError("NOT_FOUND", 404);
      }

      let currentQuestion: LiveRoomState["currentQuestion"] = null;
      let myAnswer: LiveRoomState["myAnswer"] = null;
      let reveal: LiveRoomState["reveal"] = null;
      let responseCountForRound = 0;

      if (room.current_question_index >= 0 && room.status !== "lobby" && room.status !== "finished") {
        const { items, questionsById } = await loadExamQuestionsSnapshot(
          client,
          room.host_user_id,
          room.exam_version_id,
        );
        const currentItem = items[room.current_question_index];
        const rawQuestion = currentItem ? questionsById.get(currentItem.questionVersionId) : undefined;
        if (currentItem && rawQuestion) {
          currentQuestion = {
            questionIndex: room.current_question_index,
            itemId: currentItem.id,
            maxUnits: currentItem.maxUnits,
            question: projectQuestion(rawQuestion),
          };

          const roundCounts = await client.query<{ total: string; correct: string }>(
            `SELECT COUNT(*)::text AS total,
                    COUNT(*) FILTER (WHERE is_correct)::text AS correct
             FROM exam_studio_live_answers
             WHERE room_id = $1 AND question_index = $2`,
            [room.id, room.current_question_index],
          );
          responseCountForRound = Number(roundCounts.rows[0]?.total) || 0;
          const correctCount = Number(roundCounts.rows[0]?.correct) || 0;

          if (selfParticipant) {
            const ansRes = await client.query<{
              answer: AttemptAnswer;
              is_correct: boolean;
              score_units: number;
              submitted_at: Date;
              points_awarded: number;
              response_time_ms: number;
            }>(
              `SELECT answer, is_correct, score_units, submitted_at, points_awarded, response_time_ms
               FROM exam_studio_live_answers
               WHERE room_id = $1 AND question_index = $2 AND participant_id = $3`,
              [room.id, room.current_question_index, selfParticipant.id],
            );
            const ansRow = ansRes.rows[0];
            if (ansRow) {
              myAnswer = {
                questionIndex: room.current_question_index,
                submittedAt: ansRow.submitted_at.toISOString(),
                answer: ansRow.answer,
                // Zero leakage while question is still open!
                ...(room.status === "question_reveal"
                  ? {
                      isCorrect: ansRow.is_correct,
                      scoreUnits: ansRow.score_units,
                      pointsAwarded: ansRow.points_awarded,
                      basePoints: ansRow.is_correct ? ansRow.score_units * LIVE_POINTS_PER_UNIT : 0,
                      speedBonus: Math.max(
                        0,
                        ansRow.points_awarded - (ansRow.is_correct ? ansRow.score_units * LIVE_POINTS_PER_UNIT : 0),
                      ),
                      responseTimeMs: ansRow.response_time_ms,
                    }
                  : {}),
              };
            }
          }

          // Strict reveal gate: expectedAnswer + explanation + correctCount ONLY in question_reveal!
          if (room.status === "question_reveal") {
            reveal = {
              questionIndex: room.current_question_index,
              expectedAnswer: formatExpectedAnswer(rawQuestion),
              explanation: rawQuestion.correction.explanation ?? "",
              totalResponses: responseCountForRound,
              correctCount,
            };
          }
        }
      }

      // Placar: durante question_open só rodadas anteriores contam (sigilo da rodada aberta).
      let leaderboard: LiveRoomState["leaderboard"] = null;
      let teamStandings: LiveRoomState["teamStandings"] = null;
      const showBoard =
        room.status === "question_reveal" ||
        room.status === "finished" ||
        (room.status === "question_open" && room.current_question_index > 0);
      if (showBoard) {
        const cutoff = room.status === "question_open" ? room.current_question_index : room.question_count;
        const aggRes = await client.query<{
          id: string;
          hidden_points: number;
          correct_time_ms: string;
        }>(
          `SELECT p.id,
                  COALESCE(SUM(a.points_awarded) FILTER (WHERE a.question_index >= $2), 0)::int AS hidden_points,
                  COALESCE(SUM(a.response_time_ms) FILTER (WHERE a.is_correct AND a.question_index < $2), 0)::bigint AS correct_time_ms
           FROM exam_studio_live_participants AS p
           LEFT JOIN exam_studio_live_answers AS a ON a.participant_id = p.id
           WHERE p.room_id = $1
           GROUP BY p.id`,
          [room.id, cutoff],
        );
        const agg = new Map(aggRes.rows.map((r) => [r.id, r]));
        const roundMap = new Map<
          string,
          { points: number; base: number; bonus: number; timeMs: number }
        >();
        if (room.status === "question_reveal") {
          const roundRes = await client.query<{
            participant_id: string;
            is_correct: boolean;
            score_units: number;
            points_awarded: number;
            response_time_ms: number;
          }>(
            `SELECT participant_id, is_correct, score_units, points_awarded, response_time_ms
             FROM exam_studio_live_answers WHERE room_id = $1 AND question_index = $2`,
            [room.id, room.current_question_index],
          );
          for (const r of roundRes.rows) {
            const base = r.is_correct ? r.score_units * LIVE_POINTS_PER_UNIT : 0;
            roundMap.set(r.participant_id, {
              points: r.points_awarded,
              base,
              bonus: Math.max(0, r.points_awarded - base),
              timeMs: r.response_time_ms,
            });
          }
        }
        const isReveal = room.status === "question_reveal";
        const ranked = rankLiveParticipants(
          participantsRes.rows.map((p) => ({
            participantId: p.id,
            displayName: p.display_name,
            joinedAt: p.joined_at.toISOString(),
            teamKey: p.team_key,
            points: Math.max(0, p.total_points - (agg.get(p.id)?.hidden_points ?? 0)),
            correctTimeMs: Number(agg.get(p.id)?.correct_time_ms ?? 0),
          })),
        );
        const teamLabelByKey = new Map(participantsRes.rows.map((p) => [p.id, p.team_label]));
        const selfId = selfParticipant?.id;
        leaderboard = ranked.map((row): LiveLeaderboardEntry => {
          const round = roundMap.get(row.participantId);
          return {
            ...row,
            isSelf: row.participantId === selfId,
            teamLabel: teamLabelByKey.get(row.participantId) ?? null,
            roundPoints: isReveal ? (round?.points ?? 0) : null,
            roundBasePoints: isReveal ? (round?.base ?? 0) : null,
            roundSpeedBonus: isReveal ? (round?.bonus ?? 0) : null,
            roundResponseTimeMs: isReveal && round ? round.timeMs : null,
          };
        });
        if (room.match_mode === "teams") {
          teamStandings = rankLiveTeams(liveTeamsFor(room.team_count), ranked);
        }
      }

      let myErrorCount: number | null = null;
      if (room.status === "finished" && selfParticipant) {
        const errRes = await client.query<{ n: string }>(
          "SELECT COUNT(*)::text AS n FROM exam_studio_live_answers WHERE participant_id = $1 AND is_correct = FALSE",
          [selfParticipant.id],
        );
        myErrorCount = Number(errRes.rows[0]?.n) || 0;
      }

      return {
        contractVersion: EX3A_CONTRACT_VERSION,
        viewerRole: isHost ? "host" : "participant",
        room: {
          id: room.id,
          code: room.code,
          title: room.title,
          status: room.status,
          questionDurationSeconds: room.question_duration_seconds,
          questionCount: room.question_count,
          currentQuestionIndex: room.current_question_index,
          serverNow: room.server_now.toISOString(),
          questionStartedAt: room.question_started_at?.toISOString() ?? null,
          questionEndsAt: room.question_ends_at?.toISOString() ?? null,
          startedAt: room.started_at?.toISOString() ?? null,
          finishedAt: room.finished_at?.toISOString() ?? null,
          revision: room.revision,
          matchMode: room.match_mode,
          teamCount: room.team_count,
        },
        teams: liveTeamsFor(room.team_count).map((t) => ({ key: t.key, label: t.label })),
        leaderboard,
        teamStandings,
        participants: participantsRes.rows.map((p) => ({
          participantId: p.id,
          displayName: p.display_name,
          joinedAt: p.joined_at.toISOString(),
          isSelf: p.user_id === userId,
          teamKey: p.team_key,
          teamLabel: p.team_label,
        })),
        myErrorCount,
        currentQuestion,
        responseCountForRound,
        myAnswer,
        reveal,
      };
    });
  },

  async advanceRoom(
    hostUserId: string,
    sessionId: string,
    rawCode: string,
    options?: { expectedRevision?: number; action?: LiveRoomTransitionAction },
  ): Promise<{ code: string; status: LiveRoomStatus; currentQuestionIndex: number; revision: number }> {
    const code = normalizeRoomCode(rawCode);
    if (!code) throw new LiveRoomError("NOT_FOUND", 404);

    return transaction(async (client) => {
      await assertSession(client, sessionId, hostUserId);

      // Strict host isolation: foreign organizer or participant receives 404 NOT_FOUND
      const res = await client.query<LiveRoomRow>(
        `SELECT id, code, host_user_id, exam_id, exam_version_id, title,
                status, question_duration_seconds, question_count, current_question_index,
                question_started_at, question_ends_at, revision, request_key, request_hash,
                started_at, finished_at, match_mode, team_count, clock_timestamp() AS server_now,
                FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - question_started_at)) * 1000)::bigint AS elapsed_ms
         FROM exam_studio_live_rooms
         WHERE code = $1 AND host_user_id = $2
         FOR UPDATE`,
        [code, hostUserId],
      );
      const room = res.rows[0];
      if (!room) throw new LiveRoomError("NOT_FOUND", 404);

      if (options?.expectedRevision !== undefined && room.revision !== options.expectedRevision) {
        throw new LiveRoomError("REVISION_CONFLICT", 409);
      }

      const transition = resolveLiveRoomTransition(
        {
          status: room.status,
          currentQuestionIndex: room.current_question_index,
          questionCount: room.question_count,
        },
        options?.action ?? "advance",
      );
      if (!transition.ok) {
        throw new LiveRoomError("INVALID_TRANSITION", 409);
      }

      const updated = await client.query<{
        code: string;
        status: LiveRoomStatus;
        current_question_index: number;
        revision: number;
      }>(
        `UPDATE exam_studio_live_rooms
         SET status = $2::text,
             current_question_index = $3,
             question_started_at = CASE WHEN $4 THEN clock_timestamp() ELSE question_started_at END,
             question_ends_at = CASE WHEN $4 THEN clock_timestamp() + make_interval(secs => question_duration_seconds) ELSE question_ends_at END,
             started_at = COALESCE(started_at, CASE WHEN $2::text = 'question_open' THEN clock_timestamp() ELSE NULL END),
             finished_at = CASE WHEN $2::text = 'finished' THEN clock_timestamp() ELSE NULL END,
             revision = revision + 1,
             updated_at = clock_timestamp()
         WHERE id = $1
         RETURNING code, status, current_question_index, revision`,
        [room.id, transition.nextStatus, transition.nextQuestionIndex, transition.startsQuestionTimer],
      );

      const row = updated.rows[0];
      return {
        code: row.code,
        status: row.status,
        currentQuestionIndex: row.current_question_index,
        revision: row.revision,
      };
    });
  },

  async submitAnswer(
    userId: string,
    sessionId: string,
    rawCode: string,
    input: { questionIndex: number; answer: unknown; requestId: string },
  ): Promise<{ accepted: true; questionIndex: number; submittedAt: string }> {
    const code = normalizeRoomCode(rawCode);
    if (!code) throw new LiveRoomError("NOT_FOUND", 404);

    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);

      const roomRes = await client.query<LiveRoomRow>(
        `SELECT id, code, host_user_id, exam_id, exam_version_id, title,
                status, question_duration_seconds, question_count, current_question_index,
                question_started_at, question_ends_at, revision, request_key, request_hash,
                started_at, finished_at, match_mode, team_count, clock_timestamp() AS server_now,
                FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - question_started_at)) * 1000)::bigint AS elapsed_ms
         FROM exam_studio_live_rooms
         WHERE code = $1
         FOR SHARE`,
        [code],
      );
      const room = roomRes.rows[0];
      if (!room) throw new LiveRoomError("NOT_FOUND", 404);

      const partRes = await client.query<{ id: string }>(
        "SELECT id FROM exam_studio_live_participants WHERE room_id = $1 AND user_id = $2 FOR UPDATE",
        [room.id, userId],
      );
      const participant = partRes.rows[0];
      if (!participant) throw new LiveRoomError("NOT_FOUND", 404);

      const requestHash = secureHash({ questionIndex: input.questionIndex, answer: input.answer });
      const priorReq = await client.query<{ question_index: number; request_hash: string; submitted_at: Date }>(
        `SELECT question_index, request_hash, submitted_at
         FROM exam_studio_live_answers
         WHERE participant_id = $1 AND request_key = $2`,
        [participant.id, input.requestId],
      );
      if (priorReq.rows[0]) {
        if (priorReq.rows[0].request_hash !== requestHash) {
          throw new LiveRoomError("IDEMPOTENCY_CONFLICT", 409);
        }
        return {
          accepted: true,
          questionIndex: priorReq.rows[0].question_index,
          submittedAt: priorReq.rows[0].submitted_at.toISOString(),
        };
      }

      if (room.status !== "question_open") {
        throw new LiveRoomError("QUESTION_NOT_OPEN", 409);
      }
      if (room.current_question_index !== input.questionIndex) {
        throw new LiveRoomError("QUESTION_MISMATCH", 409);
      }
      if (!isLiveAnswerWithinDeadline(room.server_now.getTime(), room.question_ends_at?.getTime() ?? null)) {
        throw new LiveRoomError("QUESTION_EXPIRED", 409);
      }

      const duplicateRound = await client.query(
        `SELECT 1 FROM exam_studio_live_answers
         WHERE room_id = $1 AND question_index = $2 AND participant_id = $3`,
        [room.id, input.questionIndex, participant.id],
      );
      if (duplicateRound.rowCount) {
        throw new LiveRoomError("ALREADY_ANSWERED", 409);
      }

      const { items, questionsById } = await loadExamQuestionsSnapshot(
        client,
        room.host_user_id,
        room.exam_version_id,
      );
      const currentItem = items[input.questionIndex];
      const question = currentItem ? questionsById.get(currentItem.questionVersionId) : undefined;
      if (!currentItem || !question) throw new LiveRoomError("NOT_FOUND", 404);

      const projected = projectQuestion(question);
      if (!validateAttemptAnswer(projected, input.answer)) {
        throw new LiveRoomError("INVALID_ANSWER", 400);
      }

      const evalResult = evaluateDeterministically(
        { ...question, maxUnits: currentItem.maxUnits },
        toSyntheticAnswer(input.answer),
      );
      const scoreUnits = Math.max(0, Math.min(currentItem.maxUnits, evalResult.result.suggestedUnits));
      const isCorrect = scoreUnits >= currentItem.maxUnits;

      // Tempo e pontos 100% do relógio do banco (clock_timestamp - question_started_at).
      const points = computeLivePoints({
        isCorrect,
        scoreUnits,
        elapsedMs: Number(room.elapsed_ms ?? room.question_duration_seconds * 1000),
        durationMs: room.question_duration_seconds * 1000,
      });

      const inserted = await client.query<{ submitted_at: Date }>(
        `INSERT INTO exam_studio_live_answers (
           id, room_id, participant_id, question_index, item_id,
           answer, is_correct, score_units, max_units, request_key, request_hash,
           response_time_ms, points_awarded
         ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13)
         RETURNING submitted_at`,
        [
          randomUUID(),
          room.id,
          participant.id,
          input.questionIndex,
          currentItem.id,
          JSON.stringify(input.answer),
          isCorrect,
          scoreUnits,
          currentItem.maxUnits,
          input.requestId,
          requestHash,
          points.elapsedMs,
          points.total,
        ],
      );
      await client.query(
        "UPDATE exam_studio_live_participants SET total_points = total_points + $2 WHERE id = $1",
        [participant.id, points.total],
      );

      return {
        accepted: true,
        questionIndex: input.questionIndex,
        submittedAt: inserted.rows[0].submitted_at.toISOString(),
      };
    });
  },
};
