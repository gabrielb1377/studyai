import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * Lote B3 — ferramenta `library` com IndexedDB real em Chromium.
 * Conteúdo e chunks sintéticos gravados pelos serviços reais (ContentStorage e ChunkStorage),
 * no mesmo caminho usado pelos pipelines de extração e exportação.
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

const SEED = `
async ({ ownerId, studyId, fileId, contentId, text }) => {
  const h = window.__studyaiHarness;
  await h.putStudy({ studyId, title: "Redes", ownerId, materialIds: [fileId], progress: 0, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
  const record = {
    id: contentId, studyId, fileId, fileType: "pdf", status: "extracted",
    extractedText: text, ownerId,
    metadata: { name: "redes.pdf", title: "Redes", type: "application/pdf", size: 4096, pageCount: 1 },
    pages: [{ page: 1, method: "native", status: "ready", text, originalText: text, edited: false, needsOcr: false, quality: { level: "good", issues: [] }, tables: [], warnings: [] }],
    createdAt: "2026-11-29T00:00:00.000Z",
  };
  await h.upsertContent(record);
  await h.upsertChunks(record);
}
`;

const TEXT_A = "Slow Start aumenta a janela de congestionamento exponencialmente a cada RTT no TCP.";

test.describe("ferramenta library com chunks reais", () => {
  test("encontra trecho indexado da própria conta", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ seed, text }) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await (0, eval)(seed)({ ownerId: "account-a", studyId: "study-l", fileId: "file-l", contentId: "content-l", text });
      const out = await h.execute({ tool: "library", args: { query: "slow start" } }, h.ctx("account-a", { skillId: h.skillFor("library") ?? "" }));
      return { status: out.status, denial: out.denialReason ?? null, wrapped: out.wrappedOutput ?? "" };
    }, { seed: SEED, text: TEXT_A });
    expect(r.denial).toBeNull();
    expect(r.status).toBe("executed");
    expect(r.wrapped).toContain("\"status\":\"ok\"");
    expect(r.wrapped).toContain("Slow Start");
    expect(r.wrapped).toContain("study-l");
  });

  test("filtro por studyId restringe os trechos ao estudo informado", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ seed, text }) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await (0, eval)(seed)({ ownerId: "account-a", studyId: "study-l", fileId: "file-l", contentId: "content-l", text });
      const other = await h.execute({ tool: "library", args: { query: "slow start", studyId: "study-inexistente" } }, h.ctx("account-a", { skillId: h.skillFor("library") ?? "" }));
      return { wrapped: other.wrappedOutput ?? "" };
    }, { seed: SEED, text: TEXT_A });
    expect(r.wrapped).toContain("\"status\":\"empty\"");
    expect(r.wrapped).not.toContain("Slow Start");
  });

  test("a conta B não encontra o trecho da conta A", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ seed, text }) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await (0, eval)(seed)({ ownerId: "account-a", studyId: "study-l", fileId: "file-l", contentId: "content-l", text });
      await h.switchAccount("account-b");
      const out = await h.execute({ tool: "library", args: { query: "slow start" } }, h.ctx("account-b", { skillId: h.skillFor("library") ?? "" }));
      return { denial: out.denialReason ?? null, wrapped: out.wrappedOutput ?? "" };
    }, { seed: SEED, text: TEXT_A });
    expect(r.denial).toBeNull();
    expect(r.wrapped).not.toContain("Slow Start");
    expect(r.wrapped).toContain("\"status\":\"empty\"");
  });
});
