import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * Lote B3 — garantias do Gateway, isolamento e ciclo de sessão, em Chromium com IndexedDB real.
 * Mesmo harness de `b3-tool-gateway-chromium.spec.ts` (fora do build, servido por interceptação).
 */

const HARNESS_ORIGIN = "http://harness.test";

let harnessSource = "";
test.beforeAll(() => {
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

const ITEMS = [
  { question: "O que é Slow Start?", answer: "Crescimento exponencial da janela.", difficulty: "easy" },
  { question: "Como funciona o Fast Recovery?", answer: "Reduz cwnd pela metade.", difficulty: "hard" },
];

// Prepara um estudo e uma proposta de flashcards na conta indicada, sem confirmar.
const PREPARE = `
async (args) => {
  const h = window.__studyaiHarness;
  h.enableTools();
  await h.switchAccount(args.account);
  await h.putStudy({ studyId: "study-a", title: "Redes", ownerId: args.account, materialIds: ["file-a"], progress: 0, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
  const start = Date.now();
  const flow = h.newFlow(start);
  const ctx = h.ctx(args.account, { skillId: h.skillFor("flashcards") ?? "", turnId: args.turn });
  const prep = await flow.execute({ tool: "flashcards", args: { mode: "prepare", studyId: "study-a", materialId: "file-a", items: args.items } }, ctx);
  const { proposalId, previewHash } = prep.output;
  flow.confirmation.markPreviewShown(proposalId, { userId: args.account, sessionId: ctx.sessionId, nowMs: start });
  const confirmed = flow.confirmation.confirmProposal({ proposalId, userId: args.account, sessionId: ctx.sessionId, turnId: ctx.turnId, previewHash, nowMs: start });
  return { flow, ctx, proposalId, previewHash, start, confirmation: confirmed.ok ? confirmed.confirmation : null, confirmedOk: confirmed.ok };
}
`;

test.describe("garantias do Gateway: replay, argumentos, cancelamento e expiração", () => {
  test("replay de commit já gravado é recusado e não duplica cartões", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, items }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-replay", items });
      const first = await p.flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      const countAfterFirst = (await h.loadFlashcards()).length;
      const replay = await p.flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      return { confirmedOk: p.confirmedOk, firstOk: first.ok, countAfterFirst, replayOk: replay.ok, countAfterReplay: (await h.loadFlashcards()).length };
    }, { prepare: PREPARE, items: ITEMS });
    expect(r.confirmedOk).toBe(true);
    expect(r.firstOk).toBe(true);
    expect(r.countAfterFirst).toBe(ITEMS.length);
    expect(r.replayOk).toBe(false);
    expect(r.countAfterReplay).toBe(ITEMS.length);
  });

  test("argumentos alterados após a confirmação são recusados e nada é gravado", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, items }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-args", items });
      const tampered = await p.flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId: p.proposalId, items: [{ question: "Cartão injetado", answer: "x", difficulty: "easy" }] } }, { ...p.ctx, confirmation: p.confirmation });
      return { confirmedOk: p.confirmedOk, ok: tampered.ok, reason: tampered.denialReason ?? null, cards: (await h.loadFlashcards()).length };
    }, { prepare: PREPARE, items: ITEMS });
    expect(r.confirmedOk).toBe(true);
    expect(r.ok).toBe(false);
    expect(r.reason).not.toBeNull();
    expect(r.cards).toBe(0);
  });

  test("cancelamento impede a confirmação e a gravação posterior", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, items }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-cancel", items });
      const cancelled = p.flow.confirmation.cancelProposal({ proposalId: p.proposalId, userId: "account-a", sessionId: p.ctx.sessionId });
      const afterCancel = p.flow.confirmation.confirmProposal({ proposalId: p.proposalId, userId: "account-a", sessionId: p.ctx.sessionId, turnId: p.ctx.turnId, previewHash: p.previewHash, nowMs: p.start });
      const commit = await p.flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId: p.proposalId } }, p.ctx);
      return { cancelled, confirmOk: afterCancel.ok, commitOk: commit.ok, cards: (await h.loadFlashcards()).length };
    }, { prepare: PREPARE, items: ITEMS });
    expect(r.cancelled).toBe(true);
    expect(r.confirmOk).toBe(false);
    expect(r.commitOk).toBe(false);
    expect(r.cards).toBe(0);
  });

  test("confirmação expirada não grava", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, items }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-exp", items });
      p.flow.setNow(p.start + 60 * 60 * 1000);
      const late = await p.flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      return { confirmedOk: p.confirmedOk, ok: late.ok, cards: (await h.loadFlashcards()).length };
    }, { prepare: PREPARE, items: ITEMS });
    expect(r.confirmedOk).toBe(true);
    expect(r.ok).toBe(false);
    expect(r.cards).toBe(0);
  });
});

test.describe("leitura real de erros do caderno", () => {
  test("ferramenta errors lê apenas os erros gravados na conta ativa", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async () => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await h.addErrorEntry({ studyId: "study-a", subject: "Redes", topic: "TCP", questionPrompt: "Erro da conta A", wrongAnswer: "x", correctAnswer: "y", source: "manual" });
      await h.switchAccount("account-b");
      await h.addErrorEntry({ studyId: "study-b", subject: "Redes", topic: "UDP", questionPrompt: "Erro da conta B", wrongAnswer: "x", correctAnswer: "y", source: "manual" });
      const asB = await h.execute({ tool: "errors", args: {} }, h.ctx("account-b", { skillId: h.skillFor("errors") ?? "" }));
      await h.switchAccount("account-a");
      const asA = await h.execute({ tool: "errors", args: {} }, h.ctx("account-a", { skillId: h.skillFor("errors") ?? "" }));
      return { a: JSON.stringify(asA), b: JSON.stringify(asB), statusA: asA.status, statusB: asB.status };
    });
    expect(r.statusA).toBe("executed");
    expect(r.statusB).toBe("executed");
    expect(r.a).toContain("Erro da conta A");
    expect(r.a).not.toContain("Erro da conta B");
    expect(r.b).toContain("Erro da conta B");
    expect(r.b).not.toContain("Erro da conta A");
  });
});

