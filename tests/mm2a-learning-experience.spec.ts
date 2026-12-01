import { expect, test } from "@playwright/test";

test("Laboratório explora trajetória por teclado no desktop e sem animação no mobile", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/lab");
  const disclosure = page.getByText("Simulação: lançamento oblíquo", { exact: true });
  await disclosure.focus();
  await page.keyboard.press("Enter");
  const plot = page.getByRole("img", { name: "Trajetória de um projétil" });
  await expect(plot).toBeVisible();
  await expect(page.getByText(/Alcance total: 40,77 m/)).toBeVisible();
  const time = page.getByRole("slider", { name: "Tempo do voo" });
  await page.getByRole("slider", { name: /Ângulo de lançamento/ }).press("ArrowRight");
  await expect(page.getByRole("slider", { name: "Ângulo de lançamento: 50°" })).toHaveValue("50");
  await expect(page.getByText(/Alcance total: 40,16 m/)).toBeVisible();
  await page.getByLabel("Velocidade").selectOption("0.5");
  await page.getByRole("button", { name: "Reproduzir" }).press("Enter");
  await expect(time).not.toHaveValue("0");
  await page.getByRole("button", { name: "Pausar" }).press("Enter");
  await expect(page.getByRole("button", { name: "Reproduzir" })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("simulacao-desktop-claro.png") });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => localStorage.setItem("studyai-theme", "dark"));
  await page.reload();
  await disclosure.press("Enter");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByText("Movimento reduzido ativo.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reproduzir" })).toHaveCount(0);
  await time.press("ArrowRight");
  await expect(time).toHaveValue("0.1");
  await expect(page.getByText(/Em 0,1 s: distância/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("simulacao-mobile-escuro.png") });
});

test("Tutor preserva as ramificações e apresenta alternativa textual sem executar diretivas", async ({ page }, testInfo) => {
  const diagram = [
    "flowchart TD",
    "A{Aprovado?} -->|Sim| B[Avançar]",
    "A -->|Não| C[Revisar]",
  ].join("\n");
  const unsupported = 'flowchart TD\nA[Etapa]\nclick A "https://example.invalid/"';
  const fence = "\x60\x60\x60";
  await page.route("**/api/tutor", (route) => route.fulfill({
    json: {
      model: "fixture",
      text: `A decisão tem dois caminhos.\n\n${fence}mermaid\n${diagram}\n${fence}\n\n${fence}mermaid\n${unsupported}\n${fence}`,
    },
  }));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/tutor");
  await page.getByRole("button", { name: "Nova conversa" }).first().click();
  await page.getByLabel("Mensagem para o Tutor IA").fill("Mostre os caminhos da decisão");
  await page.getByRole("button", { name: "Enviar" }).click();

  const conversation = page.getByRole("region", { name: "Conversa com o Tutor IA" });
  const graph = conversation.getByRole("img", { name: "Diagrama: Fluxograma" });
  await expect(graph).toHaveCount(1);
  await expect(conversation.getByText("Prévia indisponível.", { exact: false })).toBeVisible();
  await expect(conversation.locator('a[href^="https://example.invalid"]')).toHaveCount(0);
  const description = conversation.getByText("Descrição do fluxograma", { exact: true });
  const source = conversation.getByText("Código Mermaid", { exact: true }).last();
  for (const width of [320, 360, 375, 390, 768, 1280]) {
    await test.step(`Ler o fluxograma a ${width} px`, async () => {
      await page.setViewportSize({ width, height: 812 });
      await graph.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
      await expect(graph).toBeInViewport({ ratio: 0.5 });
      await expect(graph.getByText("Avançar", { exact: true })).toBeVisible();
      await expect(graph.getByText("Revisar", { exact: true })).toBeVisible();
      expect(await conversation.evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(160);
      if (width === 375) await graph.screenshot({ path: testInfo.outputPath("fluxograma-tutor-mobile.png") });
      await description.press("Enter");
      const branch = conversation.getByText("Aprovado? → Revisar (Não)");
      await expect(conversation.getByText("Aprovado? → Avançar (Sim)")).toBeVisible();
      await branch.scrollIntoViewIfNeeded();
      await expect(branch).toBeInViewport();
      await description.press("Enter");
      await source.press("Enter");
      const sourceText = conversation.getByText('click A "https://example.invalid/"', { exact: false });
      await sourceText.scrollIntoViewIfNeeded();
      await expect(sourceText).toBeInViewport();
      await source.press("Enter");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});
