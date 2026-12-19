import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import {
  computeLivePoints,
  LIVE_SPEED_BONUS_RATIO,
  normalizeTeamKey,
  pickBalancedTeam,
  rankLiveParticipants,
  rankLiveTeams,
  validateLiveRoomConfig,
  type LiveRankInput,
} from "../src/features/exam-studio/live/contracts";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX3B-2026!";
const VALID_UUID = "11111111-1111-4111-8111-111111111111";

function rank(over: Partial<LiveRankInput> & { participantId: string }): LiveRankInput {
  return {
    displayName: over.participantId,
    joinedAt: "2026-12-07T18:00:00.000Z",
    teamKey: null,
    points: 0,
    correctTimeMs: 0,
    ...over,
  };
}

test.describe("EX-3B — Contratos puros: pontuação por velocidade, desempate e equipes", () => {
  test("fórmula: errada = 0; correta = base + bônus linear (0ms, metade, limite, clamp)", () => {
    const base = { scoreUnits: 100, durationMs: 20_000 };
    expect(computeLivePoints({ ...base, isCorrect: false, elapsedMs: 0 }).total).toBe(0);
    expect(computeLivePoints({ ...base, isCorrect: false, elapsedMs: 5_000 })).toMatchObject({ basePoints: 0, speedBonus: 0 });
    expect(computeLivePoints({ ...base, isCorrect: true, elapsedMs: 0 })).toEqual({
      basePoints: 100,
      speedBonus: 50,
      total: 150,
      elapsedMs: 0,
    });
    expect(computeLivePoints({ ...base, isCorrect: true, elapsedMs: 10_000 })).toMatchObject({ speedBonus: 25, total: 125 });
    expect(computeLivePoints({ ...base, isCorrect: true, elapsedMs: 20_000 })).toMatchObject({ speedBonus: 0, total: 100 });
    expect(computeLivePoints({ ...base, isCorrect: true, elapsedMs: -500 })).toMatchObject({ elapsedMs: 0, total: 150 });
    expect(computeLivePoints({ ...base, isCorrect: true, elapsedMs: 99_999 })).toMatchObject({ elapsedMs: 20_000, total: 100 });
    expect(computeLivePoints({ ...base, isCorrect: true, scoreUnits: 200, elapsedMs: 0 }).total).toBe(300);
    expect(computeLivePoints({ ...base, isCorrect: true, elapsedMs: 1_000 }).total).toBeGreaterThan(
      computeLivePoints({ ...base, isCorrect: true, elapsedMs: 19_000 }).total,
    );
    expect(LIVE_SPEED_BONUS_RATIO).toBe(0.5);
  });

  test("desempate determinístico: pontos, menor tempo dos acertos, joinedAt, participantId", () => {
    const ranked = rankLiveParticipants([
      rank({ participantId: "d", points: 100, correctTimeMs: 5_000, joinedAt: "2026-12-07T18:00:03.000Z" }),
      rank({ participantId: "c", points: 100, correctTimeMs: 5_000, joinedAt: "2026-12-07T18:00:01.000Z" }),
      rank({ participantId: "b", points: 100, correctTimeMs: 3_000, joinedAt: "2026-12-07T18:00:09.000Z" }),
      rank({ participantId: "a", points: 120, correctTimeMs: 9_000 }),
      rank({ participantId: "f", points: 100, correctTimeMs: 5_000, joinedAt: "2026-12-07T18:00:01.000Z" }),
    ]);
    expect(ranked.map((r) => r.participantId)).toEqual(["a", "b", "c", "f", "d"]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  test("equipes: média por integrante evita injustiça de tamanho; ranking estável", () => {
    const teams = [
      { key: "team_1", label: "Azul" },
      { key: "team_2", label: "Verde" },
      { key: "team_3", label: "Laranja" },
    ];
    const standings = rankLiveTeams(teams, [
      { teamKey: "team_1", points: 100, correctTimeMs: 1_000 },
      { teamKey: "team_1", points: 100, correctTimeMs: 1_000 },
      { teamKey: "team_1", points: 100, correctTimeMs: 1_000 },
      { teamKey: "team_2", points: 250, correctTimeMs: 1_000 },
      { teamKey: "team_2", points: 0, correctTimeMs: 0 },
    ]);
    expect(standings.map((s) => s.teamKey)).toEqual(["team_2", "team_1", "team_3"]);
    expect(standings[0]).toMatchObject({ totalPoints: 250, averagePoints: 125, memberCount: 2, rank: 1 });
    expect(standings[1]).toMatchObject({ totalPoints: 300, averagePoints: 100, memberCount: 3 });
    expect(standings[2]).toMatchObject({ totalPoints: 0, averagePoints: 0, memberCount: 0 });
  });

  test("configuração de equipes, atribuição balanceada e chaves válidas", () => {
    const ok = { title: "Sala Teste", examVersionId: VALID_UUID, questionDurationSeconds: 30 };
    expect(validateLiveRoomConfig(ok)).toMatchObject({ ok: true, matchMode: "individual", teamCount: null });
    expect(validateLiveRoomConfig({ ...ok, matchMode: "teams", teamCount: 3 })).toMatchObject({
      ok: true,
      matchMode: "teams",
      teamCount: 3,
    });
    for (const bad of [
      { matchMode: "teams" },
      { matchMode: "teams", teamCount: 1 },
      { matchMode: "teams", teamCount: 5 },
      { matchMode: "x" },
      { teamCount: 2 },
    ]) {
      expect(validateLiveRoomConfig({ ...ok, ...bad }).ok).toBe(false);
    }
    expect(pickBalancedTeam(3, { team_1: 2, team_2: 1, team_3: 1 })).toBe("team_2");
    expect(pickBalancedTeam(2, {})).toBe("team_1");
    expect(pickBalancedTeam(null, {})).toBeNull();
    expect(normalizeTeamKey("team_2", 2)).toBe("team_2");
    expect(normalizeTeamKey("team_3", 2)).toBeNull();
    expect(normalizeTeamKey("evil", 4)).toBeNull();
  });

  test("migration 0013 e rollback estão sincronizados com schema.sql", () => {
    const read = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");
    const schema = read("src/server/database/schema.sql");
    const m0013 = read("migrations/0013_ex3b_scoring_teams_podium.sql");
    const rb0013 = read("migrations/0013_ex3b_scoring_teams_podium.rollback.sql");
    expect(schema.trimEnd().includes(m0013.trimEnd())).toBe(true);
    for (const column of [
      "match_mode",
      "team_count",
      "team_key",
      "team_label",
      "total_points",
      "response_time_ms",
      "points_awarded",
    ]) {
      expect(m0013).toContain(`ADD COLUMN IF NOT EXISTS ${column}`);
      expect(rb0013).toContain(`DROP COLUMN IF EXISTS ${column}`);
    }
  });
});

async function seedAccount(label: string) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const id = `ex3b-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [
      id,
      email,
      hash,
    ]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Jogador ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email, name: `Jogador ${label}` };
}

async function login(request: APIRequestContext, email: string, userId: string) {
  const base = testClientHeaders(`ex3b:${email}`);
  const res = await request.post("/auth/login", {
    headers: base,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "EX-3B Playwright" },
  });
  expect(res.ok(), `login ${res.status()}: ${await res.text()}`).toBe(true);
  const session = (await (await request.get("/auth/session", { headers: base })).json()) as { csrfToken: string };
  return {
    read: { ...base, "x-studyai-session-user": userId },
    write: { ...base, "x-studyai-session-user": userId, "x-csrf-token": session.csrfToken },
  };
}
type Auth = Awaited<ReturnType<typeof login>>;

async function createAndPublishExam(ctx: APIRequestContext, auth: Auth) {
  const createQuestion = async (draft: Record<string, unknown>) => {
    const q = await ctx.post("/api/exam-studio/questions", {
      headers: auth.write,
      data: { idempotencyKey: `q-${randomUUID()}`, draft },
    });
    expect(q.status()).toBe(201);
    const question = (await q.json()) as { id: string; revision: number };
    const ap = await ctx.post(`/api/exam-studio/questions/${question.id}/versions`, {
      headers: auth.write,
      data: { expectedRevision: question.revision, idempotencyKey: `ap-${randomUUID()}` },
    });
    expect(ap.status()).toBe(201);
    return ((await ap.json()) as { id: string }).id;
  };
  const common = {
    discipline: "Física",
    topics: ["Dinâmica"],
    tags: ["ex3b"],
    difficulty: "easy",
    style: "college",
    maxUnits: 100,
    assets: [],
    provenance: { kind: "manual" },
  };
  const q1 = await createQuestion({
    ...common,
    kind: "true_false",
    title: "EX3B Q1",
    prompt: "A resultante nula implica aceleração nula.",
    fields: {},
    correction: { correct: true, explanation: "Segunda lei de Newton." },
  });
  const q2 = await createQuestion({
    ...common,
    kind: "single_choice",
    title: "EX3B Q2",
    prompt: "Quanto vale 7 × 8?",
    fields: {
      options: [
        { id: "a", text: "54" },
        { id: "b", text: "56" },
      ],
    },
    correction: { correctId: "b", explanation: "7 × 8 = 56." },
  });
  const e = await ctx.post("/api/exam-studio/exams", {
    headers: auth.write,
    data: {
      idempotencyKey: `e-${randomUUID()}`,
      draft: { title: "Prova Ao Vivo EX-3B", instructions: "Responda rápido.", items: [] },
    },
  });
  const exam = (await e.json()) as { id: string; revision: number };
  const saved = await ctx.patch(`/api/exam-studio/exams/${exam.id}`, {
    headers: auth.write,
    data: {
      expectedRevision: exam.revision,
      title: "Prova Ao Vivo EX-3B",
      instructions: "Responda rápido.",
      items: [
        { id: "item-1", questionVersionId: q1, maxUnits: 100 },
        { id: "item-2", questionVersionId: q2, maxUnits: 100 },
      ],
    },
  });
  const rev = (await saved.json()) as { revision: number };
  const pub = await ctx.post(`/api/exam-studio/exams/${exam.id}/publish`, {
    headers: auth.write,
    data: { expectedRevision: rev.revision, idempotencyKey: `pub-${randomUUID()}`, approved: true },
  });
  expect(pub.status()).toBe(201);
  return { versionId: ((await pub.json()) as { id: string }).id };
}

type Board = {
  participantId: string;
  displayName: string;
  rank: number;
  points: number;
  teamKey: string | null;
  roundPoints: number | null;
}[];
type RoomJson = {
  room: { status: string; matchMode: string; teamCount: number | null };
  leaderboard: Board | null;
  teamStandings:
    | { teamKey: string; rank: number; totalPoints: number; averagePoints: number; memberCount: number }[]
    | null;
  participants: { participantId: string; teamKey: string | null; isSelf: boolean }[];
  myAnswer: { pointsAwarded?: number; basePoints?: number; speedBonus?: number; isCorrect?: boolean } | null;
};

async function withPool<T>(fn: (pool: Pool) => Promise<T>) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

test.describe("EX-3B — PostgreSQL real: pontuação no servidor, sigilo, equipes, desempate e isolamento", () => {
  test.skip(process.env.EX3B_PG_FIXTURE !== "1", "Requer runner PostgreSQL descartável + Chromium (EX3B_PG_FIXTURE=1).");

  test("API + PG: bônus de velocidade via relógio do servidor, zero vazamento em question_open, equipes travadas após o lobby", async ({
    playwright,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const accounts = await Promise.all(["host", "p1", "p2", "p3", "out"].map((l) => seedAccount(l)));
    const [host, p1, p2, p3, outsider] = accounts;
    const ctxs = await Promise.all(accounts.map(() => playwright.request.newContext({ baseURL })));
    try {
      const [aH, a1, a2, a3, aO] = await Promise.all(ctxs.map((c, i) => login(c, accounts[i].email, accounts[i].id)));
      const [cH, c1, c2, c3, cO] = ctxs;
      void host;
      void outsider;
      const exam = await createAndPublishExam(cH, aH);

      const create = (data: Record<string, unknown>) =>
        cH.post("/api/exam-studio/live-rooms", {
          headers: aH.write,
          data: {
            examVersionId: exam.versionId,
            title: "Batalha EX-3B",
            questionDurationSeconds: 20,
            requestId: randomUUID(),
            ...data,
          },
        });
      for (const bad of [
        { matchMode: "teams" },
        { matchMode: "teams", teamCount: 5 },
        { matchMode: "individual", teamCount: 2 },
        { matchMode: "chaos" },
      ]) {
        expect((await create(bad)).status(), JSON.stringify(bad)).toBe(400);
      }
      const teamsRes = await create({ matchMode: "teams", teamCount: 2 });
      expect(teamsRes.status()).toBe(201);
      const { code, id: roomId } = (await teamsRes.json()) as { code: string; id: string };
      const indRes = await create({});
      expect(indRes.status()).toBe(201);
      const ind = (await indRes.json()) as { code: string; id: string };

      const join = (ctx: APIRequestContext, auth: Auth, c: string) =>
        ctx.post(`/api/exam-studio/live-rooms/${c}/join`, { headers: auth.write, data: { requestId: randomUUID() } });
      const state = async (ctx: APIRequestContext, auth: Auth, c: string) => {
        const res = await ctx.get(`/api/exam-studio/live-rooms/${c}`, { headers: auth.read });
        return { status: res.status(), text: await res.text() };
      };
      const stateJson = async (ctx: APIRequestContext, auth: Auth, c: string) => {
        const r = await state(ctx, auth, c);
        expect(r.status).toBe(200);
        return JSON.parse(r.text) as RoomJson;
      };
      const setTeam = (ctx: APIRequestContext, auth: Auth, c: string, teamKey: string) =>
        ctx.post(`/api/exam-studio/live-rooms/${c}/team`, { headers: auth.write, data: { teamKey } });
      const advance = async () =>
        expect(
          (await cH.post(`/api/exam-studio/live-rooms/${code}/advance`, { headers: aH.write, data: { action: "advance" } })).status(),
        ).toBe(200);
      const answer = (ctx: APIRequestContext, auth: Auth, questionIndex: number, ans: unknown) =>
        ctx.post(`/api/exam-studio/live-rooms/${code}/answer`, {
          headers: auth.write,
          data: { questionIndex, answer: ans, requestId: randomUUID() },
        });

      // Entradas: atribuição automática balanceada
      for (const [ctx, auth] of [
        [c1, a1],
        [c2, a2],
        [c3, a3],
      ] as const) {
        expect((await join(ctx, auth, code)).status()).toBe(200);
      }
      const lobby = await stateJson(c1, a1, code);
      expect(lobby.room).toMatchObject({ matchMode: "teams", teamCount: 2 });
      expect(lobby.leaderboard).toBeNull();
      expect(lobby.participants.map((p) => p.teamKey)).toEqual(["team_1", "team_2", "team_1"]);

      // Troca de equipe no lobby: ok; chave inválida 400; fora da sala/host 404; sala individual 409
      expect((await setTeam(c2, a2, code, "team_1")).status()).toBe(200);
      expect((await stateJson(c2, a2, code)).participants.find((p) => p.isSelf)?.teamKey).toBe("team_1");
      expect((await setTeam(c2, a2, code, "team_2")).status()).toBe(200);
      expect((await setTeam(c2, a2, code, "team_3")).status()).toBe(400);
      expect((await setTeam(cO, aO, code, "team_1")).status()).toBe(404);
      expect((await setTeam(cH, aH, code, "team_1")).status()).toBe(404);
      expect((await join(c1, a1, ind.code)).status()).toBe(200);
      expect((await setTeam(c1, a1, ind.code, "team_1")).status()).toBe(409);

      // Isolamento cross-room
      expect((await state(cO, aO, code)).status).toBe(404);

      // Rodada 1
      await advance();
      const lockedRes = await setTeam(c2, a2, code, "team_1");
      expect(lockedRes.status()).toBe(409);
      expect(((await lockedRes.json()) as { error: string }).error).toBe("TEAM_LOCKED");

      // Cliente não informa tempo: campo extra é rejeitado
      const forged = await c1.post(`/api/exam-studio/live-rooms/${code}/answer`, {
        headers: a1.write,
        data: { questionIndex: 0, answer: { kind: "true_false", value: true }, requestId: randomUUID(), responseTimeMs: 1 },
      });
      expect(forged.status()).toBe(400);

      const r1 = await answer(c1, a1, 0, { kind: "true_false", value: true });
      expect(r1.status()).toBe(200);
      expect(await r1.json()).not.toHaveProperty("pointsAwarded");
      await withPool((pool) =>
        pool.query(
          "UPDATE exam_studio_live_rooms SET question_started_at = question_started_at - INTERVAL '15 seconds', question_ends_at = question_ends_at - INTERVAL '15 seconds' WHERE id = $1",
          [roomId],
        ),
      );
      expect((await answer(c2, a2, 0, { kind: "true_false", value: true })).status()).toBe(200);
      expect((await answer(c3, a3, 0, { kind: "true_false", value: false })).status()).toBe(200);

      // SIGILO durante question_open
      for (const [ctx, auth] of [
        [cH, aH],
        [c1, a1],
        [c2, a2],
        [c3, a3],
      ] as const) {
        const r = await state(ctx, auth, code);
        expect(r.status).toBe(200);
        expect(r.text).not.toMatch(/pointsAwarded|speedBonus|basePoints|roundPoints|responseTimeMs/);
        const json = JSON.parse(r.text) as RoomJson;
        expect(json.room.status).toBe("question_open");
        expect(json.leaderboard).toBeNull();
        expect(json.teamStandings).toBeNull();
        expect(json.myAnswer?.isCorrect).toBeUndefined();
      }

      // Pontuação gravada pelo servidor
      const rows = await withPool(
        async (pool) =>
          (
            await pool.query<{ user_id: string; points_awarded: number; response_time_ms: number; is_correct: boolean }>(
              `SELECT p.user_id, a.points_awarded, a.response_time_ms, a.is_correct
               FROM exam_studio_live_answers a JOIN exam_studio_live_participants p ON p.id = a.participant_id
               WHERE a.room_id = $1 AND a.question_index = 0`,
              [roomId],
            )
          ).rows,
      );
      const byUser = new Map(rows.map((r) => [r.user_id, r]));
      const fast = byUser.get(p1.id)!;
      const slow = byUser.get(p2.id)!;
      const wrong = byUser.get(p3.id)!;
      expect(fast.points_awarded).toBeGreaterThan(slow.points_awarded); // CA-01
      expect(fast.points_awarded).toBeGreaterThanOrEqual(140);
      expect(fast.response_time_ms).toBeLessThan(5_000);
      expect(slow.response_time_ms).toBeGreaterThanOrEqual(15_000);
      expect(slow.response_time_ms).toBeLessThanOrEqual(20_000);
      expect(slow.points_awarded).toBeGreaterThanOrEqual(100);
      expect(slow.points_awarded).toBeLessThanOrEqual(112);
      expect(wrong).toMatchObject({ points_awarded: 0, is_correct: false });

      // Revelação
      await advance();
      const rev = await stateJson(c1, a1, code);
      expect(rev.myAnswer).toMatchObject({ isCorrect: true, pointsAwarded: fast.points_awarded, basePoints: 100 });
      expect(rev.myAnswer?.speedBonus).toBe(fast.points_awarded - 100);
      expect(rev.leaderboard?.map((e) => e.points)).toEqual([fast.points_awarded, slow.points_awarded, 0]);
      expect(rev.leaderboard?.map((e) => e.rank)).toEqual([1, 2, 3]);
      expect(rev.leaderboard?.[0].roundPoints).toBe(fast.points_awarded);
      expect(rev.teamStandings?.map((t) => t.teamKey)).toEqual(["team_2", "team_1"]);
      expect(rev.teamStandings?.[0]).toMatchObject({ totalPoints: slow.points_awarded, memberCount: 1 });
      expect(rev.teamStandings?.[1]).toMatchObject({
        totalPoints: fast.points_awarded,
        memberCount: 2,
        averagePoints: fast.points_awarded / 2,
      });
      expect((await state(cO, aO, code)).status).toBe(404);

      // Rodada 2 aberta: P2 acerta, mas o placar visível segue só com a rodada 1
      await advance();
      expect((await answer(c2, a2, 1, { kind: "single_choice", optionId: "b" })).status()).toBe(200);
      const open2 = await stateJson(c3, a3, code);
      expect(open2.room.status).toBe("question_open");
      expect(open2.leaderboard?.map((e) => e.points)).toEqual([fast.points_awarded, slow.points_awarded, 0]);
      expect(open2.leaderboard?.every((e) => e.roundPoints === null)).toBe(true);
      const totals = await withPool(
        async (pool) =>
          (
            await pool.query<{ user_id: string; total_points: number }>(
              "SELECT user_id, total_points FROM exam_studio_live_participants WHERE room_id = $1",
              [roomId],
            )
          ).rows,
      );
      expect(totals.find((t) => t.user_id === p2.id)!.total_points).toBeGreaterThan(slow.points_awarded);

      // Reveal 2 -> finished
      await advance();
      await advance();
      const fin = await stateJson(c1, a1, code);
      expect(fin.room.status).toBe("finished");
      expect(fin.leaderboard?.[0].participantId).toBe(fin.participants.find((p) => p.teamKey === "team_2")?.participantId);
      expect(fin.leaderboard?.map((e) => e.rank)).toEqual([1, 2, 3]);
      expect(fin.teamStandings?.[0].teamKey).toBe("team_2");

      const mismatch = await withPool(
        async (pool) =>
          (
            await pool.query(
              `SELECT p.id FROM exam_studio_live_participants p
               WHERE p.room_id = $1 AND p.total_points <> COALESCE((SELECT SUM(points_awarded) FROM exam_studio_live_answers a WHERE a.participant_id = p.id), 0)`,
              [roomId],
            )
          ).rowCount,
      );
      expect(mismatch).toBe(0);
    } finally {
      await Promise.all(ctxs.map((c) => c.dispose()));
    }
  });

  test("API + PG: desempate por menor tempo dos acertos e depois ordem de entrada; modo individual sem equipes", async ({
    playwright,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const accounts = await Promise.all(["thost", "tp1", "tp2"].map((l) => seedAccount(l)));
    const [, p1, p2] = accounts;
    const ctxs = await Promise.all(accounts.map(() => playwright.request.newContext({ baseURL })));
    try {
      const [aH, a1, a2] = await Promise.all(ctxs.map((c, i) => login(c, accounts[i].email, accounts[i].id)));
      const [cH, c1, c2] = ctxs;
      const exam = await createAndPublishExam(cH, aH);
      const created = await cH.post("/api/exam-studio/live-rooms", {
        headers: aH.write,
        data: { examVersionId: exam.versionId, title: "Desempate EX-3B", questionDurationSeconds: 30, requestId: randomUUID() },
      });
      const { code, id: roomId } = (await created.json()) as { code: string; id: string };
      for (const [ctx, auth] of [
        [c1, a1],
        [c2, a2],
      ] as const) {
        expect(
          (await ctx.post(`/api/exam-studio/live-rooms/${code}/join`, { headers: auth.write, data: { requestId: randomUUID() } })).status(),
        ).toBe(200);
      }
      const adv = () =>
        cH.post(`/api/exam-studio/live-rooms/${code}/advance`, { headers: aH.write, data: { action: "advance" } });
      expect((await adv()).status()).toBe(200);
      for (const [ctx, auth] of [
        [c1, a1],
        [c2, a2],
      ] as const) {
        const res = await ctx.post(`/api/exam-studio/live-rooms/${code}/answer`, {
          headers: auth.write,
          data: { questionIndex: 0, answer: { kind: "true_false", value: true }, requestId: randomUUID() },
        });
        expect(res.status()).toBe(200);
      }
      expect((await adv()).status()).toBe(200);

      const setTie = (t1: number, t2: number) =>
        withPool(async (pool) => {
          await pool.query(
            `UPDATE exam_studio_live_answers a SET points_awarded = 120,
               response_time_ms = CASE WHEN p.user_id = $2 THEN $3::int ELSE $4::int END
             FROM exam_studio_live_participants p WHERE a.participant_id = p.id AND a.room_id = $1`,
            [roomId, p1.id, t1, t2],
          );
          await pool.query("UPDATE exam_studio_live_participants SET total_points = 120 WHERE room_id = $1", [roomId]);
        });
      const order = async () => {
        const res = await c1.get(`/api/exam-studio/live-rooms/${code}`, { headers: a1.read });
        const json = (await res.json()) as RoomJson;
        expect(json.room.matchMode).toBe("individual");
        expect(json.teamStandings).toBeNull();
        return json.leaderboard!.map((e) => e.participantId);
      };
      const ids = await withPool(async (pool) =>
        Object.fromEntries(
          (
            await pool.query<{ user_id: string; id: string }>(
              "SELECT user_id, id FROM exam_studio_live_participants WHERE room_id = $1",
              [roomId],
            )
          ).rows.map((r) => [r.user_id, r.id]),
        ),
      );
      await setTie(5_000, 3_000); // P2 mais rápido vence o empate
      expect(await order()).toEqual([ids[p2.id], ids[p1.id]]);
      await setTie(3_000, 3_000); // tempos iguais: quem entrou primeiro (P1)
      expect(await order()).toEqual([ids[p1.id], ids[p2.id]]);
    } finally {
      await Promise.all(ctxs.map((c) => c.dispose()));
    }
  });

  test("E2E Chromium multi-usuário: equipes, bônus de velocidade, ranking parcial e pódio final (host desktop + 2 participantes 390x844)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const [host, p1, p2] = await Promise.all(["e2ehost", "e2ep1", "e2ep2"].map((l) => seedAccount(l)));
    const [hostCtx, ctx1, ctx2] = await Promise.all([
      browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } }),
      browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
      browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
    ]);
    const [hostPage, page1, page2] = await Promise.all([hostCtx.newPage(), ctx1.newPage(), ctx2.newPage()]);
    const overflow = (page: Page) =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    try {
      const hostAuth = await login(hostPage.request, host.email, host.id);
      await login(page1.request, p1.email, p1.id);
      await login(page2.request, p2.email, p2.id);
      await ctx1.setExtraHTTPHeaders(testClientHeaders(`ex3b:${p1.email}`));
      await ctx2.setExtraHTTPHeaders(testClientHeaders(`ex3b:${p2.email}`));
      await createAndPublishExam(hostPage.request, hostAuth);

      await hostPage.goto("/provas/studio/ao-vivo");
      await expect(hostPage.getByRole("heading", { name: "Criar sala ao vivo (Host)" })).toBeVisible({ timeout: 15_000 });
      await hostPage.getByLabel("Nome da sala").fill("Batalha Homologada");
      await hostPage.getByLabel("Tempo por pergunta (10 a 120 segundos)").fill("30");
      await hostPage.getByTestId("live-mode-teams").click();
      await hostPage.getByLabel("Número de equipes").selectOption("2");
      await hostPage.getByRole("button", { name: "Criar sala ao vivo" }).click();
      await expect(hostPage.getByRole("heading", { name: "Batalha Homologada" })).toBeVisible({ timeout: 10_000 });
      const roomCode = (await hostPage.locator("main#conteudo").innerText()).match(
        /Código da sala:\s*([2-9A-HJ-NP-Z]{6,8})/,
      )![1];

      for (const page of [page1, page2]) {
        await page.goto("/provas/studio/ao-vivo");
        await page.getByLabel("Código da sala").fill(roomCode);
        await page.getByRole("button", { name: "Entrar no lobby" }).click();
        await expect(page.getByTestId("live-team-lobby")).toBeVisible({ timeout: 10_000 });
      }
      await page1.getByTestId("live-team-pick-team_1").click();
      await expect(page1.getByTestId("live-team-pick-team_1")).toHaveAttribute("aria-pressed", "true");
      await page2.getByTestId("live-team-pick-team_2").click();
      await expect(page2.getByTestId("live-team-pick-team_2")).toHaveAttribute("aria-pressed", "true");
      await expect(hostPage.getByTestId("live-team-members-team_1")).toContainText(p1.name, { timeout: 10_000 });
      await expect(hostPage.getByTestId("live-team-members-team_2")).toContainText(p2.name, { timeout: 10_000 });
      expect(await overflow(page1)).toBeLessThanOrEqual(0);

      // Rodada 1: P1 responde na hora; relógio do servidor avança 12s; P2 responde depois
      await hostPage.getByRole("button", { name: "Iniciar Pergunta 1" }).click();
      for (const page of [page1, page2]) {
        await expect(page.getByText("Pergunta 1 de 2", { exact: false })).toBeVisible({ timeout: 10_000 });
      }
      await page1.getByLabel("Verdadeiro", { exact: true }).check();
      await page1.getByRole("button", { name: "Enviar resposta" }).click();
      await expect(page1.getByText(/Resposta enviada nesta rodada/)).toBeVisible({ timeout: 10_000 });
      await expect(page1.locator("main#conteudo")).not.toContainText(/pts \(base/);
      await withPool((pool) =>
        pool.query(
          `UPDATE exam_studio_live_rooms SET question_started_at = question_started_at - INTERVAL '12 seconds', question_ends_at = question_ends_at - INTERVAL '12 seconds'
           WHERE host_user_id = $1 AND code = $2`,
          [host.id, roomCode],
        ),
      );
      await page2.getByLabel("Verdadeiro", { exact: true }).check();
      await page2.getByRole("button", { name: "Enviar resposta" }).click();
      await expect(page2.getByText(/Resposta enviada nesta rodada/)).toBeVisible({ timeout: 10_000 });

      // Revelação: pontos da rodada e ranking parcial
      await hostPage.getByRole("button", { name: "Revelar resposta" }).click();
      await expect(page1.getByTestId("live-my-points")).toContainText("base 100", { timeout: 10_000 });
      await expect(page2.getByTestId("live-my-points")).toContainText("base 100", { timeout: 10_000 });
      const pts = async (page: Page) =>
        Number(((await page.getByTestId("live-my-points").innerText()).match(/\+(\d+) pts/) ?? [])[1]);
      expect(await pts(page1)).toBeGreaterThan(await pts(page2));
      await expect(hostPage.getByTestId("live-leaderboard-row").first()).toContainText(p1.name);
      await expect(hostPage.getByTestId("live-team-row")).toHaveCount(2);
      await expect(page2.getByTestId("live-team-standings")).toBeVisible();
      expect(await overflow(page1)).toBeLessThanOrEqual(0);
      expect(await overflow(page2)).toBeLessThanOrEqual(0);

      // Rodada 2 e encerramento
      await hostPage.getByRole("button", { name: "Próxima pergunta" }).click();
      for (const page of [page1, page2]) {
        await expect(page.getByText("Pergunta 2 de 2", { exact: false })).toBeVisible({ timeout: 10_000 });
        await page.getByLabel("56", { exact: true }).check();
        await page.getByRole("button", { name: "Enviar resposta" }).click();
        await expect(page.getByText(/Resposta enviada nesta rodada/)).toBeVisible({ timeout: 10_000 });
      }
      await hostPage.getByRole("button", { name: "Revelar resposta" }).click();
      await hostPage.getByRole("button", { name: "Encerrar sala" }).click();

      for (const page of [hostPage, page1, page2]) {
        await expect(page.getByRole("heading", { name: "Sala encerrada" })).toBeVisible({ timeout: 10_000 });
        await expect(page.getByTestId("live-podium")).toBeVisible();
        await expect(page.getByTestId("live-podium-place")).toHaveCount(2);
        await expect(page.getByTestId("live-winning-team")).toContainText("Equipe campeã");
        expect(await overflow(page)).toBeLessThanOrEqual(0);
      }
      await expect(page1.getByTestId("live-podium-place").first()).toContainText(p1.name);
    } finally {
      await Promise.all([hostCtx.close(), ctx1.close(), ctx2.close()]);
    }
  });
});
