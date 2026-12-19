import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import {
  computeRemainingSeconds,
  isLiveAnswerWithinDeadline,
  normalizeRoomCode,
  resolveLiveRoomTransition,
  validateDeterministicExamCompatibility,
  validateLiveRoomConfig,
} from "../src/features/exam-studio/live/contracts";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX3A-2026!";
const SECRET_EXPLANATION = "EX3A_EXPLICACAO_PRIVADA_SECRETA";

test.describe("EX-3A — Contratos puros de salas ao vivo, transições, compatibilidade e cronômetro", () => {
  test("valida transições permitidas e rejeita transições inválidas", () => {
    expect(resolveLiveRoomTransition({ status: "lobby", currentQuestionIndex: -1, questionCount: 2 }, "advance")).toEqual({
      ok: true,
      nextStatus: "question_open",
      nextQuestionIndex: 0,
      startsQuestionTimer: true,
    });
    expect(resolveLiveRoomTransition({ status: "lobby", currentQuestionIndex: -1, questionCount: 2 }, "reveal").ok).toBe(
      false,
    );
    expect(
      resolveLiveRoomTransition({ status: "question_open", currentQuestionIndex: 0, questionCount: 2 }, "advance"),
    ).toEqual({
      ok: true,
      nextStatus: "question_reveal",
      nextQuestionIndex: 0,
      startsQuestionTimer: false,
    });
    expect(
      resolveLiveRoomTransition({ status: "question_reveal", currentQuestionIndex: 0, questionCount: 2 }, "advance"),
    ).toEqual({
      ok: true,
      nextStatus: "question_open",
      nextQuestionIndex: 1,
      startsQuestionTimer: true,
    });
    expect(
      resolveLiveRoomTransition({ status: "question_reveal", currentQuestionIndex: 1, questionCount: 2 }, "advance"),
    ).toEqual({
      ok: true,
      nextStatus: "finished",
      nextQuestionIndex: 1,
      startsQuestionTimer: false,
    });
    expect(resolveLiveRoomTransition({ status: "finished", currentQuestionIndex: 1, questionCount: 2 }, "advance").ok).toBe(
      false,
    );
  });

  test("bloqueia provas incompatíveis com correção objetiva determinística e valida prazo autoritativo", () => {
    const emptyCompat = validateDeterministicExamCompatibility([]);
    expect(emptyCompat.ok).toBe(false);

    const essayCompat = validateDeterministicExamCompatibility([
      { itemId: "q1", kind: "true_false" },
      { itemId: "q2", kind: "essay" },
    ]);
    expect(essayCompat.ok).toBe(false);
    if (!essayCompat.ok) {
      expect(essayCompat.unsupportedKinds).toEqual(["essay"]);
    }

    const okCompat = validateDeterministicExamCompatibility([
      { itemId: "q1", kind: "true_false" },
      { itemId: "q2", kind: "single_choice" },
    ]);
    expect(okCompat.ok).toBe(true);

    const validUuid = "11111111-1111-4111-8111-111111111111";
    expect(validateLiveRoomConfig({ title: "Sala Teste", examVersionId: validUuid, questionDurationSeconds: 9 }).ok).toBe(
      false,
    );
    expect(validateLiveRoomConfig({ title: "Sala Teste", examVersionId: validUuid, questionDurationSeconds: 121 }).ok).toBe(
      false,
    );
    expect(validateLiveRoomConfig({ title: "Sala Teste", examVersionId: validUuid, questionDurationSeconds: 30 }).ok).toBe(
      true,
    );

    expect(normalizeRoomCode(" k7m-9p2 ")).toBe("K7M9P2");
    expect(normalizeRoomCode("0O1IAB")).toBeNull();

    const serverNowMs = Date.parse("2026-12-07T18:00:10.000Z");
    expect(isLiveAnswerWithinDeadline(serverNowMs, Date.parse("2026-12-07T18:00:25.000Z"))).toBe(true);
    expect(isLiveAnswerWithinDeadline(serverNowMs, Date.parse("2026-12-07T18:00:09.999Z"))).toBe(false);
    expect(computeRemainingSeconds("2026-12-07T18:00:10.000Z", "2026-12-07T18:00:25.000Z", serverNowMs, 0)).toBe(15);
    expect(computeRemainingSeconds("2026-12-07T18:00:30.000Z", "2026-12-07T18:00:25.000Z", serverNowMs + 20_000, 0)).toBe(0);
  });

  test("migration 0012 e rollback estão sincronizados com schema.sql", () => {
    const schema = readFileSync(path.join(process.cwd(), "src/server/database/schema.sql"), "utf8").replace(/\r\n/g, "\n");
    const m0012 = readFileSync(path.join(process.cwd(), "migrations/0012_ex3a_live_rooms.sql"), "utf8").replace(
      /\r\n/g,
      "\n",
    );
    expect(schema.trimEnd().includes(m0012.trimEnd())).toBe(true);
    expect(m0012).toContain("UNIQUE (room_id, question_index, participant_id)");
  });
});

