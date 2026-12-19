import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import {
  computePerformanceStats,
  computeQuestionAnalytics,
  formatDurationCompact,
  rankValidAttempts,
  type RankableAttemptInput,
} from "../src/features/exam-studio/analytics/contracts";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX2EF-2026!";

test.describe("EX-2E/F — Contratos puros de análise, desempates e proteção contra divisão por zero", () => {
  test("calcula média, mediana, min/max e faixas sem NaN com 0 tentativas ou múltiplas notas", () => {
    const empty = computePerformanceStats([]);
    expect(empty.performance).toEqual({
      validGradedCount: 0,
      meanScore: null,
      medianScore: null,
      minScore: null,
      maxScore: null,
      maxPossibleScore: null,
      meanPercent: null,
      medianPercent: null,
      minPercent: null,
      maxPercent: null,
    });
    expect(empty.bands.map((b) => b.count)).toEqual([0, 0, 0, 0]);
    expect(empty.bands.every((b) => Number.isFinite(b.percentOfGraded) && b.percentOfGraded === 0)).toBe(true);

    // 4 tentativas válidas sobre 1000 unidades (10 pts): 400 (40%), 600 (60%), 800 (80%), 950 (95%)
    const even = computePerformanceStats([
      { totalScore: 950, maxTotalScore: 1000 },
      { totalScore: 400, maxTotalScore: 1000 },
      { totalScore: 600, maxTotalScore: 1000 },
      { totalScore: 800, maxTotalScore: 1000 },
    ]);
    expect(even.performance.validGradedCount).toBe(4);
    expect(even.performance.meanScore).toBe(687.5);
    expect(even.performance.medianScore).toBe(700);
    expect(even.performance.minScore).toBe(400);
    expect(even.performance.maxScore).toBe(950);
    expect(even.performance.meanPercent).toBe(68.8);
    expect(even.performance.medianPercent).toBe(70);
    expect(even.bands.map((b) => b.count)).toEqual([1, 1, 1, 1]);

    // 3 tentativas válidas (ímpar)
    const odd = computePerformanceStats([
      { totalScore: 500, maxTotalScore: 1000 },
      { totalScore: 900, maxTotalScore: 1000 },
      { totalScore: 700, maxTotalScore: 1000 },
    ]);
    expect(odd.performance.medianScore).toBe(700);
    expect(odd.performance.medianPercent).toBe(70);
  });

  test("ordena ranking por maior nota, menor duração, envio mais cedo e exclui tentativas invalidadas/em andamento", () => {
    const base: Omit<RankableAttemptInput, "attemptId" | "userId" | "displayName"> = {
      participantId: randomUUID(),
      email: "a@example.com",
      attemptNumber: 1,
      status: "submitted",
      gradingStatus: "released",
      totalScore: 200,
      maxTotalScore: 300,
      startedAt: "2026-12-07T10:00:00.000Z",
      submittedAt: "2026-12-07T10:10:00.000Z",
      finalizedAt: "2026-12-07T10:10:00.000Z",
      releasedAt: "2026-12-07T10:30:00.000Z",
    };

    const inputs: RankableAttemptInput[] = [
      // Nota maior = 1º
      {
        ...base,
        attemptId: "att-top",
        userId: "u1",
        displayName: "Ana",
        totalScore: 300,
        startedAt: "2026-12-07T10:00:00.000Z",
        submittedAt: "2026-12-07T10:25:00.000Z",
      },
      // Empate em 250 pts: duração 10 min vs 5 min -> 5 min vence
      {
        ...base,
        attemptId: "att-slow",
        userId: "u2",
        displayName: "Bruno",
        totalScore: 250,
        startedAt: "2026-12-07T09:50:00.000Z",
        submittedAt: "2026-12-07T10:00:00.000Z", // 10 min
      },
      {
        ...base,
        attemptId: "att-fast-late",
        userId: "u3",
        displayName: "Carla",
        totalScore: 250,
        startedAt: "2026-12-07T10:05:00.000Z",
        submittedAt: "2026-12-07T10:10:00.000Z", // 5 min, envio 10:10
      },
      // Empate em 250 pts e 5 min: envio mais cedo (10:05 vs 10:10) vence
      {
        ...base,
        attemptId: "att-fast-early",
        userId: "u4",
        displayName: "Diego",
        totalScore: 250,
        startedAt: "2026-12-07T10:00:00.000Z",
        submittedAt: "2026-12-07T10:05:00.000Z", // 5 min, envio 10:05
      },
      // Invalidada com 300 pts -> fora do ranking válido!
      {
        ...base,
        attemptId: "att-invalid",
        userId: "u5",
        displayName: "Eva",
        status: "invalidated",
        gradingStatus: "graded",
        totalScore: 300,
      },
      // Pendente de correção ou em andamento -> fora do ranking válido!
      {
        ...base,
        attemptId: "att-partial",
        userId: "u6",
        displayName: "Fábio",
        gradingStatus: "partial",
        totalScore: 100,
      },
      {
        ...base,
        attemptId: "att-live",
        userId: "u7",
        displayName: "Gabi",
        status: "in_progress",
        gradingStatus: "pending",
        totalScore: null,
        submittedAt: null,
        finalizedAt: null,
      },
    ];

    const { ranking, invalidated } = rankValidAttempts(inputs);
    expect(ranking.map((r) => [r.rank, r.attemptId])).toEqual([
      [1, "att-top"],
      [2, "att-fast-early"],
      [3, "att-fast-late"],
      [4, "att-slow"],
    ]);
    expect(invalidated.map((i) => i.attemptId)).toEqual(["att-invalid"]);
    expect(formatDurationCompact(ranking[1].durationSeconds)).toBe("5m 00s");
  });

  test("calcula desempenho por questão com e sem correções", () => {
    const items = [
      { itemId: "q1", position: 1, prompt: "Questão fácil", kind: "true_false" as const, maxScore: 100 },
      { itemId: "q2", position: 2, prompt: "Questão difícil", kind: "essay" as const, maxScore: 200 },
    ];
    const emptyQ = computeQuestionAnalytics(items, []);
    expect(emptyQ[0].accuracyRate).toBeNull();
    expect(emptyQ[0].gradedCount).toBe(0);

    const populated = computeQuestionAnalytics(items, [
      { itemId: "q1", finalScore: 100, maxScore: 100 },
      { itemId: "q1", finalScore: 100, maxScore: 100 },
      { itemId: "q2", finalScore: 100, maxScore: 200 },
      { itemId: "q2", finalScore: 0, maxScore: 200 },
    ]);
    expect(populated[0].accuracyRate).toBe(100);
    expect(populated[0].fullScoreCount).toBe(2);
    expect(populated[1].accuracyRate).toBe(25);
    expect(populated[1].missRate).toBe(75);
    expect(populated[1].averageScore).toBe(50);
  });
});

