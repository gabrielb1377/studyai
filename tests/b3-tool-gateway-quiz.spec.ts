import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * Lote B3 — ferramenta `quiz` com IndexedDB real em Chromium (mesmo harness das demais suítes B3).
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

const QUESTIONS = [
  { question: "Qual algoritmo controla a congestão no TCP?", alternatives: ["Slow Start", "ARP", "DNS", "NAT"], correctAnswer: 0, explanation: "O Slow Start é uma das fases do controle de congestão." },
  { question: "Qual protocolo resolve nomes de domínio?", alternatives: ["ICMP", "DNS", "FTP", "SMTP"], correctAnswer: 1, explanation: "O DNS traduz nomes em endereços IP." },
];

const PREPARE = `
async (args) => {
  const h = window.__studyaiHarness;
  h.enableTools();
  await h.switchAccount(args.account);
  await h.putStudy({ studyId: "study-q", title: "Redes", ownerId: args.account, materialIds: ["file-q"], progress: 0, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
  const start = Date.now();
  const flow = h.newFlow(start);
  const ctx = h.ctx(args.account, { skillId: h.skillFor("quiz") ?? "", turnId: args.turn });
  const prep = await flow.execute({ tool: "quiz", args: { mode: "prepare", studyId: "study-q", materialId: "file-q", questions: args.questions } }, ctx);
  const { proposalId, previewHash } = prep.output;
  flow.confirmation.markPreviewShown(proposalId, { userId: args.account, sessionId: ctx.sessionId, nowMs: start });
  const confirmed = flow.confirmation.confirmProposal({ proposalId, userId: args.account, sessionId: ctx.sessionId, turnId: ctx.turnId, previewHash, nowMs: start });
  return { flow, ctx, proposalId, previewHash, start, confirmation: confirmed.ok ? confirmed.confirmation : null, confirmedOk: confirmed.ok, prepStatus: prep.output.status, prepMutated: prep.output.mutatedState };
}
`;

test.describe("ferramenta quiz com IndexedDB real", () => {
  test("preparação não grava e confirmação + commit persistem o quiz na conta", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, questions }) => {
      const h = window.__studyaiHarness;
      const before = (await h.readStore("quizzes")).length;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-quiz-1", questions });
      const afterPrep = (await h.readStore("quizzes")).length;
      const commit = await p.flow.execute({ tool: "quiz", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      const afterCommit = (await h.readStore("quizzes")).length;
      return { prepStatus: p.prepStatus, prepMutated: p.prepMutated, confirmedOk: p.confirmedOk, before, afterPrep, commitOk: commit.ok, commitStatus: commit.status, afterCommit };
    }, { prepare: PREPARE, questions: QUESTIONS });
    expect(r.prepStatus).toBe("proposal_ready");
    expect(r.prepMutated).toBe(false);
    expect(r.afterPrep).toBe(r.before);
    expect(r.confirmedOk).toBe(true);
    expect(r.commitOk).toBe(true);
    expect(r.afterCommit).toBeGreaterThan(r.before);
  });

  test("replay de commit de quiz é recusado", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, questions }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-quiz-r", questions });
      const first = await p.flow.execute({ tool: "quiz", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      const countAfterFirst = (await h.readStore("quizzes")).length;
      const replay = await p.flow.execute({ tool: "quiz", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      return { firstOk: first.ok, countAfterFirst, replayOk: replay.ok, countAfterReplay: (await h.readStore("quizzes")).length };
    }, { prepare: PREPARE, questions: QUESTIONS });
    expect(r.firstOk).toBe(true);
    expect(r.replayOk).toBe(false);
    expect(r.countAfterReplay).toBe(r.countAfterFirst);
  });

  test("quiz gravado em A não aparece na conta B, com IDs de estudo idênticos", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, questions }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-quiz-iso", questions });
      await p.flow.execute({ tool: "quiz", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      const inA = (await h.readStore("quizzes")).length;
      await h.switchAccount("account-b");
      const inB = (await h.readStore("quizzes")).length;
      await h.switchAccount("account-a");
      const backInA = (await h.readStore("quizzes")).length;
      return { inA, inB, backInA };
    }, { prepare: PREPARE, questions: QUESTIONS });
    expect(r.inA).toBeGreaterThan(0);
    expect(r.inB).toBe(0);
    expect(r.backInA).toBe(r.inA);
  });
});
