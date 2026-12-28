import {expect,test} from "@playwright/test";
import {defaults,flagsFrom,previewGateway,resolveAccess} from "../src/features/product/contract";
import {readFileSync} from "node:fs";

test("grace period, teste Pro e flags são explícitos", async () => {
  expect(resolveAccess({plan:"team",grace_until:"2027-01-01"},Date.parse("2026-12-20"))).toBe("team");
  expect(resolveAccess({plan:"pro",paid_until:"2025-01-01"},Date.parse("2026-12-20"))).toBe("free");
  expect(resolveAccess({plan:"free",trial_until:"2027-01-01"},Date.parse("2026-12-20"))).toBe("pro");
  expect(flagsFrom({STUDYAI_FLAG_REWARDED_ADS:"true"},[{name:"rewarded_ads",enabled:false}]).rewarded_ads).toBe(false);
  await expect(previewGateway.checkout("demo",{provider:"pix",offer:"intensive-7"})).rejects.toThrow("sem cobrança");
  const up = readFileSync("migrations/0019_product_access.sql","utf8");
  expect(up).not.toMatch(/DROP|TRUNCATE/);
  for (const name of ["product_flags","product_access","product_activity"]) expect(readFileSync("migrations/0019_product_access.rollback.sql","utf8")).toContain("DROP TABLE IF EXISTS "+name);
});
test("admin e gravação são protegidos para visitantes", async ({request}) => {
  expect((await request.get("/api/product?admin")).status()).toBe(401);
  expect((await request.post("/api/product",{data:{type:"flag",name:"pro_billing",enabled:true}})).status()).toBe(403);
  const body = await (await request.get("/api/product?public")).json();
  expect(body.plan).toBe("free");expect(body).not.toHaveProperty("plans");
  expect(await (await request.get("/admin")).text()).not.toContain("Atividade de 30 dias e uso de IA");
});
test("paywall contextual mantém os jogos livres e recompensa simulada",async ({page}) => {
  test.setTimeout(85000);
  await page.route("**/api/product?public",r => r.fulfill({json:{plan:"free",flags:{...defaults,rewarded_ads:true}}}));
  await page.goto("/arcade");
  await page.getByLabel("Conjunto de estudo").selectOption("sandbox");
  await page.getByLabel("Um par por linha").fill("A|Um\nB|Dois\nC|Três");
  await page.getByRole("button",{name:/Chefe da matéria/}).click();
  await expect(page.getByText("Chefe da matéria · Pro")).toBeVisible();
  await page.getByRole("button",{name:/Anúncio de demonstração/}).click();
  await expect(page.getByText(/8 vidas ·/)).toBeVisible();
  await page.getByRole("button",{name:/60s Blitz/}).click();
  await expect(page.getByRole("heading",{name:"60s Blitz"})).toBeVisible();
});
