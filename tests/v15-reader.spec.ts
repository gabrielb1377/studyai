import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { StudyAnalyzer } from "../src/features/study-generator/services/StudyAnalyzer";
import { pdfMetadataTitle } from "../src/features/study-generator/services/titleQuality";
import { readIndexedDBStore } from "./helpers/indexed-db";

test("Title do PDF tem prioridade sobre nome de arquivo e rejeita fragmentos", () => {
  for (const noise of ["R$ 10", "B III", "Untitled", "Microsoft Word - Documento1", "10"]) expect(pdfMetadataTitle(noise)).toBeUndefined();
  const fileName = "resumo_final.pdf";
  const analyze = (title: string) => StudyAnalyzer.analyze({ fileName, text: "Texto sobre o curso de estruturas discretas",
    metadata: { title, name: fileName, size: 42, type: "application/pdf" } });
  expect(analyze("Introdução a grafos").title).toBe("Introdução a grafos");
  expect(analyze("B III").title).toBe("resumo final");
});

test("leitor guarda marcador, usa fluxo contínuo, gira e anexa um recorte", async ({ page }) => {
  test.setTimeout(100_000);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Algoritmos de busca em grafos");
  for (const text of ["Visita em largura", "Visita em profundidade", "Busca de caminhos"]) pdf.addPage([440, 600]).drawText(text, { x: 40, y: 520 });
  await page.goto("/importar");
  await page.getByLabel("Selecionar arquivos do dispositivo").setInputFiles({ name: "R$ 10.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByRole("button", { name: "Importar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Extração concluída" })).toBeVisible({ timeout: 20_000 });
  const [material] = await readIndexedDBStore<{ id: string; studyId: string }>(page, "documents");
  await page.goto(`/estudo?tema=${material.studyId}&arquivo=${material.id}`);
  await expect(page.getByLabel("Página atual do PDF")).toContainText("Página 1 de 3", { timeout: 20_000 });
  await page.getByLabel("Ir à página").fill("2");
  await page.getByLabel("Ir à página").press("Enter");
  await page.getByRole("button", { name: "Marcar página", exact: true }).click();
  await page.getByLabel("Rótulo do marcador").fill("Caiu na prova");
  await page.getByRole("button", { name: "Girar 0°" }).click();
  await page.getByRole("button", { name: "Leitura contínua" }).click();
  await page.getByLabel("Conforto de leitura").selectOption("warm");
  await expect(page.locator("[data-sheet]")).toHaveCount(3);
  await page.reload();
  await expect(page.getByLabel("Rótulo do marcador")).toHaveValue("Caiu na prova");
  await expect(page.getByLabel("Conforto de leitura")).toHaveValue("warm");
  await expect(page.getByRole("button", { name: "Girar 90°" })).toBeVisible();
  await page.getByRole("button", { name: "Recortar", exact: true }).click();
  const layer = page.getByRole("group", { name: "Área de recorte" });
  await layer.scrollIntoViewIfNeeded();
  await expect(layer.locator("..").locator("canvas")).toBeVisible();
  const box = (await layer.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 75, { steps: 5 });
  await page.mouse.up();
  await page.getByLabel("Resposta do flashcard com recorte").fill("Busca em profundidade");
  await page.getByRole("button", { name: "Anexar ao flashcard" }).click();
  await expect(page.getByText("Recorte anexado ao novo flashcard.")).toBeVisible();
  const [card] = await readIndexedDBStore<{ image: string; sourcePage: number }>(page, "flashcards");
  expect(card.image).toMatch(/^data:image\/webp/);
  expect(card.sourcePage).toBe(2);
});
