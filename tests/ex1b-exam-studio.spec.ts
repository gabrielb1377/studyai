import { expect, test, type Page } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-fixture-2026!";
test.skip(process.env.EX1B_PG_FIXTURE !== "1", "Requer runner EX-1 com PostgreSQL descartável.");

async function seedAccount(label: string) {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      !/^\/studyai_(ex1b_[a-z0-9_]+|mm2e_ci)$/.test(url.pathname)) {
    throw new Error("Use um banco descartável em loopback para as fixtures do Exam Studio.");
  }
  const pool = new Pool({ connectionString: url.toString(), ssl: false });
  const id = `ex1b-${label.toLowerCase()}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [id, email, hash]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Autor ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function loginBrowser(page: Page, email: string) {
  const headers = testClientHeaders(`ex1b:${email}`);
  await page.context().setExtraHTTPHeaders(headers);
  const res = await page.request.post("/auth/login", {
    headers,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "Chromium EX-1B" },
  });
  expect(res.ok(), `login failed (${res.status()}): ${await res.text()}`).toBe(true);
}

test("EX-1B.1 e EX-1B.2: rotas, banco de questões, formatos, aprovação e preservação da Semana de Prova", async ({ page }) => {
  const userA = await seedAccount("bank");
  await loginBrowser(page, userA.email);

  // Semana de Prova preservada e com link para Exam Studio
  await page.goto("/provas");
  await expect(page.getByRole("heading", { name: "Modo Semana de Prova" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Exam Studio" })).toBeVisible();

  await Promise.all([
    page.waitForURL("**/provas/studio"),
    page.getByRole("link", { name: "Exam Studio" }).click(),
  ]);
  await expect(page.getByRole("heading", { name: "Provas do Exam Studio" })).toBeVisible();

  // Banco de questões: criar questão discursiva com rubrica e justificativa complementar
  await Promise.all([
    page.waitForURL("**/provas/studio/questoes"),
    page.getByRole("navigation", { name: "Navegação do Exam Studio" }).getByRole("link", { name: "Banco de questões" }).click(),
  ]);
  await expect(page.getByRole("heading", { name: "Banco de questões" })).toBeVisible();

  await page.getByRole("button", { name: "Nova questão" }).first().click();
  await page.getByLabel("Formato").selectOption("essay");
  await page.getByLabel("Título").fill("Derivada por definição");
  await page.getByLabel("Disciplina").fill("Cálculo");
  await page.getByLabel("Pontuação (unidades · 1 pt)").fill("200");
  await page.getByLabel("Enunciado (suporta Markdown e fórmulas KaTeX)").fill("Calcule a derivada de $f(x)=x^2$ pela definição.");
  await page.getByLabel("Resposta de referência (privada)").fill("SEGREDO_REFERENCIA_ESSAY");
  await page.getByLabel("Descrição do critério 1").fill("SEGREDO_CRITERIO_ESSAY");
  await page.getByLabel("Unidades do critério 1").fill("200");
  await page.getByRole("button", { name: "Salvar questão" }).click();

  await expect(page.getByText("Derivada por definição", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Aprovar" }).first().click();
  await expect(page.getByText("Aprovada", { exact: true })).toBeVisible();

  // Criar segunda questão (Verdadeiro ou falso)
  await page.getByRole("button", { name: "Nova questão" }).first().click();
  await page.getByLabel("Formato").selectOption("true_false");
  await page.getByLabel("Título").fill("Identidade trigonométrica");
  await page.getByLabel("Disciplina").fill("Matemática");
  await page.getByLabel("Enunciado (suporta Markdown e fórmulas KaTeX)").fill("$\\sin^2 x + \\cos^2 x = 1$ é válida para todo real.");
  await page.getByRole("button", { name: "Salvar questão" }).click();

  await expect(page.getByText("Identidade trigonométrica", { exact: true })).toBeVisible();
  await page.getByLabel("Filtrar por formato").selectOption("true_false");
  await expect(page.getByText("Identidade trigonométrica", { exact: true })).toBeVisible();
  await expect(page.getByText("Derivada por definição", { exact: true })).toHaveCount(0);
});

test("EX-1B.3 e EX-1B.4: editor visual, reordenação por teclado, conflito 409 em duas abas, prévia segura e IDOR", async ({ browser }) => {
  const userA = await seedAccount("editor");
  const userB = await seedAccount("idor");
  const ctxA1 = await browser.newContext();
  const ctxA2 = await browser.newContext();
  const ctxB = await browser.newContext();

  try {
    const page1 = await ctxA1.newPage();
    const page2 = await ctxA2.newPage();
    const pageB = await ctxB.newPage();
    await loginBrowser(page1, userA.email);
    await loginBrowser(page2, userA.email);
    await loginBrowser(pageB, userB.email);

    // Semeia 2 questões aprovadas para o editor
    const qIds: string[] = [];
    await page1.goto("/provas/studio/questoes");
    for (const [idx, title] of ["Questão Alpha", "Questão Beta"].entries()) {
      await page1.getByRole("button", { name: "Nova questão" }).first().click();
      await page1.getByLabel("Formato").selectOption("essay");
      await page1.getByLabel("Título").fill(title);
      await page1.getByLabel("Disciplina").fill("Física");
      await page1.getByLabel("Enunciado (suporta Markdown e fórmulas KaTeX)").fill(`Enunciado público ${title}`);
      await page1.getByLabel("Resposta de referência (privada)").fill(`SEGREDO_GABARITO_${idx}`);
      await page1.getByLabel("Descrição do critério 1").fill(`SEGREDO_RUBRICA_${idx}`);
      await page1.getByLabel("Explicação privada").or(page1.getByLabel("Comentário / explicação do gabarito (privado)")).fill(`SEGREDO_EXPLICACAO_${idx}`);
      await page1.getByRole("button", { name: "Salvar questão" }).click();
      await expect(page1.getByText(title)).toBeVisible();
      await page1.getByRole("button", { name: "Aprovar" }).first().click();
      await expect(page1.getByText("Aprovada").first()).toBeVisible();
      qIds.push(title);
    }

    // Cria prova em /provas/studio
    await page1.goto("/provas/studio");
    await page1.getByRole("button", { name: "Nova prova" }).click();
    await page1.getByLabel("Título da prova").fill("Prova P1 de Física");
    await page1.getByLabel("Instruções aos participantes").fill("Leia com atenção.");
    await page1.getByRole("button", { name: "Criar prova" }).click();
    await expect(page1.getByRole("link", { name: "Prova P1 de Física" })).toBeVisible();

    await page1.getByRole("link", { name: "Prova P1 de Física" }).click();
    await expect(page1.getByRole("heading", { name: "Editor visual de prova" })).toBeVisible();
    const examUrl = page1.url();
    const examId = examUrl.split("/").pop()!;

    // Insere 2 questões do banco
    for (let i = 0; i < 2; i++) {
      await page1.getByRole("button", { name: "Inserir do banco" }).click();
      await page1.getByRole("button", { name: "Inserir na prova" }).nth(i).click();
    }
    await expect(page1.getByText("2 questões")).toBeVisible();

    // Reordena por teclado (botão acessível)
    const moveUp = page1.getByRole("button", { name: "Mover questão 2 para cima" });
    await moveUp.focus();
    await expect(moveUp).toBeFocused();
    await moveUp.press("Enter");
    await page1.getByRole("button", { name: "Salvar" }).click();
    await expect(page1.getByText("Alterações salvas na revisão 2.")).toBeVisible();

    // Abre segunda aba na mesma prova e salva atualização (rev. 3)
    await page2.goto(examUrl);
    await expect(page2.getByLabel("Título da prova")).toHaveValue("Prova P1 de Física");
    await page2.getByLabel("Título da prova").fill("Prova P1 Atualizada na Aba 2");
    await page2.getByRole("button", { name: "Salvar" }).click();
    await expect(page2.getByText("Alterações salvas na revisão 3.")).toBeVisible();

    // Aba 1 tenta salvar com revisão obsoleta -> 409 REVISION_CONFLICT sem sobrescrita silenciosa
    await page1.getByLabel("Título da prova").fill("Prova P1 Edição Local Aba 1");
    await page1.getByRole("button", { name: "Salvar" }).click();
    await expect(page1.getByRole("alert").filter({ hasText: "Conflito de revisão detectado" })).toBeVisible();
    await expect(page1.getByLabel("Título da prova")).toHaveValue("Prova P1 Edição Local Aba 1");
    await page1.getByRole("button", { name: "Reenviar minha edição sobre rev. 3" }).click();
    await expect(page1.getByText("Alterações salvas na revisão 4.")).toBeVisible();

    // Prévia do participante: zero vazamento de gabarito, referência ou critérios privados
    await page1.getByRole("tab", { name: "Prévia do participante" }).click();
    await expect(page1.getByText("Modo prévia do participante")).toBeVisible();
    await expect(page1.getByText("Enunciado público Questão Alpha")).toBeVisible();
    const html = await page1.content();
    expect(html).not.toContain("SEGREDO_GABARITO_");
    expect(html).not.toContain("SEGREDO_RUBRICA_");
    expect(html).not.toContain("SEGREDO_EXPLICACAO_");

    // IDOR: conta B não acessa a prova de A
    await pageB.goto(examUrl);
    await expect(pageB.getByRole("alert").filter({ hasText: "Recurso não encontrado" })).toBeVisible();
    expect((await pageB.request.get(`/api/exam-studio/exams/${examId}`, { headers: { "x-studyai-session-user": userB.id } })).status()).toBe(404);

    await page1.getByRole("tab", { name: "Autoria" }).click();
    let releaseSave!: () => void;
    const saveHeld = new Promise<void>((resolve) => { releaseSave = resolve; });
    const examApi = `**/api/exam-studio/exams/${examId}`;
    await page1.route(`${examApi}/preview`, (route) => route.abort());
    await page1.route(examApi, async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      const saved = await route.fetch();
      await saveHeld;
      await route.fulfill({ response: saved });
    });
    try {
      const title = page1.getByLabel("Título da prova");
      await title.fill("Revisão enviada");
      const started = page1.waitForRequest((request) => request.method() === "PATCH" && request.url().endsWith(examId));
      await page1.getByRole("button", { name: "Salvar" }).click();
      await started;
      await title.fill("Edição feita durante o salvamento");
      releaseSave();
      await expect(page1.getByText("Alterações salvas na revisão 5.")).toBeVisible();
      await expect(title).toHaveValue("Edição feita durante o salvamento");
      const persisted = await page2.request.get(`/api/exam-studio/exams/${examId}`, { headers: { "x-studyai-session-user": userA.id } });
      expect(persisted.ok()).toBe(true);
      expect(await persisted.json()).toMatchObject({ revision: 5, draft: { title: "Revisão enviada" } });
    } finally {
      releaseSave();
    }
  } finally {
    await Promise.all([ctxA1.close(), ctxA2.close(), ctxB.close()]);
  }
});

test("EX-1B.5: isolamento A→B→A, responsividade 320..1280px, temas light/dark/amoled e reduced motion", async ({ page }, testInfo) => {
  const userA = await seedAccount("isoA");
  const userB = await seedAccount("isoB");
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await loginBrowser(page, userA.email);
  await page.goto("/provas/studio");
  await page.getByRole("button", { name: "Nova prova" }).click();
  await page.getByLabel("Título da prova").fill("Prova Privada Alfa");
  await page.getByRole("button", { name: "Criar prova" }).click();
  await expect(page.getByRole("link", { name: "Prova Privada Alfa" })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  // Troca A -> B
  const csrf = (await page.context().cookies()).find((c) => c.name === "studyai_csrf")?.value ?? "";
  expect((await page.request.post("/auth/logout", { headers: { "x-csrf-token": csrf } })).ok()).toBe(true);
  await loginBrowser(page, userB.email);
  await page.goto("/provas/studio");
  await expect(page.getByText("Nenhuma prova criada")).toBeVisible();
  await expect(page.getByText("Prova Privada Alfa")).toHaveCount(0);

  // Troca B -> A
  const csrfB = (await page.context().cookies()).find((c) => c.name === "studyai_csrf")?.value ?? "";
  expect((await page.request.post("/auth/logout", { headers: { "x-csrf-token": csrfB } })).ok()).toBe(true);
  await loginBrowser(page, userA.email);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const checks: Array<{ width: number; height: number; theme: "light" | "dark" | "amoled"; route: string }> = [
    { width: 320, height: 812, theme: "light", route: "/provas/studio" },
    { width: 360, height: 800, theme: "dark", route: "/provas/studio/questoes" },
    { width: 390, height: 844, theme: "amoled", route: "/provas/studio" },
    { width: 768, height: 1024, theme: "dark", route: "/provas/studio/questoes" },
    { width: 1280, height: 800, theme: "light", route: "/provas/studio" },
  ];

  for (const item of checks) {
    await page.setViewportSize({ width: item.width, height: item.height });
    await page.evaluate((t) => localStorage.setItem("studyai-theme", t), item.theme);
    await page.goto(item.route);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${item.theme}\\b`));
    if (item.route.endsWith("/questoes")) {
      await expect(page.getByRole("heading", { name: "Nenhuma questão encontrada" })).toBeVisible();
    } else {
      await expect(page.getByRole("link", { name: "Prova Privada Alfa" })).toBeVisible();
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `Overflow em ${item.route} @ ${item.width}px (${item.theme})`).toBe(false);
    if (item.width === 360 || item.width === 1280) {
      await page.screenshot({ path: testInfo.outputPath(`ex1b-${item.width}-${item.theme}.png`) });
    }
  }
  const cachedPaths = await page.evaluate(async () => {
    const entries = await Promise.all((await caches.keys()).map(async (key) => (await caches.open(key)).keys()));
    return entries.flat().map((entry) => new URL(entry.url).pathname);
  });
  expect(cachedPaths.some((path) => path.startsWith("/provas/studio") || path.startsWith("/api/exam-studio"))).toBe(false);
  expect(pageErrors).toEqual([]);
});