test.describe("leitura real, isolamento e ciclo de sessão", () => {
  test("performance usa o perfil e os estudos reais gravados na conta", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async () => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      // totalMinutes do AnalyticsEngine é a soma de durationMinutes das atividades reais (não um campo do perfil).
      await h.seedProfile({ activities: [{ id: "act-1", type: "reading", studyId: "study-a", subject: "Redes", topic: "TCP", occurredAt: new Date().toISOString(), durationMinutes: 42, correctAnswers: 0, wrongAnswers: 0 }] });
      await h.putStudy({ studyId: "study-a", title: "Estudo A", ownerId: "account-a", materialIds: [], progress: 10, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
      const response = await h.execute({ tool: "performance", args: {} }, h.ctx("account-a", { skillId: h.skillFor("performance") ?? "" }));
      return { status: response.status, totalMinutes: response.output?.observedMetrics?.totalMinutes ?? null };
    });
    expect(r.status).toBe("executed");
    expect(r.totalMinutes).toBe(42);
  });

  test("IDs idênticos em contas diferentes não se misturam e A → B → A devolve os dados de A", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async () => {
      const h = window.__studyaiHarness;
      await h.switchAccount("account-a");
      const card = (studyId: string, question: string) => ({ id: "dup-1", studyId, question, answer: "resposta", difficulty: "easy", createdAt: "2026-11-29T00:00:00.000Z", updatedAt: "2026-11-29T00:00:00.000Z", correctAnswers: 0, wrongAnswers: 0, easeFactor: 2.5, repetitions: 0, reviewIntervalDays: 0, reviewAlgorithm: "sm2" });
      await h.saveFlashcards([card("study-a", "Pergunta de A")]);
      await h.switchAccount("account-b");
      await h.saveFlashcards([card("study-b", "Pergunta de B")]);
      const inB = (await h.loadFlashcards()).map((c) => c.question);
      await h.switchAccount("account-a");
      const inA = (await h.loadFlashcards()).map((c) => c.question);
      return { inA, inB };
    });
    expect(r.inA).toEqual(["Pergunta de A"]);
    expect(r.inB).toEqual(["Pergunta de B"]);
  });

  test("troca de conta durante a leitura não expõe dados da conta anterior", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async () => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await h.seedProfile({ totalStudyMinutes: 77 });
      await h.putStudy({ studyId: "study-a", title: "Estudo Secreto A", ownerId: "account-a", materialIds: [], progress: 10, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
      const pending = h.execute({ tool: "performance", args: {} }, h.ctx("account-a", { skillId: h.skillFor("performance") ?? "" }));
      const switching = h.switchAccount("account-b");
      const [response] = await Promise.all([pending, switching]);
      return { serialized: JSON.stringify(response), status: response.status, user: h.currentUser() };
    });
    expect(r.serialized).not.toContain("Estudo Secreto A");
    expect(r.user).toBe("account-b");
    expect(r.status).not.toBe("executed");
  });

  test("troca de conta durante a escrita não grava cartões na conta seguinte", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, items }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-race-w", items });
      const commitPromise = p.flow.execute({ tool: "flashcards", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      const switching = h.switchAccount("account-b");
      const [commit] = await Promise.all([commitPromise, switching]);
      const inB = (await h.loadFlashcards()).map((c) => c.question);
      await h.switchAccount("account-a");
      const inA = (await h.loadFlashcards()).map((c) => c.question);
      return { commitOk: commit.ok, inB, inA };
    }, { prepare: PREPARE, items: ITEMS });
    // A conta B nunca recebe cartões de A, mesmo que a escrita de A tenha concluído antes da troca.
    expect(r.inB).toHaveLength(0);
    // Se a escrita foi recusada, A também não tem cartões; se foi concluída, A tem todos.
    expect(r.inA.length === 0 || r.inA.length === ITEMS.length).toBe(true);
    if (r.commitOk) expect(r.inA.length).toBe(ITEMS.length);
  });

  test("logout e suspensão bloqueiam leitura; retorno à conta original restaura os dados", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async () => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await h.putStudy({ studyId: "study-a", title: "Estudo A", ownerId: "account-a", materialIds: [], progress: 10, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
      await h.logout();
      const afterLogout = await h.execute({ tool: "performance", args: {} }, h.ctx("account-a", { skillId: h.skillFor("performance") ?? "" }));
      await h.switchAccount("account-a");
      h.suspendSession();
      const suspended = await h.execute({ tool: "performance", args: {} }, h.ctx("account-a", { skillId: h.skillFor("performance") ?? "" }));
      await h.switchAccount("account-a");
      const studies = (await h.getStudies()).map((s) => s.title);
      return { afterLogout: afterLogout.status, suspended: suspended.status, studies };
    });
    expect(r.afterLogout).not.toBe("executed");
    expect(r.suspended).not.toBe("executed");
    expect(r.studies).toEqual(["Estudo A"]);
  });
});
