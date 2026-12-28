import { expect, test } from "@playwright/test";

test("modo local abre Provas com a sondagem de sessão sem resposta", async ({ page }) => {
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/auth/session", async route => {
    await stalled;
    await route.abort();
  });
  const pending = page.waitForRequest(request => request.url().endsWith("/auth/session"));
  try {
    await page.goto("/provas", {waitUntil:"domcontentloaded"});
    await pending;
    await expect(page.getByText("Simulado realista", {exact:true})).toBeVisible({timeout:8000});
    await expect(page.getByText("Preparando seu espaço de estudos…")).toHaveCount(0);
  } finally {
    release();
  }
});
