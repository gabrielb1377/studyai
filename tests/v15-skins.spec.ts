import { expect, test } from "@playwright/test";
import { contrast, defaultSkin, palette, parseSkin, presets } from "../src/features/settings/skin";

test("presets têm contraste AA em todas as superfícies", () => {
  expect(contrast("#000000", "#ffffff")).toBe(21);
  for (const p of [...presets, defaultSkin]) {
    const result = palette(parseSkin(JSON.parse(JSON.stringify(p))));
    expect(result.ratio, p.name).toBeGreaterThanOrEqual(4.5);
    expect(contrast(result.vars["--action"], "#ffffff")).toBeGreaterThanOrEqual(4.5);
  }
});

test("somente tokens conhecidos e seguros podem entrar por JSON", () => {
  for (const css of ["--bg:url(https://example.com)", "--text:var(--bg)", "--font-body: url(x)", "--radius: 3em", "--x: #ffffff", "body{display:none}"]) {
    expect(() => parseSkin({ ...defaultSkin, css })).toThrow();
  }
  expect(palette({ ...defaultSkin, css: "--surface-2:#4338ca" }).valid).toBe(false);
  expect(palette({ ...defaultSkin, css: "--font-body: reader; --radius: 20px" }).face).toBe("reader");
});

test("skin é persistente, bloqueia combinação ilegível e pode ser restaurada a 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/configuracoes#skins");
  const panel = page.getByRole("region", { name: "Skins" });
  await panel.getByRole("button", { name: "Sépia Papel" }).click();
  const apply = panel.getByRole("button", { name: "Aplicar skin" });
  await apply.click();
  await expect(page.locator("html")).toHaveAttribute("data-skin","custom");
  await page.reload();
  await expect(panel.getByRole("button", { name: "Sépia Papel" })).toHaveAttribute("aria-pressed","true");
  await panel.getByText("Código e variáveis").click();
  await panel.getByLabel("Variáveis CSS").fill("--accent: #f6eedb;");
  await expect(apply).toBeDisabled();
  await expect(panel.getByRole("alert")).toContainText("4,5:1");
  await panel.getByLabel("Variáveis CSS").fill("--bg: url(x)");
  await expect(apply).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await panel.getByRole("button", { name: "Restaurar tema" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-skin","custom");
});
