import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { feedbackFixtureAccounts as accounts, feedbackFixtureAdmin as adminId, feedbackFixturePassword as password } from "./helpers/mm2e-feedback-fixtures";

const endpoint = "/api/feedback/reports";
const local = process.env.MM2E_PG_FIXTURE === "1";
test.skip(!local, "Requer PostgreSQL descartável da MM-2E em loopback e o administrador sintético.");
test.beforeEach(({ baseURL }) => {
  expect(new URL(baseURL ?? "about:blank").origin).toBe(`http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? "3208"}`);
});

async function authenticate(request: APIRequestContext, email: string) {
  const response = await request.post("/auth/login", { data: {
    email, password, deviceId: crypto.randomUUID(), deviceName: "Chromium local",
  } });
  expect(response.status()).toBe(200);
  const session = await request.get("/auth/session");
  expect(session.ok()).toBe(true);
  const data = await session.json();
  return { "x-csrf-token": data.csrfToken, "x-studyai-session-user": data.user.id };
}

async function login(page: Page, email: string) {
  const headers = await authenticate(page.request, email);
  return { email, headers };
}

function report(title: string) {
  return { id: crypto.randomUUID(), title, category: "bug", description: "Descrição sintética do problema.", expected: "Resultado de teste." };
}

test("API limita acesso, protege histórico, registra atualização administrativa e permite retirada", async ({ browser }) => {
  const [a, b, admin, guest] = await Promise.all(Array.from({ length: 4 }, () => browser.newContext()));
  try {
    const aHeaders = await authenticate(a.request, accounts.apiA);
    const bHeaders = await authenticate(b.request, accounts.apiB);
    const staff = await authenticate(admin.request, accounts.admin);
    expect(staff["x-studyai-session-user"]).toBe(adminId);
    const first = report(`Problema Alfa ${crypto.randomUUID()}`);
    expect((await guest.request.get(endpoint)).status()).toBe(401);
    expect((await a.request.post(endpoint, { data: first })).status()).toBe(403);
    expect((await a.request.post(endpoint, { data: first, headers: { ...aHeaders, "x-studyai-session-user": bHeaders["x-studyai-session-user"] } })).status()).toBe(409);
    expect((await a.request.post(endpoint, { data: { ...first, description: "x".repeat(25000) }, headers: aHeaders })).status()).toBe(413);
    expect((await a.request.post(endpoint, { data: { ...first, title: "x" }, headers: aHeaders })).status()).toBe(400);
    const body = { ...first, path: "/estudo?segredo=fixture", userId: bHeaders["x-studyai-session-user"], browser: "metadado-extra", attachments: [{ name: "fixture.html" }] };
    const statuses = await Promise.all([
      a.request.post(endpoint, { data: body, headers: aHeaders }),
      a.request.post(endpoint, { data: body, headers: aHeaders }),
    ]);
    expect(statuses.map((response) => response.status()).sort()).toEqual([200, 201]);
    expect((await a.request.post(endpoint, { data: { ...first, title: "Mudança indevida no reenvio" }, headers: aHeaders })).status()).toBe(409);
    const lookup = `${endpoint}?id=${first.id}`;
    expect((await b.request.get(lookup)).status()).toBe(404);
    expect((await b.request.delete(lookup, { headers: bHeaders })).status()).toBe(404);
    expect((await b.request.post(endpoint, { data: body, headers: bHeaders })).status()).toBe(409);
    expect((await b.request.get(`${endpoint}?scope=admin`, { headers: { "x-admin": "true" } })).status()).toBe(403);
    const second = report("Relato para relacionar");
    expect((await admin.request.post(endpoint, { data: second, headers: staff })).status()).toBe(201);
    const update = { id: first.id, revision: 1, status: "review", priority: "high", privateNote: "Nota sintética privada", reply: "Resposta pública da equipe.", duplicateOf: second.id };
    expect((await b.request.patch(endpoint, { data: { ...update, admin: true }, headers: bHeaders })).status()).toBe(403);
    const revisions = await Promise.all([
      admin.request.patch(endpoint, { data: update, headers: staff }),
      admin.request.patch(endpoint, { data: update, headers: staff }),
    ]);
    expect(revisions.map((response) => response.status()).sort()).toEqual([200, 409]);
    expect((await admin.request.patch(endpoint, { data: update, headers: staff })).status()).toBe(409);
    const mine = await a.request.get(lookup);
    expect(mine.headers()["cache-control"]).toContain("no-store");
    const userReport = (await mine.json()).report;
    expect(userReport).toMatchObject({ status: "review", payload: { path: "" }, events: [{ reply: update.reply }] });
    expect(userReport.payload).not.toHaveProperty("browser");
    expect(userReport.payload).not.toHaveProperty("attachments");
    expect(userReport).not.toHaveProperty("priority");
    expect(userReport.events[0]).not.toHaveProperty("privateNote");
    expect(userReport.events[0]).not.toHaveProperty("duplicateOf");
    expect((await a.request.delete(lookup, { headers: aHeaders })).status()).toBe(404);
    const staffReport = (await (await admin.request.get(`${lookup}&scope=admin`)).json()).report;
    expect(staffReport.events).toHaveLength(1);
    expect(staffReport.events[0]).toMatchObject({ privateNote: update.privateNote, priority: "high", duplicateOf: second.id, previousStatus: "received" });
    const filtered = (await (await admin.request.get(`${endpoint}?scope=admin&q=${encodeURIComponent(first.title)}&status=review`)).json());
    expect(filtered.reports.map((item: { id: string }) => item.id)).toEqual([first.id]);
    expect(filtered.counts).toContainEqual(expect.objectContaining({ category: "bug", status: "review" }));
    const draft = report("Retirar relato");
    expect((await a.request.post(endpoint, { data: draft, headers: aHeaders })).status()).toBe(201);
    expect((await a.request.delete(`${endpoint}?id=${draft.id}`, { headers: aHeaders })).status()).toBe(200);
    expect((await a.request.get(`${endpoint}?id=${draft.id}`)).status()).toBe(404);
    let response;
    for (let index = 0; index < 8; index++) response = await a.request.post(endpoint, { data: report(`Relato sintético ${index}`), headers: aHeaders });
    expect(response?.status()).toBe(429);
    expect(response?.headers()["retry-after"]).toBeTruthy();
  } finally {
    await Promise.all([a.close(), b.close(), admin.close(), guest.close()]);
  }
});

