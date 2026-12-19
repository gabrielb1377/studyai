import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient, QueryResult, QueryResultRow } from "pg";
import {
  DISCIPLINE_RE,
  EVENT_KEY_RE,
  civilDay,
  computeSummary,
  decideScore,
  isGamificationKind,
  missionById,
  missionBonusKey,
  KIND_RULES,
  type GamificationEventRecord,
  type GamificationKind,
  type GamificationSummary,
} from "@/features/gamification/GamificationEngine";
import { DEFAULT_PROFILE, validateProfile, type GameProfileData } from "@/features/gamification/RpgEngine";
import { transaction } from "@/server/database/Postgres";
import { FutureError, UUID_RE, assertActiveSession } from "./FutureError";

interface EventRow {
  event_key: string;
  kind: GamificationKind;
  xp: number;
  coins: number;
  discipline: string | null;
  day: string;
}

const EVENT_COLUMNS = "event_key, kind, xp, coins, discipline, to_char(day, 'YYYY-MM-DD') AS day";
const MAX_EVENTS = 20_000;

function toRecord(row: EventRow): GamificationEventRecord {
  return { eventKey: row.event_key, kind: row.kind, xp: row.xp, coins: row.coins, discipline: row.discipline, day: row.day };
}

interface Queryable {
  query<T extends QueryResultRow>(text: string, values?: unknown[]): Promise<QueryResult<T>>;
}

async function loadEvents(client: Queryable, userId: string): Promise<GamificationEventRecord[]> {
  const res = await client.query<EventRow>(
    `SELECT ${EVENT_COLUMNS} FROM gamification_events WHERE user_id = $1 ORDER BY created_at ASC LIMIT ${MAX_EVENTS}`,
    [userId],
  );
  return res.rows.map(toRecord);
}

interface ProfileRow {
  version: number;
  data: Partial<GameProfileData>;
}

function mergeProfile(row: ProfileRow | undefined): { version: number; data: GameProfileData } {
  if (!row) return { version: 0, data: DEFAULT_PROFILE };
  const data = row.data as Partial<GameProfileData>;
  return {
    version: row.version,
    data: {
      ...DEFAULT_PROFILE,
      ...data,
      settings: { ...DEFAULT_PROFILE.settings, ...(data.settings ?? {}) },
      mascot: { ...DEFAULT_PROFILE.mascot, ...(data.mascot ?? {}) },
      city: { ...DEFAULT_PROFILE.city, ...(data.city ?? {}) },
      skills: data.skills ?? {},
    },
  };
}

export interface RecordInput {
  kind: string;
  eventKey: string;
  discipline?: string;
  sourceRef?: string;
}

export interface RecordResult {
  created: boolean;
  capped: boolean;
  xp: number;
  coins: number;
  summary: GamificationSummary;
}

async function lockUser(client: PoolClient, userId: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`gamification:${userId}`]);
}

/** Verificação no servidor para atividades que o próprio servidor conhece (sala ao vivo concluída). */
async function verifySource(client: PoolClient, userId: string, kind: GamificationKind, sourceRef: string | undefined) {
  if (kind !== "live_room_finished") return;
  if (!sourceRef || !UUID_RE.test(sourceRef)) throw new FutureError("SOURCE_REQUIRED", 400, { field: "sourceRef" });
  const res = await client.query(
    `SELECT 1 FROM exam_studio_live_rooms r
       JOIN exam_studio_live_participants p ON p.room_id = r.id
      WHERE r.id = $1 AND r.status = 'finished' AND p.user_id = $2`,
    [sourceRef.toLowerCase(), userId],
  );
  if (!res.rowCount) throw new FutureError("SOURCE_NOT_VERIFIED", 404);
}

