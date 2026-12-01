import { expect, test } from "@playwright/test";

test("ajuda contextual abre guia do Professor e volta ao índice por teclado", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/tutor?modo=professor");
  const trigger = page.getByRole("button", { name: "Abrir Central de Ajuda" });
  await trigger.press("Enter");
  const help = page.getByRole("dialog");
  const search = help.getByRole("textbox", { name: "Buscar nos guias" });
  await expect(search).toBeFocused();
  await help.getByRole("region", { name: "Nesta tela" }).getByRole("button", { name: /aula com o Professor/ }).press("Enter");
  await expect(help.getByRole("heading", { name: /aula com o Professor/ })).toBeFocused();
  await help.getByRole("button", { name: "Voltar aos guias" }).click();
  await expect(search).toBeFocused();
  await search.fill(" instrução inexistente  ");
  await expect(help.getByRole("status")).toContainText("Nenhum guia encontrado");
  await help.getByRole("button", { name: "Limpar busca" }).press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(help).toBeVisible();
  expect(await help.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect((await help.boundingBox())?.x).toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath("ajuda-contextual-mobile.png") });
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("primeira entrada offline ativa preferências locais sem recarregar", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("mm2d-fresh-visitor")) {
      localStorage.removeItem("studyai:offline-session");
      sessionStorage.setItem("mm2d-fresh-visitor", "ready");
    }
  });
  await page.goto("/?onboarding=1");
  await page.getByRole("button", { name: "Continuar offline" }).click();
  const tour = page.getByRole("dialog", { name: "Bem-vindo ao StudyAI" });
  await expect(tour).toBeVisible();
  await tour.getByRole("button", { name: "Ir para o primeiro estudo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Concluir" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const completed = await page.evaluate(() => JSON.parse(localStorage.getItem("studyai:experience-settings:offline-session") ?? "{}").onboardingCompleted);
  expect(completed).toBe(true);
  await page.goto("/configuracoes");
  await page.getByRole("button", { name: "Rever tour e dicas" }).click();
  await expect(tour).toBeVisible();
});

test("Ctrl+K encontra um guia pelo texto e transfere o foco ao artigo", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Pesquisar no workspace" }).press("Control+k");
  await page.getByRole("textbox", { name: "Pesquisar páginas" }).fill("lancamento obliquo");
  await page.getByRole("button", { name: /Praticar no Laboratório/ }).press("Enter");
  const article = page.getByRole("dialog", { name: "Praticar no Laboratório" });
  await expect(article.getByRole("heading", { name: "Praticar no Laboratório" })).toBeFocused();
  await article.getByRole("button", { name: "Abrir no StudyAI" }).click();
  await expect(page).toHaveURL(/\/lab$/);
  await expect(page.getByRole("heading", { name: "Laboratório" })).toBeVisible();
});

test("adiar descarta edições; Ajuda reabre o onboarding e permite iniciar pela Academy", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/?onboarding=1");
  const tour = page.getByRole("dialog");
  await expect(tour.getByRole("heading", { name: "Bem-vindo ao StudyAI" })).toBeFocused();
  await tour.getByRole("button", { name: "Continuar" }).click();
  await tour.getByRole("button", { name: "Modo Avançado" }).click();
  await expect(tour.getByRole("button", { name: "Modo Avançado" })).toHaveAttribute("aria-pressed", "true");
  await tour.getByRole("button", { name: "Agora não" }).click();
  await expect(tour).toBeHidden();
  await expect(page).toHaveURL("/");
  await expect(page.locator("html")).toHaveAttribute("data-experience-mode", "simple");

  await page.getByRole("button", { name: "Abrir Central de Ajuda" }).click();
  await page.getByRole("button", { name: "Rever primeiros passos" }).click();
  await expect(tour.getByRole("heading", { name: "Bem-vindo ao StudyAI" })).toBeFocused();
  await tour.getByRole("button", { name: "Ir para o primeiro estudo" }).click();
  await expect(tour.getByRole("heading", { name: "Comece seu primeiro estudo" })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("primeiro-estudo-mobile.png") });
  await tour.getByRole("button", { name: "Abrir Academy" }).click();
  await expect(page).toHaveURL(/\/academy$/);
  await expect(tour).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Academy", exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).some((key) =>
    key.startsWith("studyai:experience-settings:") && JSON.parse(localStorage.getItem(key) ?? "{}").onboardingCompleted === true,
  ))).toBe(true);
});

test("onboarding autenticado mantém AMOLED local e outras preferências do perfil", async ({ page }) => {
  const id = "mm2d-account-fixture";
  await page.route("**/auth/session", (route) => route.fulfill({ json: {
    user: { id, email: "mm2d@example.com", emailVerified: true },
    sessionId: "mm2d-session-fixture", devices: [], database: "memory", csrfToken: "mm2d-csrf-fixture",
  } }));
  await page.route("**/profile", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { profile: { preferences: { keep: "fixture" } } } });
    return route.fulfill({ json: { profile: {} } });
  });
  await page.goto("/?onboarding=1");
  const tour = page.getByRole("dialog");
  for (let index = 0; index < 4; index += 1) {
    await tour.getByRole("button", { name: "Continuar" }).click();
  }
  await tour.getByLabel("Tema inicial").selectOption("amoled");
  await tour.getByRole("button", { name: "Continuar" }).click();
  const [patch] = await Promise.all([
    page.waitForRequest((request) => request.url().endsWith("/profile") && request.method() === "PATCH"),
    tour.getByRole("button", { name: "Concluir" }).click(),
  ]);
  expect(patch.headers()["x-studyai-session-user"]).toBe(id);
  expect(patch.postDataJSON()).toMatchObject({ preferences: { keep: "fixture", experienceMode: "simple" } });
  expect(patch.postDataJSON()).not.toHaveProperty("theme");
  await expect(tour).toBeHidden();
  await expect(page.locator("html")).toHaveClass(/amoled/);
});
