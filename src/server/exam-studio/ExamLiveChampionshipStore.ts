import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  aggregateChampionship,
  EX3C_CONTRACT_VERSION,
  MAX_CHAMPIONSHIP_STAGES,
  normalizeStageWeight,
  validateChampionshipConfig,
  type ChampionshipDetail,
  type ChampionshipStageResult,
  type ChampionshipStatus,
  type ChampionshipSummary,
  type ChampionshipsDashboard,
} from "@/features/exam-studio/live/championshipContracts";
import { normalizeRoomCode, type LiveMatchMode } from "@/features/exam-studio/live/contracts";
import { transaction } from "@/server/database/Postgres";
import { secureHash } from "@/server/security/Crypto";
import { ExamLiveRoomStore, LiveRoomError } from "./ExamLiveRoomStore";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function assertSession(client: PoolClient, sessionId: string, userId: string) {
  const res = await client.query(
    "SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE",
    [sessionId, userId],
  );
  if (!res.rowCount) throw new LiveRoomError("AUTH_REQUIRED", 401);
}

function parseId(raw: string): string {
  if (!UUID_RE.test(raw)) throw new LiveRoomError("NOT_FOUND", 404);
  return raw.toLowerCase();
}

/** Bloqueia o campeonato do host (404 para terceiros) e exige que esteja ativo para mudanças. */
async function lockOwnedChampionship(client: PoolClient, hostUserId: string, id: string) {
  const res = await client.query<{ id: string; status: ChampionshipStatus }>(
    "SELECT id, status FROM exam_studio_live_championships WHERE id = $1 AND host_user_id = $2 FOR UPDATE",
    [id, hostUserId],
  );
  const row = res.rows[0];
  if (!row) throw new LiveRoomError("NOT_FOUND", 404);
  return row;
}

async function linkRoom(
  client: PoolClient,
  championshipId: string,
  hostUserId: string,
  rawRoomCode: string,
  weight: number,
): Promise<{ roomId: string; stageOrder: number }> {
  const code = normalizeRoomCode(rawRoomCode);
  if (!code) throw new LiveRoomError("NOT_FOUND", 404);
  // Somente salas do próprio host; qualquer outra coisa é 404.
  const roomRes = await client.query<{ id: string }>(
    "SELECT id FROM exam_studio_live_rooms WHERE code = $1 AND host_user_id = $2 FOR UPDATE",
    [code, hostUserId],
  );
  const room = roomRes.rows[0];
  if (!room) throw new LiveRoomError("NOT_FOUND", 404);
  const linked = await client.query("SELECT 1 FROM exam_studio_live_championship_rooms WHERE room_id = $1", [room.id]);
  if (linked.rowCount) throw new LiveRoomError("ROOM_ALREADY_LINKED", 409);
  const orderRes = await client.query<{ next: number }>(
    "SELECT COALESCE(MAX(stage_order), 0) + 1 AS next FROM exam_studio_live_championship_rooms WHERE championship_id = $1",
    [championshipId],
  );
  const stageOrder = Number(orderRes.rows[0].next);
  if (stageOrder > MAX_CHAMPIONSHIP_STAGES) throw new LiveRoomError("TOO_MANY_STAGES", 409);
  await client.query(
    "INSERT INTO exam_studio_live_championship_rooms (championship_id, room_id, stage_order, weight_multiplier) VALUES ($1,$2,$3,$4)",
    [championshipId, room.id, stageOrder, weight],
  );
  return { roomId: room.id, stageOrder };
}