export const GamificationStore = {
  async dashboard(userId: string, sessionId: string) {
    return transaction(async (client) => {
      await assertActiveSession(client, sessionId, userId);
      const today = civilDay(new Date());
      const events = await loadEvents(client, userId);
      const profileRes = await client.query<ProfileRow>("SELECT version, data FROM game_profiles WHERE user_id = $1", [userId]);
      return { summary: computeSummary(events, today), profile: mergeProfile(profileRes.rows[0]) };
    });
  },

  async record(userId: string, sessionId: string, input: RecordInput): Promise<RecordResult> {
    if (!isGamificationKind(input.kind) || input.kind === "mission_bonus") throw new FutureError("INVALID_INPUT", 400, { field: "kind" });
    if (typeof input.eventKey !== "string" || !EVENT_KEY_RE.test(input.eventKey)) throw new FutureError("INVALID_INPUT", 400, { field: "eventKey" });
    if (input.discipline !== undefined && (typeof input.discipline !== "string" || !DISCIPLINE_RE.test(input.discipline))) {
      throw new FutureError("INVALID_INPUT", 400, { field: "discipline" });
    }
    if (input.sourceRef !== undefined && (typeof input.sourceRef !== "string" || input.sourceRef.length > 120)) {
      throw new FutureError("INVALID_INPUT", 400, { field: "sourceRef" });
    }
    const kind = input.kind;
    return transaction(async (client) => {
      await assertActiveSession(client, sessionId, userId);
      await lockUser(client, userId);
      const today = civilDay(new Date());
      const existing = await client.query<EventRow>(
        `SELECT ${EVENT_COLUMNS} FROM gamification_events WHERE user_id = $1 AND event_key = $2`,
        [userId, input.eventKey],
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        return { created: false, capped: row.xp === 0 && row.coins === 0, xp: row.xp, coins: row.coins, summary: computeSummary(await loadEvents(client, userId), today) };
      }
      await verifySource(client, userId, kind, input.sourceRef);
      const counted = await client.query<{ n: string }>(
        "SELECT COUNT(*)::text AS n FROM gamification_events WHERE user_id = $1 AND kind = $2 AND day = $3::date AND xp > 0",
        [userId, kind, today],
      );
      const decision = decideScore(kind, Number(counted.rows[0].n));
      await client.query(
        `INSERT INTO gamification_events (id, user_id, event_key, kind, xp, coins, discipline, source_ref, day)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date)`,
        [randomUUID(), userId, input.eventKey, kind, decision.xp, decision.coins, input.discipline ?? null, input.sourceRef ?? null, today],
      );
      return { created: true, capped: decision.capped, xp: decision.xp, coins: decision.coins, summary: computeSummary(await loadEvents(client, userId), today) };
    });
  },

  async claimMission(userId: string, sessionId: string, missionId: string) {
    if (typeof missionId !== "string" || missionId.length > 60) throw new FutureError("INVALID_INPUT", 400, { field: "missionId" });
    return transaction(async (client) => {
      await assertActiveSession(client, sessionId, userId);
      await lockUser(client, userId);
      const today = civilDay(new Date());
      const mission = missionById(missionId, today);
      if (!mission) throw new FutureError("NOT_FOUND", 404);
      const events = await loadEvents(client, userId);
      const status = computeSummary(events, today).missions.find((entry) => entry.id === mission.id);
      if (!status) throw new FutureError("NOT_FOUND", 404);
      if (status.claimed) return { created: false, summary: computeSummary(events, today) };
      if (!status.completed) throw new FutureError("MISSION_INCOMPLETE", 409);
      const coins = Math.min(mission.bonusCoins, KIND_RULES.mission_bonus.coins);
      const inserted = await client.query(
        `INSERT INTO gamification_events (id, user_id, event_key, kind, xp, coins, source_ref, day)
         VALUES ($1, $2, $3, 'mission_bonus', 0, $4, $5, $6::date) ON CONFLICT (user_id, event_key) DO NOTHING`,
        [randomUUID(), userId, missionBonusKey(mission, today), coins, mission.id, today],
      );
      return { created: (inserted.rowCount ?? 0) > 0, summary: computeSummary(await loadEvents(client, userId), today) };
    });
  },

  async saveProfile(userId: string, sessionId: string, expectedVersion: number, raw: unknown) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) throw new FutureError("INVALID_INPUT", 400, { field: "expectedVersion" });
    return transaction(async (client) => {
      await assertActiveSession(client, sessionId, userId);
      await lockUser(client, userId);
      const today = civilDay(new Date());
      const summary = computeSummary(await loadEvents(client, userId), today);
      const validated = validateProfile(raw, summary);
      if (!validated.ok) throw new FutureError("INVALID_PROFILE", 400, { field: validated.issue.field, message: validated.issue.message });
      const current = await client.query<ProfileRow>("SELECT version, data FROM game_profiles WHERE user_id = $1 FOR UPDATE", [userId]);
      const version = current.rows[0]?.version ?? 0;
      if (version !== expectedVersion) throw new FutureError("VERSION_CONFLICT", 409);
      if (version === 0) {
        await client.query("INSERT INTO game_profiles (user_id, version, data) VALUES ($1, 1, $2::jsonb)", [userId, JSON.stringify(validated.data)]);
      } else {
        await client.query("UPDATE game_profiles SET version = version + 1, data = $2::jsonb, updated_at = clock_timestamp() WHERE user_id = $1", [
          userId,
          JSON.stringify(validated.data),
        ]);
      }
      return { profile: { version: version + 1, data: validated.data }, summary };
    });
  },
};