test("EX-1B descarta uma resposta de autoria concluída após a troca de sessão", async ({ page }) => {
  const ownerA = await seedAccount("late-a");
  const ownerB = await seedAccount("late-b");
  await loginBrowser(page, ownerA.email);
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "studyai_csrf")?.value ?? "";
  const endpoint = "/api/exam-studio/exams";
  const created = await page.request.post(endpoint, {
    headers: { "x-csrf-token": csrf, "x-studyai-session-user": ownerA.id },
    data: { idempotencyKey: randomUUID(), draft: { title: "Rascunho atrasado da conta A", instructions: "", items: [] } },
  });
  expect(created.status()).toBe(201);

  let ready!: () => void;
  let release!: () => void;
  let finished!: () => void;
  const captured = new Promise<void>((resolve) => { ready = resolve; });
  const held = new Promise<void>((resolve) => { release = resolve; });
  const settled = new Promise<void>((resolve) => { finished = resolve; });
  await page.route((url) => url.pathname === endpoint, async (route) => {
    if (route.request().headers()["x-studyai-session-user"] !== ownerA.id) return route.continue();
    const response = await route.fetch();
    expect(await response.json()).toMatchObject({ items: [{ title: "Rascunho atrasado da conta A" }] });
    ready();
    await held;
    try {
      await route.fulfill({ response });
    } finally {
      finished();
    }
  });
  try {
    await page.goto("/provas/studio");
    await captured;
    expect((await page.request.post("/auth/logout", { headers: { "x-csrf-token": csrf } })).ok()).toBe(true);
    await loginBrowser(page, ownerB.email);
    const otherTab = await page.context().newPage();
    try {
      await otherTab.goto("/api/health/live");
      await otherTab.evaluate(() => localStorage.setItem("studyai:session-change", crypto.randomUUID()));
      await expect(page.getByText("Nenhuma prova criada")).toBeVisible();
      release();
      await settled;
      await expect(page.getByText("Rascunho atrasado da conta A")).toHaveCount(0);
    } finally {
      await otherTab.close();
    }
  } finally {
    release();
  }
});
