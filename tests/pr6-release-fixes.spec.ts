import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { testClientHeaders } from "./helpers/test-client-ip";

async function signIn(page: Page, baseURL: string) {
  const email = `pr6-${randomUUID()}@example.test`;
  const response = await page.request.post("/auth/register", {
    headers: { origin: baseURL, ...testClientHeaders(email) },
    data: {
      name: "Estudante QA",
      email,
      password: "Fixture-local-PR6!",
      deviceId: randomUUID(),
      deviceName: "Teste de release",
    },
  });
  expect(response.status()).toBe(201);
}

async function makePdf(name: string, text: string) {
  const document = await PDFDocument.create();
  const page = document.addPage();
  const font = await document.embedFont(StandardFonts.Helvetica);
  page.drawText(text, { x: 45, y: 740, font, size: 12 });
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await document.save()) };
}

test("conta mantém título e ações em linhas próprias no mobile", async ({ page, baseURL }) => {
  await signIn(page, baseURL!);
  const heading = page.getByRole("heading", { name: "Conta e sincronização" });
  const logout = page.getByRole("button", { name: "Sair", exact: true });
  await page.goto("/conta");
  await expect(heading).toBeVisible();
  for (const [width, height] of [[320, 800], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark", "amoled"]) {
      await page.evaluate((themeValue) => {
        localStorage.setItem("studyai-theme", themeValue);
        window.dispatchEvent(new StorageEvent("storage", { key: "studyai-theme", newValue: themeValue }));
      }, theme);
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
      await expect(heading).toBeVisible();
      const titleFits = await heading.evaluate((element) => {
        const word = "sincronização";
        const text = element.firstChild!;
        const start = text.textContent!.indexOf(word);
        const range = new Range();
        range.setStart(text, start);
        range.setEnd(text, start + word.length);
        return range.getClientRects().length === 1;
      });
      expect(titleFits).toBe(true);
      expect((await logout.boundingBox())!.y).toBeGreaterThanOrEqual((await heading.boundingBox())!.y + (await heading.boundingBox())!.height);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${width} × ${height}, ${theme}`).toBeLessThanOrEqual(0);
    }
  }
});

for (const [width, height] of [[320, 800], [390, 844]]) {
  test(`importador mostra a etapa ativa no smartphone ${width} × ${height}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    await signIn(page, baseURL!);
    await page.goto("/provas/studio/importar");
    await expect(page.getByText("Etapa 1 de 7 · Origem", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Avançar para material" }).click();
    await expect(page.getByText("Etapa 2 de 7 · Material", { exact: true })).toBeVisible();
    await page.getByLabel(/Cole o texto das questões/).fill("Questão 1. Qual é a capital do Brasil?\nA) São Paulo\nB) Brasília\nC) Recife\n\nGabarito:\n1-B");
    await page.getByRole("button", { name: "Extrair e segmentar questões" }).click();
    const active = page.getByText("Etapa 4 de 7 · Revisão", { exact: true });
    await expect(active).toBeVisible();
    const box = (await active.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const stepper = page.getByRole("navigation", { name: "Etapas da importação de provas" });
    await expect.poll(() => stepper.evaluate((rail) => {
      const bounds = rail.getBoundingClientRect();
      const button = rail.querySelector('[aria-current="step"]')!.getBoundingClientRect();
      return button.left >= bounds.left - 1 && button.right <= bounds.right + 1;
    })).toBe(true);
  });
}

test("Biblioteca preserva o lote ativo e oferece retry depois que a aba importadora fecha", async ({ page, context, baseURL }) => {
  await signIn(page, baseURL!);
  await page.addInitScript(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      // O hash da fila usa stream. Bloqueie somente a leitura do PDF na extração.
      if (this.name === "interrompido.pdf") {
        document.documentElement.dataset.pdfWaiting = "true";
        return new Promise<ArrayBuffer>(() => {});
      }
      return read.call(this);
    };
  });
  const pdfs = await Promise.all([
    makePdf("concluido.pdf", "Primeiro PDF do lote. Este texto foi extraido e continua disponivel depois de fechar a aba."),
    makePdf("interrompido.pdf", "Segundo PDF do lote. Este texto fica disponivel depois que o usuario tentar novamente."),
  ]);
  await page.goto("/importar");
  await page.locator('input[type="file"]:not([webkitdirectory])').setInputFiles(pdfs);
  await page.getByRole("button", { name: "Importar", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-pdf-waiting", "true", { timeout: 30_000 });

  const library = await context.newPage();
  await library.goto("/biblioteca");
  const complete = library.getByRole("article", { name: "concluido.pdf" });
  const interrupted = library.getByRole("article", { name: "interrompido.pdf" });
  await expect(complete.getByText("Extraído", { exact: true })).toBeVisible();
  await expect(interrupted.getByText("Processando", { exact: true })).toBeVisible();
  await expect(interrupted.getByRole("link", { name: "Tentar novamente" })).toHaveCount(0);

  await page.close();
  await expect(interrupted.getByText("Importação interrompida.", { exact: true })).toBeVisible();
  await interrupted.getByRole("link", { name: "Tentar novamente" }).click();
  await expect(library.getByText("interrompido.pdf", { exact: true })).toBeVisible();
  await library.getByRole("button", { name: "Importar", exact: true }).click();
  await expect(library.getByText("Extraído", { exact: true })).toBeVisible({ timeout: 30_000 });
  await library.goto("/biblioteca");
  await expect(interrupted.getByText("Extraído", { exact: true })).toBeVisible();
  await expect(complete.getByText("Extraído", { exact: true })).toBeVisible();
});