test("formulário recupera falha, omite contexto por padrão e troca contas", async ({ page }, testInfo) => {
  const accountA = await login(page, accounts.browserA);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/feedback?categoria=ai&origem=professor&tela=/tutor");
  await expect(page.getByRole("heading", { name: "Central de Feedback" })).toBeVisible();
  await expect(page.getByText(/Origem: Professor/)).toBeVisible();
  const context = page.getByRole("checkbox", { name: /Incluir tela de origem/ });
  await expect(context).not.toBeChecked();
  await page.getByRole("button", { name: "Cancelar" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Meus relatos" })).toBeVisible();
  await page.getByRole("button", { name: "Novo relato" }).click();
  await page.getByLabel("Título").fill("Relato privado de Alfa");
  await page.getByRole("textbox", { name: "Comentário", exact: true }).fill("Trecho literal de teste <strong>sem HTML</strong>.");
  await page.getByLabel("Avaliação").selectOption("negative");
  await page.getByLabel("Motivo").selectOption("source");
  const storageNotice = page.getByRole("button", { name: "Fechar aviso" });
  if (await storageNotice.isVisible()) await storageNotice.click();
  await page.screenshot({ path: testInfo.outputPath("relato-mobile.png") });
  let attempts = 0;
  const ids: string[] = [];
  await page.route("**/api/feedback/reports", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const payload = route.request().postDataJSON();
    ids.push(payload.id);
    expect(payload).not.toHaveProperty("path");
    expect(payload).not.toHaveProperty("conversation");
    expect(payload).not.toHaveProperty("attachments");
    attempts += 1;
    if (attempts === 1) await route.abort("failed");
    else await route.continue();
  });
  await page.getByRole("button", { name: "Enviar relato" }).click();
  await expect(page.locator("form").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Título")).toHaveValue("Relato privado de Alfa");
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByText("Relato recebido.")).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(1);
  await page.getByRole("button", { name: /Relato privado de Alfa/ }).click();
  await expect(page.getByText("Trecho literal de teste <strong>sem HTML</strong>.")).toBeVisible();
  await expect(page.locator("article strong")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.unroute("**/api/feedback/reports");
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/feedback/reports", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await held;
    await route.fulfill({ status: 201, json: { ok: true } }).catch(() => undefined);
  });
  await page.getByRole("button", { name: "Novo relato" }).click();
  await page.getByLabel("Título").fill("Relato interrompido");
  await page.getByRole("textbox", { name: "Comentário", exact: true }).fill("Envio sintético aguardando resposta.");
  await Promise.all([
    page.waitForRequest((request) => request.url().endsWith(endpoint) && request.method() === "POST"),
    page.getByRole("button", { name: "Enviar relato" }).click(),
  ]);
  expect((await page.request.post("/auth/logout", { headers: accountA.headers })).ok()).toBe(true);
  const accountB = await login(page, accounts.browserB);
  await page.goto("/feedback");
  release();
  await expect(page.getByText("Nenhum relato para os filtros atuais.")).toBeVisible();
  await expect(page.getByText("Relato privado de Alfa")).toHaveCount(0);
  await expect(page.getByText("Relato recebido.")).toHaveCount(0);
  expect((await page.request.post("/auth/logout", { headers: accountB.headers })).ok()).toBe(true);
  await authenticate(page.request, accountA.email);
  await page.goto("/feedback");
  await expect(page.getByRole("button", { name: /Relato privado de Alfa/ })).toBeVisible();
});

test("administração em tema escuro registra atualização pela interface", async ({ page }, testInfo) => {
  const headers = await authenticate(page.request, accounts.admin);
  const input = report(`Relato administrativo ${crypto.randomUUID()}`);
  expect((await page.request.post(endpoint, { headers, data: input })).status()).toBe(201);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.addInitScript(() => localStorage.setItem("studyai-theme", "dark"));
  await page.goto("/feedback");
  await page.getByRole("button", { name: "Administração" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Administrar relatos" })).toBeVisible();
  const storageNotice = page.getByRole("button", { name: "Fechar aviso" });
  if (await storageNotice.isVisible()) await storageNotice.click();
  await page.getByLabel("Buscar por título").fill(input.title);
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(input.title) }).click();
  await page.getByRole("combobox", { name: /Status/ }).selectOption("planned");
  await page.getByLabel("Resposta visível ao usuário").fill("Resposta sintética.");
  await page.getByLabel("Nota privada").fill("Análise interna sintética.");
  await page.getByRole("button", { name: "Salvar atualização" }).click();
  await expect(page.getByText("Nota privada: Análise interna sintética.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: testInfo.outputPath("administracao-desktop.png") });
});