export const ExamLiveChampionshipStore = {
  async dashboard(userId: string, sessionId: string): Promise<ChampionshipsDashboard> {
    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const res = await client.query<{
        id: string;
        title: string;
        status: ChampionshipStatus;
        host_user_id: string;
        created_at: Date;
        stage_count: string;
      }>(
        `SELECT c.id, c.title, c.status, c.host_user_id, c.created_at,
                (SELECT COUNT(*)::text FROM exam_studio_live_championship_rooms cr WHERE cr.championship_id = c.id) AS stage_count
         FROM exam_studio_live_championships c
         WHERE c.host_user_id = $1
            OR EXISTS (
              SELECT 1 FROM exam_studio_live_championship_rooms cr
              JOIN exam_studio_live_participants p ON p.room_id = cr.room_id
              WHERE cr.championship_id = c.id AND p.user_id = $1)
         ORDER BY c.created_at DESC
         LIMIT 30`,
        [userId],
      );
      const rooms = await client.query<{ code: string; title: string; status: string }>(
        `SELECT r.code, r.title, r.status
         FROM exam_studio_live_rooms r
         WHERE r.host_user_id = $1
           AND NOT EXISTS (SELECT 1 FROM exam_studio_live_championship_rooms cr WHERE cr.room_id = r.id)
         ORDER BY r.created_at DESC
         LIMIT 50`,
        [userId],
      );
      const championships: ChampionshipSummary[] = res.rows.map((c) => ({
        id: c.id,
        title: c.title,
        status: c.status,
        viewerRole: c.host_user_id === userId ? "host" : "participant",
        stageCount: Number(c.stage_count) || 0,
        createdAt: c.created_at.toISOString(),
      }));
      return { contractVersion: EX3C_CONTRACT_VERSION, championships, linkableRooms: rooms.rows };
    });
  },

  async create(
    hostUserId: string,
    sessionId: string,
    input: { title: unknown; requestId: string; roomCodes?: string[] },
  ): Promise<{ id: string; status: ChampionshipStatus }> {
    const parsed = validateChampionshipConfig(input);
    if (!parsed.ok) throw new LiveRoomError("INVALID_INPUT", 400, parsed.field);
    const roomCodes = (input.roomCodes ?? []).slice(0, MAX_CHAMPIONSHIP_STAGES);
    return transaction(async (client) => {
      await assertSession(client, sessionId, hostUserId);
      const requestHash = secureHash({ title: parsed.title, roomCodes });
      const existing = await client.query<{ id: string; status: ChampionshipStatus; request_hash: string }>(
        "SELECT id, status, request_hash FROM exam_studio_live_championships WHERE host_user_id = $1 AND request_key = $2",
        [hostUserId, input.requestId],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].request_hash !== requestHash) throw new LiveRoomError("IDEMPOTENCY_CONFLICT", 409);
        return { id: existing.rows[0].id, status: existing.rows[0].status };
      }
      const id = randomUUID();
      await client.query(
        `INSERT INTO exam_studio_live_championships (id, host_user_id, title, request_key, request_hash)
         VALUES ($1,$2,$3,$4,$5)`,
        [id, hostUserId, parsed.title, input.requestId, requestHash],
      );
      for (const code of roomCodes) await linkRoom(client, id, hostUserId, code, 1);
      return { id, status: "active" as const };
    });
  },

  /** Vincula uma sala existente do host ou cria uma nova sala já como próxima etapa. */
  async addStage(
    hostUserId: string,
    sessionId: string,
    rawChampionshipId: string,
    input: {
      roomCode?: string;
      weight?: unknown;
      newRoom?: {
        examVersionId: string;
        title: string;
        questionDurationSeconds: number;
        matchMode?: unknown;
        teamCount?: unknown;
        requestId: string;
      };
    },
  ): Promise<{ championshipId: string; roomId: string; roomCode: string; stageOrder: number }> {
    const championshipId = parseId(rawChampionshipId);
    const weight = normalizeStageWeight(input.weight);
    if (!weight.ok) throw new LiveRoomError("INVALID_INPUT", 400, "weightMultiplier");
    if ((input.roomCode ? 1 : 0) + (input.newRoom ? 1 : 0) !== 1) {
      throw new LiveRoomError("INVALID_INPUT", 400, "roomCode");
    }

    // Pré-checagem de posse/estado antes de criar sala nova (evita sala órfã para terceiros).
    await transaction(async (client) => {
      await assertSession(client, sessionId, hostUserId);
      const c = await lockOwnedChampionship(client, hostUserId, championshipId);
      if (c.status !== "active") throw new LiveRoomError("CHAMPIONSHIP_FINISHED", 409);
    });

    let roomCode = input.roomCode ?? "";
    if (input.newRoom) {
      const created = await ExamLiveRoomStore.createRoom(hostUserId, sessionId, input.newRoom);
      roomCode = created.code;
    }

    return transaction(async (client) => {
      await assertSession(client, sessionId, hostUserId);
      const c = await lockOwnedChampionship(client, hostUserId, championshipId);
      if (c.status !== "active") throw new LiveRoomError("CHAMPIONSHIP_FINISHED", 409);
      const linked = await linkRoom(client, championshipId, hostUserId, roomCode, weight.weight);
      return {
        championshipId,
        roomId: linked.roomId,
        roomCode: normalizeRoomCode(roomCode) ?? roomCode,
        stageOrder: linked.stageOrder,
      };
    });
  },

  async get(userId: string, sessionId: string, rawId: string): Promise<ChampionshipDetail> {
    const id = parseId(rawId);
    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const cRes = await client.query<{
        id: string;
        title: string;
        status: ChampionshipStatus;
        host_user_id: string;
        created_at: Date;
        finished_at: Date | null;
      }>(
        "SELECT id, title, status, host_user_id, created_at, finished_at FROM exam_studio_live_championships WHERE id = $1",
        [id],
      );
      const c = cRes.rows[0];
      if (!c) throw new LiveRoomError("NOT_FOUND", 404);
      const isHost = c.host_user_id === userId;
      if (!isHost) {
        const member = await client.query(
          `SELECT 1 FROM exam_studio_live_championship_rooms cr
           JOIN exam_studio_live_participants p ON p.room_id = cr.room_id
           WHERE cr.championship_id = $1 AND p.user_id = $2 LIMIT 1`,
          [id, userId],
        );
        if (!member.rowCount) throw new LiveRoomError("NOT_FOUND", 404);
      }

      const stagesRes = await client.query<{
        stage_order: number;
        room_id: string;
        code: string;
        title: string;
        status: string;
        match_mode: LiveMatchMode;
        weight_multiplier: string;
        viewer_joined: boolean;
      }>(
        `SELECT cr.stage_order, cr.room_id, r.code, r.title, r.status, r.match_mode, cr.weight_multiplier::text,
                EXISTS (SELECT 1 FROM exam_studio_live_participants p WHERE p.room_id = r.id AND p.user_id = $2) AS viewer_joined
         FROM exam_studio_live_championship_rooms cr
         JOIN exam_studio_live_rooms r ON r.id = cr.room_id
         WHERE cr.championship_id = $1
         ORDER BY cr.stage_order ASC`,
        [id, userId],
      );

      const resultsRes = await client.query<{
        room_id: string;
        participant_id: string;
        user_id: string;
        display_name: string;
        joined_at: Date;
        total_points: number;
        correct_time_ms: string;
        correct_count: number;
      }>(
        `SELECT cr.room_id, p.id AS participant_id, p.user_id, p.display_name, p.joined_at, p.total_points,
                COALESCE(SUM(a.response_time_ms) FILTER (WHERE a.is_correct), 0)::bigint AS correct_time_ms,
                (COUNT(a.id) FILTER (WHERE a.is_correct))::int AS correct_count
         FROM exam_studio_live_championship_rooms cr
         JOIN exam_studio_live_rooms r ON r.id = cr.room_id AND r.status = 'finished'
         JOIN exam_studio_live_participants p ON p.room_id = r.id
         LEFT JOIN exam_studio_live_answers a ON a.participant_id = p.id
         WHERE cr.championship_id = $1
         GROUP BY cr.room_id, p.id`,
        [id],
      );
      const resultsByRoom = new Map<string, ChampionshipStageResult[]>();
      for (const r of resultsRes.rows) {
        const list = resultsByRoom.get(r.room_id) ?? [];
        list.push({
          participantId: r.participant_id,
          userId: r.user_id,
          displayName: r.display_name,
          joinedAt: r.joined_at.toISOString(),
          points: r.total_points,
          correctCount: r.correct_count,
          correctTimeMs: Number(r.correct_time_ms),
        });
        resultsByRoom.set(r.room_id, list);
      }

      const standings = aggregateChampionship(
        stagesRes.rows.map((s) => ({
          stageOrder: s.stage_order,
          roomId: s.room_id,
          weight: Number(s.weight_multiplier),
          finished: s.status === "finished",
          results: resultsByRoom.get(s.room_id) ?? [],
        })),
      ).map(({ userId: standingUser, ...rest }) => ({ ...rest, isSelf: standingUser === userId }));

      return {
        contractVersion: EX3C_CONTRACT_VERSION,
        viewerRole: isHost ? "host" : "participant",
        championship: {
          id: c.id,
          title: c.title,
          status: c.status,
          createdAt: c.created_at.toISOString(),
          finishedAt: c.finished_at?.toISOString() ?? null,
        },
        stages: stagesRes.rows.map((s) => ({
          stageOrder: s.stage_order,
          roomId: s.room_id,
          // O código só é exposto ao host e a quem já participa da etapa.
          roomCode: isHost || s.viewer_joined ? s.code : null,
          roomTitle: s.title,
          roomStatus: s.status,
          matchMode: s.match_mode,
          weight: Number(s.weight_multiplier),
        })),
        standings,
        podium: c.status === "finished" ? standings.slice(0, 3) : null,
      };
    });
  },

  async finish(
    hostUserId: string,
    sessionId: string,
    rawId: string,
  ): Promise<{ id: string; status: ChampionshipStatus; finishedAt: string }> {
    const id = parseId(rawId);
    return transaction(async (client) => {
      await assertSession(client, sessionId, hostUserId);
      const c = await lockOwnedChampionship(client, hostUserId, id);
      const stages = await client.query<{ status: string }>(
        `SELECT r.status FROM exam_studio_live_championship_rooms cr
         JOIN exam_studio_live_rooms r ON r.id = cr.room_id WHERE cr.championship_id = $1`,
        [id],
      );
      if (c.status !== "finished") {
        if (stages.rowCount === 0) throw new LiveRoomError("NO_STAGES", 409);
        if (stages.rows.some((s) => s.status !== "finished")) throw new LiveRoomError("OPEN_STAGES", 409);
        await client.query(
          "UPDATE exam_studio_live_championships SET status = 'finished', finished_at = clock_timestamp() WHERE id = $1",
          [id],
        );
      }
      const res = await client.query<{ finished_at: Date }>(
        "SELECT finished_at FROM exam_studio_live_championships WHERE id = $1",
        [id],
      );
      return { id, status: "finished" as const, finishedAt: res.rows[0].finished_at.toISOString() };
    });
  },
};
