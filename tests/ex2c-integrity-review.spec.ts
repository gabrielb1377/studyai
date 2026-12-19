import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import {
  isIntegrityEventType,
  isIntegrityReviewStatus,
  validateIntegrityEvent,
  validateIntegrityReview,
} from "../src/features/exam-studio/integrity/contracts";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX2C-2026!";

test.describe("EX-2C — Contratos de integridade e revisão humana", () => {
  test("aceita apenas tipos de sinais e timestamp válidos sem metadados arbitrários", () => {
    const valid = { eventType: "focus_lost", clientTimestamp: "2026-12-07T12:00:00.000Z" };
    expect(isIntegrityEventType("fullscreen_enter")).toBe(true);
    expect(isIntegrityEventType("screenshot")).toBe(false);
    expect(validateIntegrityEvent(valid)).toBe(true);
    expect(validateIntegrityEvent({ ...valid, eventType: "screenshot" })).toBe(false);
    expect(validateIntegrityEvent({ ...valid, clientTimestamp: "inválido" })).toBe(false);
    expect(validateIntegrityEvent({ ...valid, metadata: { content: "privado" } })).toBe(false);
  });

  test("exige parecer conhecido e justificativa não vazia", () => {
    expect(isIntegrityReviewStatus("cleared")).toBe(true);
    expect(isIntegrityReviewStatus("pending")).toBe(false);
    expect(validateIntegrityReview({ status: "flagged", rationale: "Revisão necessária" })).toBe(true);
    expect(validateIntegrityReview({ status: "cleared", rationale: "  " })).toBe(false);
    expect(validateIntegrityReview({ status: "pending", rationale: "texto" })).toBe(false);
    expect(validateIntegrityReview({ status: "invalidated", rationale: "x".repeat(2001) })).toBe(false);
  });

  test("migration 0010 está sincronizada no final de schema.sql", () => {
    const schemaSql = readFileSync(path.join(process.cwd(), "src/server/database/schema.sql"), "utf8")
      .replace(/\r\n/g, "\n")
      .trimEnd();
    const m0010 = readFileSync(path.join(process.cwd(), "migrations/0010_ex2c_integrity_and_review.sql"), "utf8")
      .replace(/\r\n/g, "\n")
      .trimEnd();
    expect(schemaSql.includes(m0010)).toBe(true);
  });
});

function databaseUrl() {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    !/^\/studyai_(ex1a_[a-z0-9_]+|mm2e_ci)$/.test(url.pathname)
  ) {
    throw new Error("EX-2C exige PostgreSQL descartável em loopback.");
  }
  return url.toString();
}