async function seedAccount(label: string) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const id = `ex3a-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [
      id,
      email,
      hash,
    ]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Usuário ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function login(request: APIRequestContext, email: string, userId: string) {
  const base = testClientHeaders(`ex3a:${email}`);
  const res = await request.post("/auth/login", {
    headers: base,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "EX-3A Playwright" },
  });
  expect(res.ok(), `login ${res.status()}: ${await res.text()}`).toBe(true);
  const session = (await (await request.get("/auth/session", { headers: base })).json()) as { csrfToken: string };
  return {
    read: { ...base, "x-studyai-session-user": userId },
    write: { ...base, "x-studyai-session-user": userId, "x-csrf-token": session.csrfToken },
  };
}

type Auth = Awaited<ReturnType<typeof login>>;

async function createAndPublishExam(ctx: APIRequestContext, auth: Auth, includeEssay = false) {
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

  const q1 = await createQuestion({
    kind: "true_false",
    title: "EX3A Q1",
    discipline: "Física",
    topics: ["Dinâmica"],
    tags: ["ex3a"],
    difficulty: "easy",
    style: "college",
    maxUnits: 100,
    prompt: "A resultante nula implica aceleração nula.",
    assets: [],
    provenance: { kind: "manual" },
    fields: {},
    correction: { correct: true, explanation: SECRET_EXPLANATION },
  });

  const q2 = await createQuestion(
    includeEssay
      ? {
          kind: "essay",
          title: "EX3A Discursiva",
          discipline: "Física",
          topics: ["Dinâmica"],
          tags: ["ex3a"],
          difficulty: "medium",
          style: "college",
          maxUnits: 200,
          prompt: "Disserte sobre a segunda lei de Newton.",
          assets: [],
          provenance: { kind: "manual" },
          fields: {},
          correction: {
            reference: "F = m * a",
            rubric: [{ id: "r1", description: "Equação correta", maxUnits: 200 }],
            explanation: SECRET_EXPLANATION,
          },
        }
      : {
          kind: "single_choice",
          title: "EX3A Q2",
          discipline: "Matemática",
          topics: ["Álgebra"],
          tags: ["ex3a"],
          difficulty: "easy",
          style: "college",
          maxUnits: 100,
          prompt: "Quanto vale 7 × 8?",
          assets: [],
          provenance: { kind: "manual" },
          fields: {
            options: [
              { id: "a", text: "54" },
              { id: "b", text: "56" },
            ],
          },
          correction: { correctId: "b", explanation: SECRET_EXPLANATION },
        },
  );

  const e = await ctx.post("/api/exam-studio/exams", {
    headers: auth.write,
    data: {
      idempotencyKey: `e-${randomUUID()}`,
      draft: { title: includeEssay ? "Prova Mista" : "Prova Ao Vivo EX-3A", instructions: "Responda rápido.", items: [] },
    },
  });
  const exam = (await e.json()) as { id: string; revision: number };
  const saved = await ctx.patch(`/api/exam-studio/exams/${exam.id}`, {
    headers: auth.write,
    data: {
      expectedRevision: exam.revision,
      title: includeEssay ? "Prova Mista" : "Prova Ao Vivo EX-3A",
      instructions: "Responda rápido.",
      items: [
        { id: "item-1", questionVersionId: q1, maxUnits: 100 },
        { id: "item-2", questionVersionId: q2, maxUnits: includeEssay ? 200 : 100 },
      ],
    },
  });
  const rev = (await saved.json()) as { revision: number };
  const pub = await ctx.post(`/api/exam-studio/exams/${exam.id}/publish`, {
    headers: auth.write,
    data: { expectedRevision: rev.revision, idempotencyKey: `pub-${randomUUID()}`, approved: true },
  });
  expect(pub.status()).toBe(201);
  return { examId: exam.id, versionId: ((await pub.json()) as { id: string }).id };
}

test.describe("EX-3A — PostgreSQL real, isolamento host A/B, prazo autoritativo e E2E multi-usuário", () => {
  test.skip(process.env.EX3A_PG_FIXTURE !== "1", "Requer runner PostgreSQL descartável + Chromium (EX3A_PG_FIXTURE=1).");

  test("API + PG18: bloqueio de prova mista, isolamento 404, zero vazamento em question_open, duplicidade e rejeição pós-prazo", async ({
    playwright,
    baseURL,
  }) => {
    const [hostA, hostB, player, latePlayer] = await Promise.all([
      seedAccount("hosta"),
      seedAccount("hostb"),
      seedAccount("player"),
      seedAccount("late"),
    ]);
    const [ctxA, ctxB, ctxPlayer, ctxLate] = await Promise.all([
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
    ]);

    try {
      const [authA, authB, authP, authLate] = await Promise.all([
        login(ctxA, hostA.email, hostA.id),
        login(ctxB, hostB.email, hostB.id),
        login(ctxPlayer, player.email, player.id),
        login(ctxLate, latePlayer.email, latePlayer.id),
      ]);

      // 1. Prova com discursiva deve ser bloqueada ao criar sala ao vivo
      const mixed = await createAndPublishExam(ctxA, authA, true);
      const rejectMixed = await ctxA.post("/api/exam-studio/live-rooms", {
        headers: authA.write,
        data: {
          examVersionId: mixed.versionId,
          title: "Sala Inválida Mista",
          questionDurationSeconds: 30,
          requestId: randomUUID(),
        },
      });
      expect(rejectMixed.status()).toBe(400);
      expect(((await rejectMixed.json()) as { error: string }).error).toBe("UNSUPPORTED_QUESTION_FORMAT");

      // 2. Prova 100% objetiva cria sala no lobby com código curto + idempotência
      const obj = await createAndPublishExam(ctxA, authA, false);
      const createKey = randomUUID();
      const createRes = await ctxA.post("/api/exam-studio/live-rooms", {
        headers: authA.write,
        data: {
          examVersionId: obj.versionId,
          title: "Sala Física EX-3A",
          questionDurationSeconds: 20,
          requestId: createKey,
        },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as { id: string; code: string; status: string };
      expect(created.status).toBe("lobby");
      expect(created.code).toMatch(/^[2-9A-HJ-NP-Z]{6,8}$/);

      // Replay idempotente retorna mesma sala; payload divergente retorna 409
      const replay = await ctxA.post("/api/exam-studio/live-rooms", {
        headers: authA.write,
        data: {
          examVersionId: obj.versionId,
          title: "Sala Física EX-3A",
          questionDurationSeconds: 20,
          requestId: createKey,
        },
      });
      expect(replay.status()).toBe(201);
      expect(((await replay.json()) as { code: string }).code).toBe(created.code);
      const conflictCreate = await ctxA.post("/api/exam-studio/live-rooms", {
        headers: authA.write,
        data: {
          examVersionId: obj.versionId,
          title: "Outro título",
          questionDurationSeconds: 20,
          requestId: createKey,
        },
      });
      expect(conflictCreate.status()).toBe(409);

      // 3. Isolamento A vs B: host B não pode ler nem avançar a sala de host A (404)
      expect((await ctxB.get(`/api/exam-studio/live-rooms/${created.code}`, { headers: authB.read })).status()).toBe(404);
      expect(
        (
          await ctxB.post(`/api/exam-studio/live-rooms/${created.code}/advance`, {
            headers: authB.write,
            data: { action: "advance" },
          })
        ).status(),
      ).toBe(404);

      // 4. Participante entra no lobby; host inicia Pergunta 1
      const joinRes = await ctxPlayer.post(`/api/exam-studio/live-rooms/${created.code}/join`, {
        headers: authP.write,
        data: { requestId: randomUUID() },
      });
      expect(joinRes.status()).toBe(200);

      // Participante não pode avançar a sala (404)
      expect(
        (
          await ctxPlayer.post(`/api/exam-studio/live-rooms/${created.code}/advance`, {
            headers: authP.write,
            data: { action: "advance" },
          })
        ).status(),
      ).toBe(404);

      const startQ1 = await ctxA.post(`/api/exam-studio/live-rooms/${created.code}/advance`, {
        headers: authA.write,
        data: { action: "advance" },
      });
      expect(startQ1.status()).toBe(200);
      expect(((await startQ1.json()) as { status: string; currentQuestionIndex: number }).currentQuestionIndex).toBe(0);

      // Entrada tardia após sair do lobby deve ser recusada
      const lateJoin = await ctxLate.post(`/api/exam-studio/live-rooms/${created.code}/join`, {
        headers: authLate.write,
        data: { requestId: randomUUID() },
      });
      expect(lateJoin.status()).toBe(409);

      // 5. Durante question_open: ZERO vazamento de gabarito ou explicação no GET
      const openStateRes = await ctxPlayer.get(`/api/exam-studio/live-rooms/${created.code}`, { headers: authP.read });
      expect(openStateRes.status()).toBe(200);
      expect(openStateRes.headers()["cache-control"]).toContain("no-store");
      const openStateText = await openStateRes.text();
      expect(openStateText).not.toContain(SECRET_EXPLANATION);
      const openState = JSON.parse(openStateText) as {
        reveal: unknown;
        myAnswer: unknown;
        room: { status: string; questionEndsAt: string | null };
      };
      expect(openState.room.status).toBe("question_open");
      expect(openState.room.questionEndsAt).toBeTruthy();
      expect(openState.reveal).toBeNull();
      expect(openState.myAnswer).toBeNull();

      // 6. Participante responde Q1; não revela isCorrect ainda; bloqueia duplicidade na mesma rodada
      const ansKey = randomUUID();
      const ans1 = await ctxPlayer.post(`/api/exam-studio/live-rooms/${created.code}/answer`, {
        headers: authP.write,
        data: { questionIndex: 0, answer: { kind: "true_false", value: true }, requestId: ansKey },
      });
      expect(ans1.status()).toBe(200);
      const ans1Json = (await ans1.json()) as Record<string, unknown>;
      expect(ans1Json).not.toHaveProperty("isCorrect");
      expect(ans1Json).not.toHaveProperty("scoreUnits");

      // Segunda tentativa na mesma rodada com outro requestId deve ser bloqueada (409 ALREADY_ANSWERED)
      const dupAns = await ctxPlayer.post(`/api/exam-studio/live-rooms/${created.code}/answer`, {
        headers: authP.write,
        data: { questionIndex: 0, answer: { kind: "true_false", value: false }, requestId: randomUUID() },
      });
      expect(dupAns.status()).toBe(409);
      expect(((await dupAns.json()) as { error: string }).error).toBe("ALREADY_ANSWERED");

      // 7. Revelação libera gabarito e resultado individual; avança para Q2 e valida expiração no servidor
      const revealQ1 = await ctxA.post(`/api/exam-studio/live-rooms/${created.code}/advance`, {
        headers: authA.write,
        data: { action: "advance" },
      });
      expect(revealQ1.status()).toBe(200);

      const revealState = (await (
        await ctxPlayer.get(`/api/exam-studio/live-rooms/${created.code}`, { headers: authP.read })
      ).json()) as {
        myAnswer: { isCorrect?: boolean; scoreUnits?: number } | null;
        reveal: { expectedAnswer: string; explanation: string; correctCount: number; totalResponses: number } | null;
      };
      expect(revealState.reveal?.expectedAnswer).toBe("Verdadeiro");
      expect(revealState.reveal?.explanation).toBe(SECRET_EXPLANATION);
      expect(revealState.reveal?.correctCount).toBe(1);
      expect(revealState.myAnswer?.isCorrect).toBe(true);

      // Abre Q2 e força question_ends_at no passado no PG para testar recusa autoritativa do servidor
      const openQ2 = await ctxA.post(`/api/exam-studio/live-rooms/${created.code}/advance`, {
        headers: authA.write,
        data: { action: "advance" },
      });
      expect(openQ2.status()).toBe(200);

      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        await pool.query(
          "UPDATE exam_studio_live_rooms SET question_started_at = clock_timestamp() - INTERVAL '40 seconds', question_ends_at = clock_timestamp() - INTERVAL '5 seconds' WHERE id = $1",
          [created.id],
        );
      } finally {
        await pool.end();
      }

      const lateAns = await ctxPlayer.post(`/api/exam-studio/live-rooms/${created.code}/answer`, {
        headers: authP.write,
        data: { questionIndex: 1, answer: { kind: "single_choice", optionId: "b" }, requestId: randomUUID() },
      });
      expect(lateAns.status()).toBe(409);
      expect(((await lateAns.json()) as { error: string }).error).toBe("QUESTION_EXPIRED");
    } finally {
      await Promise.all([ctxA.dispose(), ctxB.dispose(), ctxPlayer.dispose(), ctxLate.dispose()]);
    }
  });

  test("E2E multi-usuário Chromium (Host desktop + Participante 390x844): criação, lobby, cronômetro, envio, revelação e encerramento", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const [host, player] = await Promise.all([seedAccount("host-e2e"), seedAccount("player-e2e")]);
    const [hostCtx, playerCtx] = await Promise.all([
      browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } }),
      browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
    ]);

    const hostPage = await hostCtx.newPage();
    const playerPage = await playerCtx.newPage();

    try {
      const hostAuth = await login(hostPage.request, host.email, host.id);
      await login(playerPage.request, player.email, player.id);
      await playerPage.context().setExtraHTTPHeaders(testClientHeaders(`ex3a:${player.email}`));
      await createAndPublishExam(hostPage.request, hostAuth, false);

      // Host navega para /provas/studio/ao-vivo e cria sala
      await hostPage.goto("/provas/studio/ao-vivo");
      await expect(hostPage.getByRole("heading", { name: "Criar sala ao vivo (Host)" })).toBeVisible({ timeout: 15_000 });
      await hostPage.getByLabel("Nome da sala").fill("Sessão Ao Vivo Homologada");
      await hostPage.getByLabel("Tempo por pergunta (10 a 120 segundos)").fill("30");
      await hostPage.getByRole("button", { name: "Criar sala ao vivo" }).click();

      await expect(hostPage.getByRole("heading", { name: "Sessão Ao Vivo Homologada" })).toBeVisible({ timeout: 10_000 });
      const codeMatch = (await hostPage.locator("main#conteudo").innerText()).match(/Código da sala:\s*([2-9A-HJ-NP-Z]{6,8})/);
      expect(codeMatch?.[1]).toBeTruthy();
      const roomCode = codeMatch![1];

      // Participante em mobile 390x844 entra com o código no lobby
      await playerPage.goto("/provas/studio/ao-vivo");
      await expect(playerPage.getByRole("heading", { name: "Entrar como participante" })).toBeVisible({ timeout: 15_000 });
      await playerPage.getByLabel("Código da sala").fill(roomCode);
      await playerPage.getByRole("button", { name: "Entrar no lobby" }).click();

      await expect(playerPage.getByText("Aguardando o host iniciar a primeira pergunta…")).toBeVisible({
        timeout: 10_000,
      });
      await expect(hostPage.getByText("Participantes no lobby (1)")).toBeVisible({ timeout: 10_000 });
      expect(
        await playerPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(0);

      // Host inicia Pergunta 1; Participante visualiza cronômetro e envia resposta
      await hostPage.getByRole("button", { name: "Iniciar Pergunta 1" }).click();
      await expect(playerPage.getByText("Pergunta 1 de 2", { exact: false })).toBeVisible({ timeout: 10_000 });
      await expect(playerPage.getByText(/Tempo restante: \d+s/)).toBeVisible();
      expect(await playerPage.locator("main#conteudo").innerText()).not.toContain(SECRET_EXPLANATION);

      await playerPage.getByLabel("Verdadeiro", { exact: true }).check();
      await playerPage.getByRole("button", { name: "Enviar resposta" }).click();
      await expect(playerPage.getByText(/Resposta enviada nesta rodada/)).toBeVisible({ timeout: 10_000 });

      // Host revela Pergunta 1 e avança para Pergunta 2
      await hostPage.getByRole("button", { name: "Revelar resposta" }).click();
      await expect(playerPage.getByText("Você acertou esta rodada!")).toBeVisible({ timeout: 10_000 });
      await expect(playerPage.getByText("Gabarito: Verdadeiro")).toBeVisible();

      await hostPage.getByRole("button", { name: "Próxima pergunta" }).click();
      await expect(playerPage.getByText("Pergunta 2 de 2", { exact: false })).toBeVisible({ timeout: 10_000 });
      await playerPage.getByLabel("56", { exact: true }).check();
      await playerPage.getByRole("button", { name: "Enviar resposta" }).click();
      await expect(playerPage.getByText(/Resposta enviada nesta rodada/)).toBeVisible({ timeout: 10_000 });

      // Host revela Pergunta 2 e encerra a sala; zero overflow em 390x844
      await hostPage.getByRole("button", { name: "Revelar resposta" }).click();
      await expect(hostPage.getByRole("button", { name: "Encerrar sala" })).toBeVisible({ timeout: 10_000 });
      await hostPage.getByRole("button", { name: "Encerrar sala" }).click();

      await expect(hostPage.getByRole("heading", { name: "Sala encerrada" })).toBeVisible({ timeout: 10_000 });
      await expect(playerPage.getByRole("heading", { name: "Sala encerrada" })).toBeVisible({ timeout: 10_000 });
      expect(
        await playerPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(0);
      expect(
        await hostPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(0);
    } finally {
      await Promise.all([hostCtx.close(), playerCtx.close()]);
    }
  });
});
