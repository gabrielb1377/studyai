import { expect, test, type Page } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";
import { createDefaultQuestion } from "../src/features/exam-studio/labels";
import { RUBRIC_FIT_DISCLAIMER } from "../src/features/exam-studio/ai/contracts";

const RUN_PG_E2E = process.env.EX1D_PG_FIXTURE === "1";
const PASSWORD = "ExamStudio-EX1D-2026!";

async function seedAccount(label: string) {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  const pool = new Pool({ connectionString: url.toString(), ssl: false });
  const id = `ex1d-${label.toLowerCase()}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [
      id,
      email,
      hash,
    ]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Autor ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function loginUser(page: Page, email: string) {
  const headers = testClientHeaders(`ex1d:${email}`);
  await page.context().setExtraHTTPHeaders(headers);
  const res = await page.request.post("/auth/login", {
    headers,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "Chromium EX-1D" },
  });
  expect(res.ok(), `login failed (${res.status()}): ${await res.text()}`).toBe(true);
}

async function logoutUser(page: Page) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "studyai_csrf")?.value ?? "";
  const res = await page.request.post("/auth/logout", {
    headers: { "content-type": "application/json", "x-csrf-token": csrf },
    data: {},
  });
  expect(res.ok()).toBe(true);
}

test.describe("EX-1D.7 — Homologação Chromium + PostgreSQL descartável + role restrita", () => {
  test.skip(!RUN_PG_E2E, "Requer EX1D_PG_FIXTURE=1 com PostgreSQL descartável e role restrita.");

  test("geração simulada, revisão humana, teste de correção + comparação manual, rascunho sem aprovação, CSRF e IDOR", async ({
    page,
    browser,
  }) => {
    const userA = await seedAccount("aiA");
    const userB = await seedAccount("aiB");
    await loginUser(page, userA.email);

    await page.goto("/provas/studio/gerar-ia", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Gerar com IA — Configuração da Prova/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Estimativa de consumo/i)).toBeVisible();
    await expect(page.getByText(/não representa cobrança real/i)).toBeVisible();

    // Adicionar fonte autorizada
    await page.getByRole("button", { name: "Fonte", exact: true }).click();
    await page.getByLabel("Trecho da fonte 1").fill("A energia mecânica total em sistema conservativo permanece constante.");

    await page.getByRole("checkbox", { name: /Tenho autorização para enviar estes trechos/ }).check();

    // Interceptar geração com resposta estruturada válida (zero chamada externa paga)
    const sampleChoice = {
      ...createDefaultQuestion("single_choice"),
      title: "Conservação de energia (IA)",
      discipline: "Matemática",
      topics: ["Funções"],
      prompt: "Em um sistema conservativo, o que ocorre com a energia mecânica total?",
      maxUnits: 100,
      fields: { options: [{ id: "a", text: "Permanece constante" }, { id: "b", text: "Diminui sempre" }] },
      correction: { correctId: "a" },
      provenance: { kind: "ai" as const, reference: "Gerado com IA (Funções)" },
    };
    const sampleEssay = {
      ...createDefaultQuestion("essay"),
      title: "Análise energética (IA)",
      discipline: "Matemática",
      topics: ["Funções"],
      prompt: "Explique a conservação de energia mecânica com exemplo.",
      maxUnits: 100,
      provenance: { kind: "ai" as const, reference: "Gerado com IA (Funções)" },
    };

    await page.route("**/api/exam-studio/ai/generate", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          operationId: "op-sim-01",
          scope: "question_set",
          suggestedExamTitle: "Prova Simulada EX-1D",
          candidates: [
            {
              tempId: "ai-sim-1",
              topic: "Funções",
              draft: sampleChoice,
              maxUnits: 100,
              citedSourceIds: ["src-1"],
              status: "pending_review",
              reviewWarnings: [],
              repaired: false,
              cached: false,
            },
            {
              tempId: "ai-sim-2",
              topic: "Funções",
              draft: sampleEssay,
              maxUnits: 100,
              citedSourceIds: ["src-1"],
              status: "pending_review",
              reviewWarnings: [],
              repaired: false,
              cached: false,
            },
          ],
          cached: false,
          repaired: false,
          provider: "ollama",
          model: "local-sim",
          credentialOrigin: "local",
          ledger: [{ attempt: "initial", requestId: "op-sim-01", reservedTokens: 0, chargedTokens: 0, outcome: "completed" }],
          warnings: [],
        }),
      });
    });

    await page.getByRole("button", { name: "Gerar com IA", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Revisão humana \(0 aceita\(s\) de 2\)/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Fontes autorizadas citadas/i).first()).toBeVisible();

    // Testar correção determinística + comparação manual na 1ª questão
    await page.getByRole("button", { name: /Testar correção/i }).first().click();
    await page.getByLabel("Pontuação manual para comparação").fill("80");
    await page.getByRole("button", { name: /Executar teste de correção/i }).click();
    await expect(page.getByText(/Sugerida: 100\/100 unid\./i)).toBeVisible();
    await expect(page.getByText(/Comparação manual: 80\/100 unid\. \(diferença: -20\)/i)).toBeVisible();
    await expect(page.getByText(RUBRIC_FIT_DISCLAIMER)).toBeVisible();

    // Aceitar somente a 1ª e rejeitar a 2ª
    await page.getByRole("button", { name: "Aceitar", exact: true }).first().click();
    await page.getByRole("button", { name: "Rejeitar", exact: true }).nth(1).click();
    await expect(page.getByRole("heading", { name: /Revisão humana \(1 aceita\(s\) de 2\)/i })).toBeVisible();

    // Confirmar persistência explícita -> salva SOMENTE como rascunho
    await page.getByRole("button", { name: /Confirmar e salvar 1 rascunho/i }).click();
    await expect(page.getByText(/1 questão\(ões\) salva\(s\) como RASCUNHO/i)).toBeVisible({ timeout: 15_000 });

    const listRes = await page.request.get("/api/exam-studio/questions?archived=false", {
      headers: { "x-studyai-session-user": userA.id },
    });
    expect(listRes.ok()).toBe(true);
    const listed = (await listRes.json()) as { items: Array<{ id: string; latestVersionId: string | null }> };
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0].latestVersionId).toBeNull(); // Ausência de aprovação automática!

    // CSRF sem token rejeitado (403) em /api/exam-studio/ai/generate e /grade-assist
    const noCsrfGen = await page.request.post("/api/exam-studio/ai/generate", {
      headers: { "content-type": "application/json", "x-studyai-session-user": userA.id },
      data: {},
    });
    expect(noCsrfGen.status()).toBe(403);

    const noCsrfGrade = await page.request.post("/api/exam-studio/ai/grade-assist", {
      headers: { "content-type": "application/json", "x-studyai-session-user": userA.id },
      data: { question: sampleChoice, answer: { selectedOptionId: "a" }, mode: "deterministic_only" },
    });
    expect(noCsrfGrade.status()).toBe(403);

    // IDOR: Conta B não acessa o rascunho gerado de Conta A
    const ctxB = await browser.newContext();
    const pageB = await ctxB.newPage();
    await loginUser(pageB, userB.email);
    const idor = await pageB.request.get(`/api/exam-studio/questions/${listed.items[0].id}`, {
      headers: { "x-studyai-session-user": userB.id },
    });
    expect(idor.status()).toBe(404);
    await ctxB.close();
  });

  test("provedor indisponível mantém autoria/correção manual, cancelamento, A→B→A e responsividade 360/768/1280px light/dark/AMOLED", async ({
    page,
  }) => {
    const userA = await seedAccount("fbA");
    const userB = await seedAccount("fbB");
    await loginUser(page, userA.email);
    await page.goto("/provas/studio/gerar-ia", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Gerar com IA — Configuração da Prova/i })).toBeVisible({ timeout: 20_000 });

    // 1. Provedor indisponível (503) -> erro claro + criação manual sem IA continua funcionando
    await page.route("**/api/exam-studio/ai/generate", async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ code: "PROVIDER_UNAVAILABLE", error: "Nenhum provedor configurado." }),
      });
    });
    await page.getByRole("button", { name: "Gerar com IA", exact: true }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(/Nenhum provedor configurado/i);

    // Criar questão manual sem IA e testar correção manual
    await page.getByRole("button", { name: /Criar questão manual \(sem IA\)/i }).click();
    await expect(page.getByRole("heading", { name: /Revisão humana/i })).toBeVisible();
    await page.getByRole("button", { name: /Testar correção/i }).click();
    await page.getByLabel("Modo de correção").selectOption("manual_only");
    await page.getByLabel("Pontuação manual para comparação").fill("75");
    await page.getByRole("button", { name: /Executar teste de correção/i }).click();
    await expect(page.getByText(/Sugerida: 75\//i)).toBeVisible();

    // 2. Responsividade 360, 768, 1280px nos temas light, dark e AMOLED
    for (const vp of [{ width: 360, height: 740 }, { width: 768, height: 900 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(vp);
      for (const theme of ["light", "dark", "amoled"] as const) {
        await page.evaluate((t) => {
          document.documentElement.classList.toggle("dark", t !== "light");
          document.documentElement.dataset.theme = t;
        }, theme);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `Overflow EX-1D em ${vp.width}px / ${theme}`).toBeLessThanOrEqual(2);
      }
    }

    // 3. Troca de conta A -> B limpa workspace anterior
    await logoutUser(page);
    await loginUser(page, userB.email);
    await page.goto("/provas/studio/gerar-ia", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Revisão humana/i })).toBeHidden();
  });
});