async function seedAccount(label: string) {
  const pool = new Pool({ connectionString: databaseUrl(), ssl: false });
  const id = `ex2c-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [
      id,
      email,
      hash,
    ]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Conta ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function login(request: APIRequestContext, email: string, userId: string) {
  const base = testClientHeaders(`ex2c:${email}`);
  const res = await request.post("/auth/login", {
    headers: base,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "API EX-2C" },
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
  const q = await ctx.post("/api/exam-studio/questions", {
    headers: auth.write,
    data: {
      idempotencyKey: `q-${randomUUID()}`,
      draft: {
        kind: "true_false",
        title: "Questão EX-2C",
        discipline: "Física",
        topics: ["MRU"],
        tags: ["ex2c"],
        difficulty: "easy",
        style: "college",
        maxUnits: 100,
        prompt: "No MRU a aceleração é nula.",
        assets: [],
        provenance: { kind: "manual" },
        fields: {},
        correction: { correct: true, explanation: "SEGREDO_EX2C" },
      },
    },
  });
  expect(q.status()).toBe(201);
  const question = (await q.json()) as { id: string; revision: number };
  const ap = await ctx.post(`/api/exam-studio/questions/${question.id}/versions`, {
    headers: auth.write,
    data: { expectedRevision: question.revision, idempotencyKey: `ap-${randomUUID()}` },
  });
  expect(ap.status()).toBe(201);
  const version = (await ap.json()) as { id: string };
  const e = await ctx.post("/api/exam-studio/exams", {
    headers: auth.write,
    data: { idempotencyKey: `e-${randomUUID()}`, draft: { title: "Prova EX-2C", instructions: "Sem consulta.", items: [] } },
  });
  const exam = (await e.json()) as { id: string; revision: number };
  const saved = await ctx.patch(`/api/exam-studio/exams/${exam.id}`, {
    headers: auth.write,
    data: {
      expectedRevision: exam.revision,
      title: "Prova EX-2C",
      instructions: "Sem consulta.",
      items: [{ id: "item-1", questionVersionId: version.id, maxUnits: 100 }],
    },
  });
  const rev = (await saved.json()) as { revision: number };
  const pub = await ctx.post(`/api/exam-studio/exams/${exam.id}/publish`, {
    headers: auth.write,
    data: { expectedRevision: rev.revision, idempotencyKey: `pub-${randomUUID()}`, approved: true },
  });
  expect(pub.status()).toBe(201);
  const published = (await pub.json()) as { id: string };
  return { examId: exam.id, versionId: published.id };
}

test.describe("EX-2C — PostgreSQL real, segurança e E2E Chromium", () => {
  test.skip(process.env.EX2C_PG_FIXTURE !== "1", "Requer runner EX-2C com PostgreSQL descartável e role restrita.");

  test("API + PG: whitelist, CSRF, cross-user, bloqueio pós-envio, flood, append-only e preservação de respostas na invalidação", async ({
    playwright,
    baseURL,
  }) => {
    const [org, bob, otherOrg] = await Promise.all(["org", "bob", "other-org"].map(seedAccount));
    const [orgCtx, bobCtx, otherCtx] = await Promise.all([
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
      playwright.request.newContext({ baseURL }),
    ]);
    const pool = new Pool({ connectionString: databaseUrl(), ssl: false });

    try {
      const [owner, participant, stranger] = await Promise.all([
        login(orgCtx, org.email, org.id),
        login(bobCtx, bob.email, bob.id),
        login(otherCtx, otherOrg.email, otherOrg.id),
      ]);
      const { examId, versionId } = await publishExam(orgCtx, owner);
      const created = await orgCtx.post("/api/exam-studio/applications", {
        headers: owner.write,
        data: {
          idempotencyKey: randomUUID(),
          examId,
          examVersionId: versionId,
          name: "Aplicação EX-2C API",
          status: "open",
          policy: { maxAttempts: 1, durationMinutes: 30, lateEntryPolicy: "allow_until_close" },
        },
      });
      expect(created.status()).toBe(201);
      const app = (await created.json()) as { id: string };
      const inviteRes = await orgCtx.post(`/api/exam-studio/applications/${app.id}/invites`, {
        headers: owner.write,
        data: {
          idempotencyKey: randomUUID(),
          kind: "access_code",
          maxUses: 1,
          expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
        },
      });
      const invite = (await inviteRes.json()) as { code: string };
      expect(
        (
          await bobCtx.post("/api/exam-studio/applications/invites/respond", {
            headers: participant.write,
            data: { idempotencyKey: randomUUID(), code: invite.code, action: "accept" },
          })
        ).status(),
      ).toBe(201);

      const startRes = await bobCtx.post(`/api/exam-studio/applications/${app.id}/attempts`, {
        headers: participant.write,
        data: { requestId: randomUUID() },
      });
      expect(startRes.status()).toBe(200);
      const attempt = (await startRes.json()) as { attemptId: string; revision: number };

      const integrityUrl = `/api/exam-studio/applications/${app.id}/attempts/${attempt.attemptId}/integrity`;
      const reviewUrl = `/api/exam-studio/applications/${app.id}/attempts/${attempt.attemptId}/review`;
      const timelineUrl = `/api/exam-studio/applications/${app.id}/integrity`;
      const validSignal = { eventType: "focus_lost", clientTimestamp: new Date().toISOString() };

      // CSRF obrigatório, cross-user bloqueado (404), whitelist e rejeição de metadados arbitrários (400)
      expect((await bobCtx.post(integrityUrl, { headers: participant.read, data: validSignal })).status()).toBe(403);
      expect((await otherCtx.post(integrityUrl, { headers: stranger.write, data: validSignal })).status()).toBe(404);
      expect((await otherCtx.get(timelineUrl, { headers: stranger.read })).status()).toBe(404);
      expect((await otherCtx.post(reviewUrl, { headers: stranger.write, data: { status: "flagged", rationale: "x" } })).status()).toBe(404);
      expect(
        (await bobCtx.post(integrityUrl, { headers: participant.write, data: { ...validSignal, eventType: "screenshot" } })).status(),
      ).toBe(400);
      expect(
        (await bobCtx.post(integrityUrl, { headers: participant.write, data: { ...validSignal, metadata: { a: 1 } } })).status(),
      ).toBe(400);

      // Registro válido
      const recorded = await bobCtx.post(integrityUrl, { headers: participant.write, data: validSignal });
      expect(recorded.status()).toBe(200);
      expect(recorded.headers()["cache-control"]).toContain("no-store");

      // Proteção contra flood (> 5 eventos/segundo na mesma tentativa -> 429)
      let floodStatus = 200;
      for (let i = 0; i < 7; i += 1) {
        const r = await bobCtx.post(integrityUrl, {
          headers: participant.write,
          data: { eventType: "visibility_hidden", clientTimestamp: new Date().toISOString() },
        });
        if (r.status() === 429) {
          floodStatus = 429;
          break;
        }
      }
      expect(floodStatus).toBe(429);

      // Salvar resposta e enviar tentativa -> sinais posteriores bloqueados (409)
      const saveRes = await bobCtx.post(`/api/exam-studio/applications/${app.id}/attempts/${attempt.attemptId}`, {
        headers: participant.write,
        data: {
          action: "save",
          requestId: randomUUID(),
          expectedRevision: attempt.revision,
          answers: { "item-1": { kind: "true_false", value: true } },
        },
      });
      expect(saveRes.status()).toBe(200);
      const savedAttempt = (await saveRes.json()) as { revision: number };
      const submitRes = await bobCtx.post(`/api/exam-studio/applications/${app.id}/attempts/${attempt.attemptId}`, {
        headers: participant.write,
        data: { action: "submit", requestId: randomUUID(), expectedRevision: savedAttempt.revision },
      });
      expect(submitRes.status()).toBe(200);
      const receipt = (await submitRes.json()) as { submittedAt: string };

      expect(
        (
          await bobCtx.post(integrityUrl, {
            headers: participant.write,
            data: { eventType: "fullscreen_exit", clientTimestamp: new Date().toISOString() },
          })
        ).status(),
      ).toBe(409);

      // Revisão humana: justificativa obrigatória, append-only e invalidação preserva envio + respostas
      expect((await orgCtx.post(reviewUrl, { headers: owner.read, data: { status: "flagged", rationale: "ok" } })).status()).toBe(403);
      expect((await orgCtx.post(reviewUrl, { headers: owner.write, data: { status: "flagged", rationale: "   " } })).status()).toBe(400);
      expect(
        (await orgCtx.post(reviewUrl, { headers: owner.write, data: { status: "flagged", rationale: "Observação inicial" } })).status(),
      ).toBe(200);
      expect(
        (
          await orgCtx.post(reviewUrl, {
            headers: owner.write,
            data: { status: "invalidated", rationale: "Irregularidade confirmada em revisão" },
          })
        ).status(),
      ).toBe(200);

      const timeline = (await (await orgCtx.get(timelineUrl, { headers: owner.read })).json()) as {
        reviews: Array<{ status: string; rationale: string }>;
      };
      expect(timeline.reviews).toHaveLength(2);
      expect(timeline.reviews.map((r) => r.status)).toEqual(["flagged", "invalidated"]);

      const afterInvalidation = (await (
        await bobCtx.get(`/api/exam-studio/applications/${app.id}/attempts/${attempt.attemptId}`, {
          headers: participant.read,
        })
      ).json()) as { status: string; submittedAt: string; answers: Record<string, unknown> };
      expect(afterInvalidation.status).toBe("invalidated");
      expect(afterInvalidation.submittedAt).toBe(receipt.submittedAt);
      expect(afterInvalidation.answers["item-1"]).toBeTruthy();

      // Append-only no banco: UPDATE e DELETE diretos rejeitados com 55000
      await expect(
        pool.query("UPDATE exam_studio_integrity_events SET event_type = 'fullscreen_enter' WHERE attempt_id = $1", [
          attempt.attemptId,
        ]),
      ).rejects.toThrow();
      await expect(
        pool.query("DELETE FROM exam_studio_integrity_events WHERE attempt_id = $1", [attempt.attemptId]),
      ).rejects.toThrow();
      await expect(
        pool.query("UPDATE exam_studio_integrity_reviews SET rationale = 'adulterado' WHERE attempt_id = $1", [
          attempt.attemptId,
        ]),
      ).rejects.toThrow();
      await expect(
        pool.query("DELETE FROM exam_studio_integrity_reviews WHERE attempt_id = $1", [attempt.attemptId]),
      ).rejects.toThrow();
    } finally {
      await pool.end();
      await Promise.all([orgCtx.dispose(), bobCtx.dispose(), otherCtx.dispose()]);
    }
  });

  test("E2E Chromium (390x844): marca-d'água, aviso transparente, tela cheia/perda de foco, timeline e parecer", async ({
    browser,
    baseURL,
  }) => {
    const [org, bob] = await Promise.all(["org-ui-c", "bob-ui-c"].map(seedAccount));
    const [ownerContext, participantContext] = await Promise.all([
      browser.newContext({ baseURL }),
      browser.newContext({ baseURL, viewport: { width: 390, height: 844 } }),
    ]);
    const ownerPage = await ownerContext.newPage();
    const page = await participantContext.newPage();

    try {
      const owner = await login(ownerPage.request, org.email, org.id);
      const participant = await login(page.request, bob.email, bob.id);
      await page.context().setExtraHTTPHeaders(testClientHeaders(`ex2c:${bob.email}`));
      const { examId, versionId } = await publishExam(ownerPage.request, owner);
      const created = await ownerPage.request.post("/api/exam-studio/applications", {
        headers: owner.write,
        data: {
          idempotencyKey: randomUUID(),
          examId,
          examVersionId: versionId,
          name: "Aplicação EX-2C UI",
          status: "open",
          policy: { maxAttempts: 1, durationMinutes: 30, lateEntryPolicy: "allow_until_close" },
        },
      });
      const app = (await created.json()) as { id: string };
      const inviteRes = await ownerPage.request.post(`/api/exam-studio/applications/${app.id}/invites`, {
        headers: owner.write,
        data: {
          idempotencyKey: randomUUID(),
          kind: "access_code",
          maxUses: 1,
          expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
        },
      });
      const invite = (await inviteRes.json()) as { code: string };
      await page.request.post("/api/exam-studio/applications/invites/respond", {
        headers: participant.write,
        data: { idempotencyKey: randomUUID(), code: invite.code, action: "accept" },
      });

      await page.goto(`/provas/studio/aplicacoes/${app.id}`);
      await expect(page.locator("main#conteudo")).toBeVisible({ timeout: 15_000 });
      await page.getByRole("button", { name: "Iniciar prova" }).click();
      await page.getByRole("button", { name: "Confirmar início" }).click();
      await expect(page.getByText(`Participante: ${bob.id}`, { exact: false })).toBeVisible();
      await expect(page.getByText(/não bloqueiam capturas nem identificam aplicativos externos ou autoria por IA/i)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

      await page.getByRole("button", { name: "Usar tela cheia" }).click();
      await page.evaluate(async () => {
        if (document.fullscreenElement) await document.exitFullscreen();
      });
      const blurResponse = page.waitForResponse(
        (res) => res.url().endsWith("/integrity") && res.request().method() === "POST",
      );
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      expect((await blurResponse).status()).toBe(200);

      await ownerPage.goto(`/provas/studio/aplicacoes/${app.id}`);
      await expect(ownerPage.getByRole("heading", { name: "Integridade e revisão humana" })).toBeVisible({ timeout: 15_000 });
      await ownerPage.getByRole("combobox", { name: "Tentativa", exact: true }).selectOption({ index: 1 });
      await expect(ownerPage.getByText("focus_lost", { exact: false })).toBeVisible();
      await ownerPage.getByLabel("Justificativa", { exact: true }).fill("Sinal verificado sem indício de irregularidade.");
      await ownerPage.getByRole("combobox", { name: "Parecer", exact: true }).selectOption("cleared");
      await ownerPage.getByRole("button", { name: "Registrar parecer" }).click();
      await expect(ownerPage.getByText("Sinal verificado sem indício de irregularidade.", { exact: false })).toBeVisible();
    } finally {
      await Promise.all([ownerContext.close(), participantContext.close()]);
    }
  });
});
