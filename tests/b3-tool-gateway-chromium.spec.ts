import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * Lote B3 — Tool Gateway com IndexedDB real em Chromium.
 *
 * O harness (`tests/harness-b3/`) é empacotado em um arquivo e servido só por interceptação
 * do Playwright, em uma origem fictícia. Não há rota no app, endpoint de teste nem alteração
 * de build. Os dados são sintéticos e gravados pelos serviços reais de persistência. Cada
 * teste abre uma página nova, então IndexedDB e localStorage começam limpos.
 */

const HARNESS_ORIGIN = "http://harness.test";

let harnessSource = "";
test.beforeAll(() => {
  // O build é ESM (usa import.meta); roda em processo Node separado para não depender do loader do runner.
  const out = execFileSync(process.execPath, [path.join(process.cwd(), "tests", "harness-b3", "build.mjs")], { encoding: "utf8" }).trim();
  harnessSource = readFileSync(out, "utf8");
});

async function openHarness(page: Page) {
  await page.route(`${HARNESS_ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/harness.js") {
      await route.fulfill({ status: 200, contentType: "text/javascript", body: harnessSource });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>harness</title></head><body><script src="/harness.js"></script></body></html>',
    });
  });
  await page.goto(`${HARNESS_ORIGIN}/`);
  await page.waitForFunction(() => typeof (window as unknown as { __studyaiHarness?: unknown }).__studyaiHarness === "object");
}

test("smoke: harness real com IndexedDB e leitura de performance", async ({ page }) => {
  await openHarness(page);
  const result = await page.evaluate(async () => {
    const h = window.__studyaiHarness;
    h.enableTools();
    await h.switchAccount("account-a");
    await h.putStudy({ studyId: "study-a", title: "Estudo A", ownerId: "account-a", progress: 10, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
    const databases = (await indexedDB.databases()).map((d) => d.name);
    const response = (await h.execute({ tool: "performance", args: {} }, h.ctx("account-a", { skillId: h.skillFor("performance") ?? "" }))) as { status: string; denialReason?: string };
    return { skills: h.skillIds(), databases, status: response.status, reason: response.denialReason ?? null };
  });
  expect(result.skills).toContain("technique.active-recall");
  expect(result.databases).toContain("studyai-db:user-account-a");
  expect(result.reason).toBeNull();
  expect(result.status).toBe("executed");
});

test("flags de ferramentas desligadas por padrão: a leitura é recusada sem ativação do harness", async ({ page }) => {
  await openHarness(page);
  const result = await page.evaluate(async () => {
    const h = window.__studyaiHarness;
    await h.switchAccount("account-a");
    const response = (await h.execute({ tool: "performance", args: {} }, h.ctx("account-a", { skillId: h.skillFor("performance") ?? "" }))) as { status: string; denialReason?: string };
    return { status: response.status, reason: response.denialReason ?? null };
  });
  expect(result.status).toBe("denied");
  expect(result.reason).toBe("tools_disabled");
});

const FLASHCARD_ITEMS = [
  { question: "O que é Slow Start?", answer: "Crescimento exponencial da janela.", difficulty: "easy" },
  { question: "Como funciona o Fast Recovery?", answer: "Reduz cwnd pela metade.", difficulty: "hard" },
];

test.describe("escrita com confirmação explícita — flashcards", () => {
  test("preparação mostra prévia e não grava nada", async ({ page }) => {
    await openHarness(page);
    const result = await page.evaluate(async (items) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await h.putStudy({ studyId: "study-a", title: "Redes", ownerId: "account-a", materialIds: ["file-a"], progress: 0, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
      const before = (await h.loadFlashcards()).length;
      const flow = h.newFlow(Date.now());
      const prep = (await flow.execute({ tool: "flashcards", args: { mode: "prepare", studyId: "study-a", materialId: "file-a", items } }, h.ctx("account-a", { skillId: h.skillFor("flashcards") ?? "" }))) as { status: string; output?: { status: string; mutatedState: boolean; previewHash?: string } };
      const after = (await h.loadFlashcards()).length;
      return { before, after, status: prep.status, output: prep.output ?? null };
    }, FLASHCARD_ITEMS);
    expect(result.status).toBe("executed");
    expect(result.output?.status).toBe("proposal_ready");
    expect(result.output?.mutatedState).toBe(false);
    expect(result.output?.previewHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.after).toBe(result.before);
  });

  test("commit sem confirmação é recusado e o IndexedDB permanece intacto", async ({ page }) => {
    await openHarness(page);
    const result = await page.evaluate(async (items) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await h.putStudy({ studyId: "study-a", title: "Redes", ownerId: "account-a", materialIds: ["file-a"], progress: 0, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
      const flow = h.newFlow(Date.now());
      const ctx = h.ctx("account-a", { skillId: h.skillFor("flashcards") ?? "" });
      const prep = (await flow.execute({ tool: "flashcards", args: { mode: "prepare", studyId: "study-a", materialId: "file-a", items } }, ctx)) as { output: { proposalId: string } };
      const commit = (await flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId: prep.output.proposalId } }, ctx)) as { ok: boolean; denialReason?: string };
      return { ok: commit.ok, reason: commit.denialReason ?? null, cards: (await h.loadFlashcards()).length };
    }, FLASHCARD_ITEMS);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("confirmation_required");
    expect(result.cards).toBe(0);
  });

  test("fluxo completo: prévia, confirmação, gravação e persistência após recarregar", async ({ page }) => {
    await openHarness(page);
    const written = await page.evaluate(async (items) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await h.putStudy({ studyId: "study-a", title: "Redes", ownerId: "account-a", materialIds: ["file-a"], progress: 0, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
      const now = Date.now();
      const flow = h.newFlow(now);
      const ctx = h.ctx("account-a", { skillId: h.skillFor("flashcards") ?? "", turnId: "turn-fc-1" });
      const prep = (await flow.execute({ tool: "flashcards", args: { mode: "prepare", studyId: "study-a", materialId: "file-a", items } }, ctx)) as { output: { proposalId: string; previewHash: string } };
      const { proposalId, previewHash } = prep.output;
      if (!flow.confirmation.markPreviewShown(proposalId, { userId: "account-a", sessionId: ctx.sessionId, nowMs: now })) return { error: "prévia não registrada" };
      const confirmed = flow.confirmation.confirmProposal({ proposalId, userId: "account-a", sessionId: ctx.sessionId, turnId: ctx.turnId, previewHash, nowMs: now });
      if (!confirmed.ok) return { error: "confirmação recusada" };
      const commit = (await flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId } }, { ...ctx, confirmation: confirmed.confirmation })) as { ok: boolean; status: string; denialReason?: string };
      return { ok: commit.ok, status: commit.status, reason: commit.denialReason ?? null, proposalId };
    }, FLASHCARD_ITEMS);
    expect(written).not.toHaveProperty("error");
    expect((written as { reason: string | null }).reason).toBeNull();
    expect((written as { ok: boolean }).ok).toBe(true);

    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __studyaiHarness?: unknown }).__studyaiHarness === "object");
    const reopened = await page.evaluate(async () => {
      const h = window.__studyaiHarness;
      await h.switchAccount("account-a");
      return (await h.loadFlashcards()) as Array<{ question: string }>;
    });
    expect(reopened.map((card) => card.question).sort()).toEqual(FLASHCARD_ITEMS.map((item) => item.question).sort());
  });
});
