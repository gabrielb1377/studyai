import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRealStudy } from "./helpers/real-study";
import { displayStudyTitle, isMeaningfulTitle } from "../src/features/study-generator/services/titleQuality";
import { flashcardsToAnkiCsv, summaryToMarkdown } from "../src/lib/study-export";
import type { Flashcard } from "../src/types/flashcard";

test("títulos monetários ou fragmentados caem para o nome do arquivo", () => {
  for (const noise of ["R$ 10", "B III", "R$ 1.000,00"]) {
    expect(isMeaningfulTitle(noise)).toBe(false);
    expect(displayStudyTitle(noise, "aula_de_redes.pdf")).toBe("aula de redes");
  }
  expect(displayStudyTitle("Grafos", "x.pdf")).toBe("Grafos");
  expect(displayStudyTitle("SQL", "x.pdf")).toBe("SQL");
});

test("exportações escapam fórmulas, aspas e geram front matter", () => {
  const cards = [{ question: "=1+1", answer: 'diz "oi"' }] as Flashcard[];
  expect(flashcardsToAnkiCsv(cards)).toBe(`"'=1+1","diz ""oi"""`);
  expect(summaryToMarkdown("Resumo: A", "corpo", "2026-12-21T10:00:00Z")).toContain('title: "Resumo: A"\nupdated: 2026-12-21');
});

test("contêiner migra o schema antes de subir o servidor", () => {
  expect(readFileSync("Dockerfile", "utf8")).toContain('CMD ["sh", "-c", "node scripts/db-migrate.mjs && exec node server.js"]');
});

test("Início, paleta, Estudo e Configurações expõem os novos fluxos", async ({ page }) => {
  test.setTimeout(150_000);
  const studyId = await createRealStudy(page);

  await page.goto("/");
  await expect(page.getByRole("progressbar", { name: "Progresso do tema em andamento" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Indicadores de hoje" }).getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("navigation", { name: "Ações rápidas" }).getByRole("link")).toHaveCount(3);

  await page.getByRole("button", { name: "Pesquisar no workspace" }).focus();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog");
  for (const name of ["Continuar último estudo", "Importar PDF", "Abrir SQL Lab", "Ir para revisão pendente"]) {
    await expect(palette.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await palette.getByRole("button", { name: /Alternar tema/ }).click();
  await expect(palette).toBeHidden();

  await page.goto(`/estudo?tema=${studyId}`);
  const tools = page.getByRole("tablist", { name: "Ferramentas do Workspace" });
  await tools.getByRole("tab", { name: "Resumos" }).click();
  await expect(tools.getByRole("tab", { name: "Resumos" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Pomodoro")).toHaveValue("off");

  await page.goto("/configuracoes");
  const diagnostics = page.getByRole("region", { name: "Diagnóstico do sistema" });
  await diagnostics.getByRole("button", { name: "Verificar agora" }).click();
  await expect(diagnostics.getByText("Schema", { exact: true })).toBeVisible();
});

test("trecho selecionado no leitor pode ser grifado e virar flashcard", async ({ page }) => {
  test.setTimeout(150_000);
  const studyId = await createRealStudy(page);
  await page.goto(`/estudo?tema=${studyId}&aba=material`);
  const text = page.locator("pre").first();
  await expect(text).toBeVisible();
  await text.selectText();
  const actions = page.getByRole("toolbar", { name: "Ações do trecho selecionado" });
  await actions.getByRole("button", { name: "Grifar" }).click();
  await expect(page.getByText("Trecho grifado neste dispositivo.")).toBeVisible();
  await text.selectText();
  await actions.getByRole("button", { name: "Criar flashcard" }).click();
  await expect(page.getByText("Flashcard criado.")).toBeVisible();
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 800 }]) {
  test(`sem overflow horizontal nos 3 temas em ${viewport.width}×${viewport.height}`, async ({ page }, info) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    const studyId = await createRealStudy(page);
    const routes = ["/", "/biblioteca", `/estudo?tema=${studyId}`, "/tutor", "/provas", "/provas/studio/importar", "/configuracoes"];
    for (const theme of ["light", "dark", "amoled"]) {
      await page.evaluate((value) => localStorage.setItem("studyai-theme", value), theme);
      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator("h1").first()).toBeVisible();
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
        await page.waitForTimeout(400);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect.soft(overflow, `${theme} ${route}`).toBeLessThanOrEqual(1);
        const name = `${theme}-${route.split("?")[0].replace(/\//g, "_") || "home"}.png`;
        await page.screenshot({ path: `test-results/v14-shots/${viewport.width}/${name}` });
      }
    }
    const help = await page.getByRole("button", { name: "Abrir Central de Ajuda" }).boundingBox();
    expect(Math.min(help!.width, help!.height)).toBeGreaterThanOrEqual(44);
    await info.attach("viewport", { body: `${viewport.width}x${viewport.height}` });
  });
}
