import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

/**
 * Lote B3 — ferramenta `doc_reader` (leitura de conteúdo extraído) com IndexedDB real.
 * Conteúdo sintético gravado pelo `ContentStorage.upsert` real.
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

// Registro sintético com o mesmo formato usado pelos testes TE-4 (ExtractedContent).
const SEED = `
async ({ ownerId, text }) => {
  const h = window.__studyaiHarness;
  await h.putStudy({ studyId: "study-d", title: "Redes", ownerId, materialIds: ["file-d"], progress: 0, readingTimeMinutes: 5, lastAccessedAt: new Date().toISOString() });
  await h.upsertContent({
    id: "content-d", studyId: "study-d", fileId: "file-d", fileType: "pdf", status: "extracted",
    extractedText: text, ownerId,
    metadata: { name: "redes.pdf", title: "Redes", type: "application/pdf", size: 4096, pageCount: 1 },
    pages: [{ page: 1, method: "native", status: "ready", text, originalText: text, edited: false, needsOcr: false, quality: { level: "good", issues: [] }, tables: [], warnings: [] }],
    createdAt: "2026-11-29T00:00:00.000Z",
  });
}
`;

test.describe("doc_reader com conteúdo extraído real", () => {
  test("lê a página do material da própria conta", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ seed }) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await (0, eval)(seed)({ ownerId: "account-a", text: "Conteúdo exclusivo da conta A sobre TCP." });
      const out = await h.execute({ tool: "doc_reader", args: { materialId: "file-d", page: 1 } }, h.ctx("account-a", { skillId: h.skillFor("doc_reader") ?? "" }));
      return { status: out.status, denial: out.denialReason ?? null, wrapped: out.wrappedOutput ?? "", output: out.output ?? null };
    }, { seed: SEED });
    expect(r.denial).toBeNull();
    expect(r.status).toBe("executed");
    expect(r.wrapped).toContain("Conteúdo exclusivo da conta A");
  });

  test("a conta B não lê o material da conta A mesmo com o mesmo materialId", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ seed }) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await (0, eval)(seed)({ ownerId: "account-a", text: "Segredo da conta A." });
      await h.switchAccount("account-b");
      const out = await h.execute({ tool: "doc_reader", args: { materialId: "file-d", page: 1 } }, h.ctx("account-b", { skillId: h.skillFor("doc_reader") ?? "" }));
      return { status: out.status, denial: out.denialReason ?? null, wrapped: out.wrappedOutput ?? "", toolStatus: out.output?.documentStatus ?? null };
    }, { seed: SEED });
    expect(r.wrapped).not.toContain("Segredo da conta A");
    // Conta B não possui o material: a ferramenta não devolve conteúdo pronto.
    expect(r.toolStatus).not.toBe("ready");
  });

  test("material fora da lista de materiais do estudo é recusado", async ({ page }) => {
    await openHarness(page);
    const r = await page.evaluate(async ({ seed }) => {
      const h = window.__studyaiHarness;
      h.enableTools();
      await h.switchAccount("account-a");
      await (0, eval)(seed)({ ownerId: "account-a", text: "Texto A." });
      const out = await h.execute({ tool: "doc_reader", args: { materialId: "file-inexistente", page: 1 } }, h.ctx("account-a", { skillId: h.skillFor("doc_reader") ?? "" }));
      return { status: out.status, denial: out.denialReason ?? null, wrapped: out.wrappedOutput ?? "", toolStatus: out.output?.documentStatus ?? null };
    }, { seed: SEED });
    expect(r.wrapped).not.toContain("Texto A.");
    // A ferramenta informa indisponibilidade do material (documentStatus), sem devolver texto.
    expect(r.toolStatus).toBe("material_unavailable");
  });
});
