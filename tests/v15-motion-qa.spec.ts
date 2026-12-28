import { expect, test, type Page } from "@playwright/test";
import { createRealStudy } from "./helpers/real-study";

const views = [
  [1440, 900],
  [390, 844],
  [320, 800],
] as const;

async function measureLayout(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(260);
  return page.evaluate(() => {
    const doc = document.documentElement;
    const actions = Array.from(
      document.querySelectorAll<HTMLElement>("button, a[href], [role=tab], input, select, textarea, summary"),
    );
    const covered: string[] = [];
    const zeroOpacity: string[] = [];
    const visible = actions.filter((a) => a.checkVisibility() && !a.closest("[inert],[aria-hidden=true]"));
    for (const action of visible) {
      const style = getComputedStyle(action);
      if (Number(style.opacity) === 0) {
        zeroOpacity.push((action.getAttribute("aria-label") || action.textContent || action.tagName).trim().slice(0, 40));
      }
      const box = action.getBoundingClientRect();
      if (box.width < 18 || box.height < 18 || style.visibility !== "visible") continue;
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (y < 0 || y >= innerHeight || x < 0 || x >= doc.clientWidth) continue;
      const front = document
        .elementFromPoint(x, y)
        ?.closest("button, a[href], [role=tab], input, select, textarea, summary");
      if (!front || action.contains(front) || front.contains(action)) continue;
      if (
        action.closest("main") &&
        front.closest(".mobile-navigation") &&
        !action.closest(".fixed,.sticky") &&
        box.bottom > innerHeight - 85
      ) {
        continue;
      }
      const label = (el: Element) => (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
      covered.push(`${label(action)} / ${label(front)}`);
    }
    return {
      overflow: doc.scrollWidth - Math.min(doc.clientWidth, Math.round(doc.getBoundingClientRect().width)),
      covered,
      zeroOpacity,
    };
  });
}

test("prefers-reduced-motion mantém todos os controles visíveis (opacity != 0) e sem travamento", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const studyId = await createRealStudy(page);
  for (const [url, ready] of [
    ["/", "Seu estudo hoje"],
    ["/biblioteca", "Biblioteca"],
    ["/arcade", "Arcade"],
    [`/estudo?tema=${studyId}`, "Estruturas de dados"],
    ["/configuracoes#skins", "Sépia Papel"],
  ] as const) {
    await page.goto(url);
    await expect(page.getByText(ready, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
    const { overflow, zeroOpacity } = await measureLayout(page);
    expect(overflow, url).toBeLessThanOrEqual(0);
    expect(zeroOpacity, url).toEqual([]);
  }
});

test("motion & game feel: Biblioteca pílulas, Flashcards 3D e Arcade combo/hit/shake", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/api/tutor/flashcards", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        cards: [
          { question: "O que é índice?", answer: "Posição do elemento no vetor", difficulty: "easy" },
          { question: "O que é pilha?", answer: "Estrutura LIFO", difficulty: "medium" },
        ],
      }),
    }),
  );
  const studyId = await createRealStudy(page);

  // Biblioteca: filtro em pílula + stagger
  await page.goto("/biblioteca");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Biblioteca");
  const favBtn = page.getByRole("button", { name: "Favoritos", exact: true });
  await favBtn.click();
  await expect(favBtn).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Todos", exact: true }).click();

  // Flashcards: flip 3D + avaliação + transição para o próximo cartão
  await page.goto(`/estudo?tema=${studyId}&aba=flashcards`);
  await page.getByRole("button", { name: "Criar flashcards" }).click();
  await expect(page.getByText("O que é índice?")).toBeVisible();
  await page.getByRole("button", { name: /Mostrar resposta/ }).click();
  await expect(page.getByText("Posição do elemento no vetor")).toBeVisible();
  await page.getByRole("button", { name: "Fácil (4)" }).click();
  await expect(page.getByText("O que é pilha?")).toBeVisible();

  // Arcade: entrada + partida rápida + feedback tátil
  await page.goto("/arcade");
  await page.getByRole("button", { name: /Blitz/ }).click();
  await expect(page.getByText(/combo 0/)).toBeVisible();
  const options = page.locator("section button.rounded-xl");
  await expect(options.first()).toBeVisible();
  await options.first().click();
  await expect(page.getByRole("status")).not.toBeEmpty();
});

for (const theme of ["light", "dark", "amoled"] as const) {
  test(`v15-motion-qa screenshots · ${theme}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const studyId = await createRealStudy(page);
    await page.evaluate((value) => localStorage.setItem("studyai-theme", value), theme);
    for (const [label, url, ready] of [
      ["inicio", "/", "Seu estudo hoje"],
      ["biblioteca", "/biblioteca", "Biblioteca"],
      ["arcade", "/arcade", "Conjunto de estudo"],
      ["estudo", `/estudo?tema=${studyId}`, "Estruturas de dados"],
      ["skins", "/configuracoes#skins", "Sépia Papel"],
    ] as const) {
      await page.goto(url);
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
      await expect(page.getByText(ready, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      for (const [width, height] of views) {
        await page.setViewportSize({ width, height });
        const { overflow, covered } = await measureLayout(page);
        expect.soft(overflow, `${theme} ${label} ${width}`).toBeLessThanOrEqual(0);
        expect.soft(covered, `${theme} ${label} ${width}`).toEqual([]);
        await page.screenshot({
          path: `test-results/v15-motion-qa/${width}x${height}/${theme}-${label}.png`,
        });
      }
    }
  });
}
