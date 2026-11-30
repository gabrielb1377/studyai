import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * Lote B3 — ferramenta `plan` (prévia, confirmação e gravação do plano) com IndexedDB real.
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

const PLAN_ARGS = { title: "Plano de redes", goal: "Revisar redes", dailyMinutes: 60, horizonDays: 7, preferredFocus: "balanced", includeExams: false, selectedStudyIds: ["study-p"] };

const PREPARE_PLAN = `
async (args) => {
  const h = window.__studyaiHarness;
  h.enableTools();
  await h.switchAccount(args.account);
  await h.putStudy({ studyId: "study-p", title: "Redes", subject: "Redes", ownerId: args.account, materialIds: ["file-p"], progress: 0, readingTimeMinutes: 30, lastAccessedAt: new Date().toISOString() });
  const start = Date.now();
  const flow = h.newFlow(start);
  const ctx = h.ctx(args.account, { skillId: h.skillFor("plan") ?? "", turnId: args.turn });
  const prep = await flow.execute({ tool: "plan", args: { mode: "prepare", ...args.planArgs } }, ctx);
  const out = prep.output ?? {};
  let confirmation = null;
  if (out.proposalId) {
    flow.confirmation.markPreviewShown(out.proposalId, { userId: args.account, sessionId: ctx.sessionId, nowMs: start });
    const confirmed = flow.confirmation.confirmProposal({ proposalId: out.proposalId, userId: args.account, sessionId: ctx.sessionId, turnId: ctx.turnId, previewHash: out.previewHash, nowMs: start });
    confirmation = confirmed.ok ? confirmed.confirmation : null;
  }
  return { flow, ctx, start, prepStatus: prep.status, prepDenial: prep.denialReason ?? null, outStatus: out.status ?? null, proposalId: out.proposalId ?? null, previewHash: out.previewHash ?? null, confirmation };
}
`;

test.describe("ferramenta plan com IndexedDB real", () => {
  test("prévia do plano não grava nada no armazenamento", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, planArgs }) => {
      const h = window.__studyaiHarness;
      // Mesma conta do preparo, lida antes da prévia (comparação do estado da mesma conta).
      await h.switchAccount("account-a");
      const before = JSON.stringify(await h.readStore("metadata"));
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-plan-1", planArgs });
      const after = JSON.stringify(await h.readStore("metadata"));
      return { prepStatus: p.prepStatus, prepDenial: p.prepDenial, outStatus: p.outStatus, hasProposal: Boolean(p.proposalId), unchanged: before === after };
    }, { prepare: PREPARE_PLAN, planArgs: PLAN_ARGS });
    expect(r.prepDenial).toBeNull();
    expect(r.prepStatus).toBe("executed");
    expect(r.outStatus).toBe("proposal_ready");
    expect(r.hasProposal).toBe(true);
    expect(r.unchanged).toBe(true);
  });

  test("confirmação e commit persistem o plano; replay é recusado; conta B não vê o plano", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ prepare, planArgs }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-plan-c", planArgs });
      const planKeysBefore = (await h.readStore("metadata")).length;
      const commit = await p.flow.execute({ tool: "plan", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      const planKeysAfter = (await h.readStore("metadata")).length;
      const replay = await p.flow.execute({ tool: "plan", args: { mode: "commit", proposalId: p.proposalId } }, { ...p.ctx, confirmation: p.confirmation });
      await h.switchAccount("account-b");
      const inB = JSON.stringify(await h.readStore("metadata"));
      await h.switchAccount("account-a");
      const inA = JSON.stringify(await h.readStore("metadata"));
      return { confirmed: Boolean(p.confirmation), commitOk: commit.ok, commitDenial: commit.denialReason ?? null, changed: planKeysAfter > planKeysBefore, replayOk: replay.ok, inB, inA };
    }, { prepare: PREPARE_PLAN, planArgs: PLAN_ARGS });
    expect(r.confirmed).toBe(true);
    expect(r.commitOk, r.commitDenial ?? "").toBe(true);
    expect(r.changed).toBe(true);
    expect(r.replayOk).toBe(false);
    expect(r.inA).toContain("Plano de redes");
    expect(r.inB).not.toContain("Plano de redes");
  });

  test("troca após o commit não entrega o plano à nova sessão nem permite repetir a confirmação", async ({ page }) => {
    await openHarness(page);
    const result = await page.evaluate(async ({ prepare, planArgs }) => {
      const h = window.__studyaiHarness;
      const p = await (0, eval)(prepare)({ account: "account-a", turn: "turn-plan-late", planArgs });
      const intent = { tool: "plan", args: { mode: "commit", proposalId: p.proposalId } };
      const context = { ...p.ctx, confirmation: p.confirmation };
      const suspendAfterCommit = (event: Event) => {
        if ((event as CustomEvent).detail?.key === "study-plan-v1") h.suspendSession();
      };
      window.addEventListener("studyai:storage-updated", suspendAfterCommit);
      try {
        const outcome = await p.flow.execute(intent, context);
        await h.switchAccount("account-b");
        const inB = (await h.readStore("metadata")).filter(
          (entry) => (entry as { key?: string }).key === "study-plan-v1",
        );
        await h.switchAccount("account-a");
        const inA = (await h.readStore("metadata")).filter(
          (entry) => (entry as { key?: string }).key === "study-plan-v1",
        );
        const replay = await p.flow.execute(intent, context);
        return { outcome, inA, inB, replayOk: replay.ok };
      } finally {
        window.removeEventListener("studyai:storage-updated", suspendAfterCommit);
      }
    }, { prepare: PREPARE_PLAN, planArgs: PLAN_ARGS });
    expect(result.outcome.denialReason).toBe("session_changed");
    expect(result.outcome).not.toHaveProperty("output");
    expect(result.inA).toHaveLength(1);
    expect(JSON.stringify(result.inA)).toContain("Plano de redes");
    expect(result.inB).toHaveLength(0);
    expect(result.replayOk).toBe(false);
  });
});

