import { expect, test } from "@playwright/test";
import { createRealStudy } from "./helpers/real-study";

test("navegação, pesquisa, tema persistido e acesso à importação", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Seu estudo hoje",
  );
  await page.getByRole("button", { name: "Pesquisar no workspace" }).click();
  await page
    .getByRole("textbox", { name: "Pesquisar páginas" })
    .fill("configuracoes");
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /Configurações/ })
    .click();
  await expect(page).toHaveURL(/configuracoes/);
  await page.getByRole("tab", { name: "Escuro" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page
    .getByRole("button", { name: "Alternar tema claro/escuro" })
    .click();
  await expect(page.locator("html")).toHaveClass(/\bamoled\b/);
  const studyId = await createRealStudy(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Continuar estudando" }).click();
  await expect(page).toHaveURL(new RegExp(`estudo\\?tema=${studyId}`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Estruturas de dados",
  );
  await page.goto("/biblioteca");
  await expect(
    page.getByRole("heading", { name: "Biblioteca", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

for (const width of [360, 390, 768, 1024, 1366, 1440, 2560]) {
  test(`rotas sem overflow horizontal em ${width}px`, async ({ page }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      "/",
      "/biblioteca",
      "/estudo",
      "/tutor",
      "/importar",
      "/organizar",
      "/configuracoes",
    ]) {
      await page.goto(path);
      // 1. Estado inicial acessível (título semântico visível)
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // 2. Conclusão real do carregamento/hidratação antes de validar conteúdo e overflow
      if (path === "/estudo") {
        await expect(
          page.locator('[data-study-workspace-state="empty"], [data-study-workspace-state="ready"]'),
        ).toBeVisible();
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nenhum estudo disponível");
      } else {
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      if (path === "/biblioteca") {
        await page.screenshot({
          path: `test-results/library-${width}.png`,
          fullPage: true,
        });
        if (width === 1440) {
          const toggle = page.getByRole("button", { name: "Alternar tema claro/escuro" });
          const root = page.locator("html");
          await expect(root).toHaveClass(/\blight\b/);
          await toggle.click();
          await expect(root).toHaveClass(/\bdark\b/);
          await page.screenshot({
            path: "test-results/library-dark.png",
            fullPage: true,
          });
          await toggle.click();
          await expect(root).toHaveClass(/\bamoled\b/);
          await toggle.click();
          await expect(root).toHaveClass(/\blight\b/);
        }
      }
      if (path === "/importar") {
        await page.screenshot({
          path: `test-results/import-${width}.png`,
          fullPage: true,
        });
      }
      if (path === "/organizar") {
        await page.screenshot({
          path: `test-results/organization-${width}.png`,
          fullPage: true,
        });
      }
    }
    if (width < 1024) {
      await page
        .getByRole("button", { name: "Abrir menu", exact: true })
        .click({ force: true });
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog
        .getByRole("link", { name: "Biblioteca", exact: true })
        .click();
      await expect(page).toHaveURL(/biblioteca/);
      await expect(dialog).not.toBeVisible();
    }
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Seu estudo hoje");
    if (width === 1440) await expect(page.locator("html")).toHaveClass(/\blight\b/);
    await page.screenshot({
      path: `test-results/dashboard-${width}.png`,
      fullPage: true,
    });
    if (width === 1440) {
      await page
        .getByRole("button", { name: "Alternar tema claro/escuro" })
        .click();
      await expect(page.locator("html")).toHaveClass(/dark/);
      await page.screenshot({
        path: "test-results/dashboard-dark.png",
        fullPage: true,
      });
    }
    expect(errors).toEqual([]);
  });
}

test("atalho de pesquisa e retorno do foco ao fechar", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Pesquisar no workspace" }).focus();
  await page.keyboard.press("Control+k");
  await expect(
    page.getByRole("textbox", { name: "Pesquisar páginas" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Pesquisar no workspace" }),
  ).toBeFocused();
});