async function seedAccount(label: string) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const id = `ex2ef-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [
      id,
      email,
      hash,
    ]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Participante ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function login(request: APIRequestContext, email: string, userId: string) {
  const base = testClientHeaders(`ex2ef:${email}`);
  const res = await request.post("/auth/login", {
    headers: base,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "EX-2E/F Playwright" },
  });
  expect(res.ok(), `login ${res.status()}: ${await res.text()}`).toBe(true);
  const session = (await (await request.get("/auth/session", { headers: base })).json()) as { csrfToken: string };
  return {
    read: { ...base, "x-studyai-session-user": userId },
    write: { ...base, "x-studyai-session-user": userId, "x-csrf-token": session.csrfToken },
  };
}

type Auth = Awaited<ReturnType<typeof login>>;

async function publishExam(ctx: APIRequestContext, auth: Auth) {
  const createAndApprove = async (draft: Record<string, unknown>) => {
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

  const qObjId = await createAndApprove({
    kind: "true_false",
    title: "Q1 Cinemática",
    discipline: "Física",
    topics: ["MRU"],
    tags: ["ex2ef"],
    difficulty: "easy",
    style: "college",
    maxUnits: 100,
    prompt: "No MRU a velocidade escalar é constante.",
    assets: [],
    provenance: { kind: "manual" },
    fields: {},
    correction: { correct: true, explanation: "Velocidade constante implica aceleração nula." },
  });

  const qEssayId = await createAndApprove({
    kind: "essay",
    title: "Q2 Energia",
    discipline: "Física",
    topics: ["Energia"],
    tags: ["ex2ef"],
    difficulty: "medium",
    style: "college",
    maxUnits: 200,
    prompt: "Explique a conservação da energia mecânica.",
    assets: [],
    provenance: { kind: "manual" },
    fields: {},
    correction: {
      reference: "Na ausência de forças não conservativas.",
      rubric: [{ id: "c1", description: "Ausência de atrito/dissipação", maxUnits: 200 }],
      explanation: "Soma de cinética e potencial permanece constante.",
    },
  });

  const e = await ctx.post("/api/exam-studio/exams", {
    headers: auth.write,
    data: { idempotencyKey: `e-${randomUUID()}`, draft: { title: "Prova EX-2E/F", instructions: "Responda com atenção.", items: [] } },
  });
  const exam = (await e.json()) as { id: string; revision: number };
  const saved = await ctx.patch(`/api/exam-studio/exams/${exam.id}`, {
    headers: auth.write,
    data: {
      expectedRevision: exam.revision,
      title: "Prova EX-2E/F",
      instructions: "Responda com atenção.",
      items: [
        { id: "item-obj", questionVersionId: qObjId, maxUnits: 100 },
        { id: "item-essay", questionVersionId: qEssayId, maxUnits: 200 },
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

test.describe("EX-2E/F — PostgreSQL real, isolamento A→B, consistência SQL e Homologação Integrada EX-2", () => {
  test.skip(process.env.EX2E_PG_FIXTURE !== "1", "Requer runner PostgreSQL descartável + Chromium (EX2E_PG_FIXTURE=1).");

  test("API + PG18: aplicação vazia, isolamento 404, desempate determinístico, exclusão de invalidada e privacidade da posição", async ({
    playwright,
    baseURL,
  }) => {
    const [org, alice, bob, carol, stranger] = await Promise.all([
      seedAccount("org-api"),
      seedAccount("alice-api"),
      seedAccount("bob-api"),
      seedAccount("carol-api"),
      seedAccount("stranger-api"),
    ]);
    const [orgCtx, aliceCtx, bobCtx, carolCtx, strangerCtx] = await Promise.all([
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
    ]);

    try {
      const [owner, aAuth, bAuth, cAuth, sAuth] = await Promise.all([
        login(orgCtx, org.email, org.id),
        login(aliceCtx, alice.email, alice.id),
        login(bobCtx, bob.email, bob.id),
        login(carolCtx, carol.email, carol.id),
        login(strangerCtx, stranger.email, stranger.id),
      ]);

      const { examId, versionId } = await publishExam(orgCtx, owner);
      const created = await orgCtx.post("/api/exam-studio/applications", {
        headers: owner.write,
        data: {
          idempotencyKey: randomUUID(),
          examId,
          examVersionId: versionId,
          name: "Aplicação Analítica PG",
          status: "open",
          policy: { maxAttempts: 1, durationMinutes: 60, lateEntryPolicy: "allow_until_close" },
          resultRelease: { scoreVisibility: "manual", answerKeyVisibility: "manual" },
        },
      });
      const app = (await created.json()) as { id: string };
      const analyticsUrl = `/api/exam-studio/applications/${app.id}/analytics`;

      // 1. Aplicação vazia: 0 tentativas, sem NaN/divisão por zero
      const emptyRes = await orgCtx.get(analyticsUrl, { headers: owner.read });
      expect(emptyRes.status()).toBe(200);
      expect(emptyRes.headers()["cache-control"]).toContain("no-store");
      const emptyData = (await emptyRes.json()) as {
        funnel: { startedAttempts: number; authorizedParticipants: number };
        performance: { validGradedCount: number; meanScore: number | null; medianScore: number | null };
        ranking: unknown[];
      };
      expect(emptyData.funnel.startedAttempts).toBe(0);
      expect(emptyData.performance.validGradedCount).toBe(0);
      expect(emptyData.performance.meanScore).toBeNull();
      expect(emptyData.ranking).toEqual([]);

      // 2. Isolamento cross-user e participante não acessa /analytics (404)
      expect((await strangerCtx.get(analyticsUrl, { headers: sAuth.read })).status()).toBe(404);

      const invite = (await (
        await orgCtx.post(`/api/exam-studio/applications/${app.id}/invites`, {
          headers: owner.write,
          data: {
            idempotencyKey: randomUUID(),
            kind: "access_code",
            maxUses: 5,
            expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
          },
        })
      ).json()) as { code: string };

      for (const [ctx, auth] of [
        [aliceCtx, aAuth],
        [bobCtx, bAuth],
        [carolCtx, cAuth],
      ] as const) {
        await ctx.post("/api/exam-studio/applications/invites/respond", {
          headers: auth.write,
          data: { idempotencyKey: randomUUID(), code: invite.code, action: "accept" },
        });
      }
      expect((await aliceCtx.get(analyticsUrl, { headers: aAuth.read })).status()).toBe(404);

      // 3. Submissões: Alice, Bob e Carol
      const submitFor = async (ctx: APIRequestContext, auth: Auth, answerText: string) => {
        const start = (await (
          await ctx.post(`/api/exam-studio/applications/${app.id}/attempts`, {
            headers: auth.write,
            data: { requestId: randomUUID() },
          })
        ).json()) as { attemptId: string; revision: number };
        const save = (await (
          await ctx.post(`/api/exam-studio/applications/${app.id}/attempts/${start.attemptId}`, {
            headers: auth.write,
            data: {
              action: "save",
              requestId: randomUUID(),
              expectedRevision: start.revision,
              answers: {
                "item-obj": { kind: "true_false", value: true },
                "item-essay": { kind: "essay", text: answerText },
              },
            },
          })
        ).json()) as { revision: number };
        await ctx.post(`/api/exam-studio/applications/${app.id}/attempts/${start.attemptId}`, {
          headers: auth.write,
          data: { action: "submit", requestId: randomUUID(), expectedRevision: save.revision },
        });
        return start.attemptId;
      };

      const aliceAttId = await submitFor(aliceCtx, aAuth, "Conservação quando não há forças dissipativas.");
      const bobAttId = await submitFor(bobCtx, bAuth, "Sem atrito a energia mecânica se conserva.");
      const carolAttId = await submitFor(carolCtx, cAuth, "Texto da Carol que será invalidado.");

      // Ajustar timestamps determinísticos diretamente no PG apenas para validar empate exato de nota + desempate por duração:
      // Alice: 5 min de duração | Bob: 15 min de duração (mesma nota final = 280)
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        await pool.query(
          "UPDATE exam_studio_application_attempts SET started_at = NOW() - INTERVAL '10 minutes', submitted_at = NOW() - INTERVAL '5 minutes', finalized_at = NOW() - INTERVAL '5 minutes' WHERE id = $1",
          [aliceAttId],
        );
        await pool.query(
          "UPDATE exam_studio_application_attempts SET started_at = NOW() - INTERVAL '25 minutes', submitted_at = NOW() - INTERVAL '10 minutes', finalized_at = NOW() - INTERVAL '10 minutes' WHERE id = $1",
          [bobAttId],
        );
      } finally {
        await pool.end();
      }

      // 4. Antes da liberação: resultado do participante NÃO vaza rankPosition nem nota
      const preAlice = (await (
        await aliceCtx.get(`/api/exam-studio/applications/${app.id}/attempts/${aliceAttId}/result`, { headers: aAuth.read })
      ).json()) as { released: boolean; rankPosition: number | null; rankTotal: number | null; totalScore: number | null };
      expect(preAlice.released).toBe(false);
      expect(preAlice.rankPosition).toBeNull();
      expect(preAlice.rankTotal).toBeNull();
      expect(preAlice.totalScore).toBeNull();

      // 5. Organizador inicializa correção (GET /grading), dá notas e invalida Carol (EX-2C)
      expect((await orgCtx.get(`/api/exam-studio/applications/${app.id}/grading`, { headers: owner.read })).status()).toBe(200);
      await orgCtx.post(`/api/exam-studio/applications/${app.id}/attempts/${aliceAttId}/grade`, {
        headers: owner.write,
        data: { itemId: "item-essay", finalScore: 180, feedback: "Excelente." },
      });
      await orgCtx.post(`/api/exam-studio/applications/${app.id}/attempts/${bobAttId}/grade`, {
        headers: owner.write,
        data: { itemId: "item-essay", finalScore: 180, feedback: "Muito bom." },
      });
      await orgCtx.post(`/api/exam-studio/applications/${app.id}/attempts/${carolAttId}/grade`, {
        headers: owner.write,
        data: { itemId: "item-essay", finalScore: 200, feedback: "Nota cheia antes da invalidação." },
      });
      const reviewRes = await orgCtx.post(`/api/exam-studio/applications/${app.id}/attempts/${carolAttId}/review`, {
        headers: owner.write,
        data: {
          status: "invalidated",
          rationale: "Consulta não autorizada confirmada em revisão.",
        },
      });
      expect(reviewRes.status()).toBe(200);

      // Liberar todas as válidas corrigidas
      const rel = await orgCtx.post(`/api/exam-studio/applications/${app.id}/grading/release`, {
        headers: owner.write,
        data: {},
      });
      expect(rel.status()).toBe(200);

      // 6. Verificar consistência de Analytics vs SQL do PG18
      const analyticsRes = await orgCtx.get(analyticsUrl, { headers: owner.read });
      expect(analyticsRes.status()).toBe(200);
      const analytics = (await analyticsRes.json()) as {
        funnel: {
          authorizedParticipants: number;
          startedAttempts: number;
          submittedAttempts: number;
          gradedAttempts: number;
          releasedAttempts: number;
          invalidatedAttempts: number;
        };
        performance: { validGradedCount: number; meanScore: number; medianScore: number; minScore: number; maxScore: number };
        questions: Array<{ itemId: string; accuracyRate: number | null; gradedCount: number }>;
        ranking: Array<{ rank: number; attemptId: string; totalScore: number }>;
        invalidatedAttempts: Array<{ attemptId: string; reason: string }>;
      };

      expect(analytics.funnel.authorizedParticipants).toBe(3);
      expect(analytics.funnel.startedAttempts).toBe(3);
      expect(analytics.funnel.invalidatedAttempts).toBe(1);
      expect(analytics.funnel.gradedAttempts).toBe(2);
      expect(analytics.funnel.releasedAttempts).toBe(2);

      // Carol (300 pts, invalidated) NÃO pode estar no ranking nem nas médias (ambas Alice e Bob têm 280 pts)
      expect(analytics.performance.validGradedCount).toBe(2);
      expect(analytics.performance.meanScore).toBe(280);
      expect(analytics.performance.medianScore).toBe(280);
      expect(analytics.ranking.map((r) => [r.rank, r.attemptId, r.totalScore])).toEqual([
        [1, aliceAttId, 280], // 5 min vence 15 min no empate em 280
        [2, bobAttId, 280],
      ]);
      expect(analytics.invalidatedAttempts).toHaveLength(1);
      expect(analytics.invalidatedAttempts[0].attemptId).toBe(carolAttId);
      expect(analytics.invalidatedAttempts[0].reason).toContain("Consulta não autorizada");

      // Por questão: apenas 2 tentativas válidas (Alice e Bob), objetiva 100%, discursiva 180/200 = 90%
      const qObjStats = analytics.questions.find((q) => q.itemId === "item-obj");
      const qEssayStats = analytics.questions.find((q) => q.itemId === "item-essay");
      expect(qObjStats?.gradedCount).toBe(2);
      expect(qObjStats?.accuracyRate).toBe(100);
      expect(qEssayStats?.gradedCount).toBe(2);
      expect(qEssayStats?.accuracyRate).toBe(90);

      // Consistência direta no PG18
      const verifyPool = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        const dbAgg = await verifyPool.query<{ valid_cnt: string; inv_cnt: string }>(
          `SELECT COUNT(*) FILTER (WHERE status <> 'invalidated' AND grading_status = 'released')::text AS valid_cnt,
                  COUNT(*) FILTER (WHERE status = 'invalidated')::text AS inv_cnt
           FROM exam_studio_application_attempts WHERE application_id = $1`,
          [app.id],
        );
        expect(Number(dbAgg.rows[0].valid_cnt)).toBe(analytics.ranking.length);
        expect(Number(dbAgg.rows[0].inv_cnt)).toBe(analytics.invalidatedAttempts.length);
      } finally {
        await verifyPool.end();
      }

      // 7. Posição agregada para participantes após liberação SEM vazar nomes ou e-mails alheios
      const postAliceText = await (
        await aliceCtx.get(`/api/exam-studio/applications/${app.id}/attempts/${aliceAttId}/result`, { headers: aAuth.read })
      ).text();
      const postAlice = JSON.parse(postAliceText) as {
        released: boolean;
        rankPosition: number | null;
        rankTotal: number | null;
      };
      expect(postAlice.released).toBe(true);
      expect(postAlice.rankPosition).toBe(1);
      expect(postAlice.rankTotal).toBe(2);
      expect(postAliceText).not.toContain(bob.email);
      expect(postAliceText).not.toContain("bob-api");
      expect(postAliceText).not.toContain(carol.email);

      const postBob = (await (
        await bobCtx.get(`/api/exam-studio/applications/${app.id}/attempts/${bobAttId}/result`, { headers: bAuth.read })
      ).json()) as { rankPosition: number | null; rankTotal: number | null };
      expect(postBob.rankPosition).toBe(2);
      expect(postBob.rankTotal).toBe(2);

      const postCarol = (await (
        await carolCtx.get(`/api/exam-studio/applications/${app.id}/attempts/${carolAttId}/result`, { headers: cAuth.read })
      ).json()) as { invalidated: boolean; released: boolean; rankPosition: number | null; rankTotal: number | null };
      expect(postCarol.invalidated).toBe(true);
      expect(postCarol.released).toBe(false);
      expect(postCarol.rankPosition).toBeNull();
      expect(postCarol.rankTotal).toBeNull();
    } finally {
      await Promise.all([
        orgCtx.dispose(),
        aliceCtx.dispose(),
        bobCtx.dispose(),
        carolCtx.dispose(),
        strangerCtx.dispose(),
      ]);
    }
  });

  test("Homologação Integrada EX-2A→EX-2F (Chromium desktop + 390x844): criação, realização, invalidação, correção, ranking e posição do participante", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const [org, alice, carol] = await Promise.all([
      seedAccount("org-e2e"),
      seedAccount("alice-e2e"),
      seedAccount("carol-e2e"),
    ]);

    const [ownerDesktopCtx, ownerMobileCtx, aliceMobileCtx, carolCtx] = await Promise.all([
      browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } }),
      browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
      browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
      browser.newContext({ baseURL }),
    ]);

    const ownerPage = await ownerDesktopCtx.newPage();
    const ownerMobilePage = await ownerMobileCtx.newPage();
    const alicePage = await aliceMobileCtx.newPage();
    const carolPage = await carolCtx.newPage();

    try {
      const owner = await login(ownerPage.request, org.email, org.id);
      await login(ownerMobilePage.request, org.email, org.id);
      const aAuth = await login(alicePage.request, alice.email, alice.id);
      const cAuth = await login(carolPage.request, carol.email, carol.id);
      await alicePage.context().setExtraHTTPHeaders(testClientHeaders(`ex2ef:${alice.email}`));
      await carolPage.context().setExtraHTTPHeaders(testClientHeaders(`ex2ef:${carol.email}`));

      // EX-2A: Organizador publica prova e abre aplicação
      const { examId, versionId } = await publishExam(ownerPage.request, owner);
      const created = await ownerPage.request.post("/api/exam-studio/applications", {
        headers: owner.write,
        data: {
          idempotencyKey: randomUUID(),
          examId,
          examVersionId: versionId,
          name: "Homologação EX-2 Completa",
          status: "open",
          policy: { maxAttempts: 1, durationMinutes: 30, lateEntryPolicy: "allow_until_close" },
          resultRelease: { scoreVisibility: "manual", answerKeyVisibility: "manual" },
        },
      });
      const app = (await created.json()) as { id: string };
      const invite = (await (
        await ownerPage.request.post(`/api/exam-studio/applications/${app.id}/invites`, {
          headers: owner.write,
          data: {
            idempotencyKey: randomUUID(),
            kind: "access_code",
            maxUses: 2,
            expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
          },
        })
      ).json()) as { code: string };

      await alicePage.request.post("/api/exam-studio/applications/invites/respond", {
        headers: aAuth.write,
        data: { idempotencyKey: randomUUID(), code: invite.code, action: "accept" },
      });
      await carolPage.request.post("/api/exam-studio/applications/invites/respond", {
        headers: cAuth.write,
        data: { idempotencyKey: randomUUID(), code: invite.code, action: "accept" },
      });

      // EX-2B (mobile 390x844): Alice realiza e envia a prova
      await alicePage.goto(`/provas/studio/aplicacoes/${app.id}`);
      await expect(alicePage.locator("main#conteudo")).toBeVisible({ timeout: 15_000 });
      await alicePage.getByRole("button", { name: "Iniciar prova" }).click();
      await alicePage.getByRole("button", { name: "Confirmar início" }).click();
      await alicePage.getByLabel("Verdadeiro", { exact: true }).check();
      await alicePage.getByRole("button", { name: "Próxima" }).click();
      await alicePage.getByRole("textbox").first().fill("Energia se conserva sem forças dissipativas.");
      await alicePage.getByRole("button", { name: "Revisar e enviar" }).click();
      await alicePage.getByRole("button", { name: "Confirmar envio" }).click();
      await expect(alicePage.getByText("Aguardando liberação", { exact: true })).toBeVisible({ timeout: 10_000 });

      // EX-2B + EX-2C: Carol registra sinal de integridade e conclui tentativa para revisão na UI do organizador
      const carolAttempt = (await (
        await carolPage.request.post(`/api/exam-studio/applications/${app.id}/attempts`, {
          headers: cAuth.write,
          data: { requestId: randomUUID() },
        })
      ).json()) as { attemptId: string; revision: number };
      const carolSave = (await (
        await carolPage.request.post(`/api/exam-studio/applications/${app.id}/attempts/${carolAttempt.attemptId}`, {
          headers: cAuth.write,
          data: {
            action: "save",
            requestId: randomUUID(),
            expectedRevision: carolAttempt.revision,
            answers: {
              "item-obj": { kind: "true_false", value: false },
              "item-essay": { kind: "essay", text: "Resposta com irregularidade." },
            },
          },
        })
      ).json()) as { revision: number };
      const integrityRes = await carolPage.request.post(
        `/api/exam-studio/applications/${app.id}/attempts/${carolAttempt.attemptId}/integrity`,
        {
          headers: cAuth.write,
          data: { eventType: "focus_lost", clientTimestamp: new Date().toISOString() },
        },
      );
      expect(integrityRes.status()).toBe(200);
      await carolPage.request.post(`/api/exam-studio/applications/${app.id}/attempts/${carolAttempt.attemptId}`, {
        headers: cAuth.write,
        data: { action: "submit", requestId: randomUUID(), expectedRevision: carolSave.revision },
      });

      // EX-2C/D/E: Organizador invalida Carol, corrige Alice e libera resultados
      await ownerPage.goto(`/provas/studio/aplicacoes/${app.id}`);
      await expect(ownerPage.getByRole("heading", { name: "Resultados e Ranking" })).toBeVisible({ timeout: 15_000 });

      // Invalidar tentativa de Carol via UI EX-2C
      const integritySection = ownerPage.locator("section[aria-labelledby='integrity-title']");
      await expect(integritySection.locator("select option", { hasText: carol.id })).toBeAttached({ timeout: 10_000 });
      const carolOption = await integritySection
        .locator("select option", { hasText: carol.id })
        .getAttribute("value");
      expect(carolOption).toBeTruthy();
      await integritySection.getByRole("combobox", { name: "Tentativa", exact: true }).selectOption(carolOption!);
      await integritySection.getByRole("combobox", { name: "Parecer", exact: true }).selectOption("invalidated");
      await integritySection.getByLabel("Justificativa", { exact: true }).fill("Sinal de perda de foco confirmado na auditoria.");
      await integritySection.getByRole("button", { name: "Registrar parecer" }).click();
      await expect(integritySection.getByText("Parecer registrado.")).toBeVisible({ timeout: 10_000 });

      // Corrigir tentativa válida de Alice e liberar
      const gradingSection = ownerPage.locator("section[aria-labelledby='ex2d-grading-heading']");
      const aliceAttemptSelect = gradingSection.getByLabel("Tentativa para correção");
      await expect(aliceAttemptSelect.locator("option", { hasText: "Participante alice-e2e" })).toBeAttached({
        timeout: 10_000,
      });
      const aliceOptVal = await aliceAttemptSelect
        .locator("option", { hasText: "Participante alice-e2e" })
        .getAttribute("value");
      expect(aliceOptVal).toBeTruthy();
      await aliceAttemptSelect.selectOption(aliceOptVal!);
      await gradingSection.locator("#ex2d-score-item-essay").fill("190");
      await gradingSection.locator("#ex2d-feedback-item-essay").fill("Boa argumentação física.");
      await gradingSection.getByRole("button", { name: "Salvar nota" }).nth(1).click();
      await expect(gradingSection.getByText("Nota e feedback salvos.")).toBeVisible({ timeout: 10_000 });
      await gradingSection.getByRole("button", { name: "Liberar resultado desta tentativa" }).click();
      await expect(gradingSection.getByText(/liberado\(s\)/)).toBeVisible({ timeout: 10_000 });

      // EX-2E/F Dashboard desktop: verificar métricas, ranking e invalidada separada
      const analyticsSection = ownerPage.locator("section[aria-labelledby='ex2ef-analytics-heading']");
      await expect(analyticsSection.getByText("Ranking válido da aplicação (1)")).toBeVisible({ timeout: 10_000 });
      await expect(analyticsSection.getByText("Tentativas invalidadas fora do ranking (1)")).toBeVisible();
      await expect(analyticsSection.getByText("Participante alice-e2e", { exact: true })).toBeVisible();
      await analyticsSection.getByRole("button", { name: "Mais erradas" }).click();
      await expect(analyticsSection.locator("table").first()).toBeVisible();

      // Organizador em mobile 390x844 sem overflow horizontal
      await ownerMobilePage.goto(`/provas/studio/aplicacoes/${app.id}`);
      await expect(ownerMobilePage.getByRole("heading", { name: "Resultados e Ranking" })).toBeVisible({ timeout: 15_000 });
      await expect(ownerMobilePage.getByText("Ranking válido da aplicação (1)")).toBeVisible({ timeout: 10_000 });
      await expect(ownerMobilePage.getByText("1º · Participante alice-e2e")).toBeVisible();
      expect(
        await ownerMobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(0);

      // Participante Alice recarrega em 390x844: vê sua nota + posição 1º de 1 sem dados da Carol
      await alicePage.reload();
      const resultRegion = alicePage.getByRole("region", { name: "Resultado liberado" });
      await expect(resultRegion).toBeVisible({ timeout: 15_000 });
      await expect(resultRegion.getByText("Posição: 1º de 1")).toBeVisible();
      await expect(resultRegion.getByText("2,90 pts / 3 pts")).toBeVisible();
      expect(await resultRegion.innerText()).not.toContain(carol.id);
      expect(
        await alicePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(0);
    } finally {
      await Promise.all([
        ownerDesktopCtx.close(),
        ownerMobileCtx.close(),
        aliceMobileCtx.close(),
        carolCtx.close(),
      ]);
    }
  });
});
