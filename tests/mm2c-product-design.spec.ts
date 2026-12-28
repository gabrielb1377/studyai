import { expect, test } from "@playwright/test";

test("busca por teclado abre Professor, volta o foco e mantém links diretos", async ({ page }) => {
  await page.goto("/tutor");
  const trigger = page.getByRole("button", { name: "Pesquisar no workspace" });
  await trigger.focus();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Pesquisa Global" });
  const query = dialog.getByRole("textbox", { name: "Pesquisar páginas" });
  await expect(query).toBeFocused();
  await query.fill("  professor   aulas  ");
  const professor = dialog.getByRole("link", { name: /Professor Aulas guiadas/ });
  await expect(professor).toHaveAttribute("href", "/tutor?modo=professor");
  await query.press("ArrowDown");
  await expect(professor).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/tutor\?modo=professor$/);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Professor", exact: true })).toHaveAttribute("aria-pressed", "true");

  await trigger.focus();
  await page.keyboard.press("Control+k");
  await query.fill("configuracoes");
  await expect(dialog.getByRole("link", { name: /Configurações/ })).toHaveCount(1);
  await query.press("Escape");
  await expect(trigger).toBeFocused();

  await trigger.click();
  await query.fill("flashcards");
  await expect(dialog.getByRole("link", { name: /Flashcards/ })).toHaveAttribute("href", "/estudo?aba=flashcards");
  await query.fill("academy studio");
  await dialog.getByRole("link", { name: /Academy Studio/ }).click();
  await expect(page).toHaveURL(/\/academy\/studio$/);
  await expect(page.getByRole("heading", { name: "Editor visual de materiais" })).toBeVisible();
});

test("navegação mobile devolve foco e o Professor mantém ação e texto legíveis", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/tutor?modo=professor");
  const controls = page.getByRole("complementary", { name: "Controles do Professor" });
  const copy = controls.getByText("Use o material do estudo atual para começar uma aula guiada.");
  const action = controls.getByRole("button", { name: "Ensine-me este tema" });
  await expect(copy).toBeVisible();
  await expect(action).toBeVisible();
  const textRect = await copy.boundingBox();
  const actionRect = await action.boundingBox();
  expect(textRect?.width).toBeGreaterThanOrEqual(180);
  expect(actionRect?.y).toBeGreaterThanOrEqual((textRect?.y ?? 0) + (textRect?.height ?? 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const more = page.getByRole("button", { name: "Mais opções de navegação" });
  await more.click();
  const nav = page.getByRole("dialog", { name: "Menu de navegação" });
  await expect(nav.getByRole("group", { name: "Praticar e acompanhar" }).getByRole("link", { name: "Laboratório" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.press("Enter");
  await nav.getByRole("link", { name: "Configurações" }).click();
  await expect(page).toHaveURL(/\/configuracoes$/);
  const categories = page.getByRole("navigation", { name: "Categorias de configurações" });
  await expect(categories.getByRole("button", { name: "Segurança" })).toBeVisible();
  expect(await categories.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});
