import { expect, test, type Browser, type Page } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX2A-UI-2026!";
const SECRET = "SEGREDO_EX2A_UI_GABARITO";

test.skip(process.env.EX2A_PG_FIXTURE !== "1", "Requer runner EX-2A com PostgreSQL descartável e Chromium.");

async function seedAccount(label: string) {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      !/^\/studyai_(ex1a_[a-z0-9_]+|mm2e_ci)$/.test(url.pathname)) {
    throw new Error("EX-2A E2E exige PostgreSQL descartável em loopback.");
  }
  const pool = new Pool({ connectionString: url.toString(), ssl: false });
  const id = `ex2a-ui-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [id, email, hash]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Pessoa ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function loginPage(page: Page, email: string) {
  const headers = testClientHeaders(`ex2a-ui:${email}`);
  await page.context().setExtraHTTPHeaders(headers);
  const res = await page.request.post("/auth/login", {
    headers, data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "Chromium EX-2A" },
  });
  expect(res.ok(), `login ${res.status()}: ${await res.text()}`).toBe(true);
  const session = (await (await page.request.get("/auth/session", { headers })).json()) as { csrfToken: string };
  return { headers, csrfToken: session.csrfToken };
}

async function openContext(browser: Browser, label: string) {
  const account = await seedAccount(label);
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const auth = await loginPage(page, account.email);
  return { account, context, page, auth, errors };
}

async function expectNoOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `overflow ${label}`).toBeLessThanOrEqual(0);
}

test("EX-2A UI: fluxo guiado do organizador, convite, participante, revogação, teclado, temas, reduced-motion e A→B→A", async ({ browser }) => {
  const org = await openContext(browser, "org");
  const guest = await openContext(browser, "guest");
  const { page } = org;

  try {
    const write = { ...org.auth.headers, "x-studyai-session-user": org.account.id, "x-csrf-token": org.auth.csrfToken };
    const q = await page.request.post("/api/exam-studio/questions", {
      headers: write,
      data: {
        idempotencyKey: `q-${randomUUID()}`,
        draft: {
          kind: "true_false", title: "Questão UI", discipline: "Física", topics: ["MRU"], tags: ["ex2a"], difficulty: "easy",
          style: "college", maxUnits: 100, prompt: "No MRU a aceleração é nula.", assets: [], provenance: { kind: "manual" },
          fields: {}, correction: { correct: true, explanation: SECRET },
        },
      },
    });
    const question = (await q.json()) as { id: string; revision: number };
    const approved = (await (await page.request.post(`/api/exam-studio/questions/${question.id}/versions`, {
      headers: write, data: { expectedRevision: question.revision, idempotencyKey: `ap-${randomUUID()}` },
    })).json()) as { id: string };
    const exam = (await (await page.request.post("/api/exam-studio/exams", {
      headers: write, data: { idempotencyKey: `e-${randomUUID()}`, draft: { title: "Prova UI EX-2A", instructions: "Sem consulta.", items: [] } },
    })).json()) as { id: string; revision: number };
    const saved = (await (await page.request.patch(`/api/exam-studio/exams/${exam.id}`, {
      headers: write,
      data: { expectedRevision: exam.revision, title: "Prova UI EX-2A", instructions: "Sem consulta.", items: [{ id: "item-1", questionVersionId: approved.id, maxUnits: 100 }] },
    })).json()) as { revision: number };
    const pub = await page.request.post(`/api/exam-studio/exams/${exam.id}/publish`, {
      headers: write, data: { expectedRevision: saved.revision, idempotencyKey: `pub-${randomUUID()}`, approved: true },
    });
    expect(pub.status()).toBe(201);

    // Confirma a lista real do organizador antes de testar sua apresentação.
    const initialList = await page.request.get("/api/exam-studio/applications?scope=organizer&limit=50", {
      headers: {...org.auth.headers, "x-studyai-session-user": org.account.id},
    });
    expect(initialList.status()).toBe(200);
    expect((await initialList.json() as {items: unknown[]}).items).toHaveLength(0);

    // 1. Estado vazio útil e abertura do assistente.
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto("/provas/studio/aplicacoes");
    await expect(page.locator("main#conteudo")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Nenhuma aplicação encontrada")).toBeVisible();

    // 2. Fluxo guiado: seleção → regras → revisão → confirmação.
    await page.getByRole("button", { name: "Nova aplicação" }).first().click();
    await expect(page.getByRole("heading", { name: "Criar aplicação a partir de prova publicada" })).toBeVisible();
    await expect(page.getByLabel("Prova publicada")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Configurar aplicação" }).click();
    const nameInput = page.getByLabel("Nome da aplicação");
    await nameInput.fill("Simulado UI — Turma A");
    // Digitar não pode recarregar o catálogo nem desmontar o formulário.
    await expect(nameInput).toHaveValue("Simulado UI — Turma A");
    await expect(nameInput).toBeFocused();
    await page.getByLabel("Tentativas permitidas (1–10)").fill("2");
    await page.getByRole("button", { name: "Revisar configurações" }).click();
    await expect(page.getByText("Simulado UI — Turma A").first()).toBeVisible();
    await page.getByRole("button", { name: "Confirmar criação" }).click();
    await expect(page).toHaveURL(/\/provas\/studio\/aplicacoes\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Simulado UI — Turma A" })).toBeVisible();
    await expect(page.getByText("Nenhum convite emitido ainda.")).toBeVisible();

    // 3. Convite por teclado; código só aparece uma vez.
    const applicationUrl = new URL(page.url());
    const refreshUrl = `**/api/exam-studio/applications/${applicationUrl.pathname.split("/").pop()}`;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => { releaseRefresh = resolve; });
    let refreshFinished!: () => void;
    const refreshHandled = new Promise<void>((resolve) => { refreshFinished = resolve; });
    await page.route(refreshUrl, async (route) => {
      if (route.request().method() === "GET") {
        await refreshGate;
        await route.continue();
        refreshFinished();
      } else {
        await route.continue();
      }
    });
    await page.getByLabel("Limite de usos").fill("3");
    await page.getByRole("button", { name: "Emitir convite" }).focus();
    await page.keyboard.press("Enter");
    const codeNode = page.getByTestId("ex2a-generated-code");
    await expect(codeNode).toBeVisible({ timeout: 10_000 });
    const code = (await codeNode.innerText()).trim();
    expect(code).toMatch(/^EX2-/);
    releaseRefresh();
    await refreshHandled;
    await page.unroute(refreshUrl);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Simulado UI — Turma A" })).toBeVisible();
    await expect(page.getByTestId("ex2a-generated-code")).toHaveCount(0);
    expect(await page.locator("main#conteudo").innerText()).not.toContain(code);

    // 4. Participante usa o código; vê somente a visão restrita.
    await guest.page.setViewportSize({ width: 390, height: 820 });
    await guest.page.goto("/provas/studio/aplicacoes?tab=participant");
    await expect(guest.page.locator("main#conteudo")).toBeVisible({ timeout: 15_000 });
    await guest.page.getByLabel("Código de convite").fill(code);
    await guest.page.getByRole("button", { name: "Aceitar convite" }).click();
    await expect(guest.page.getByRole("status").filter({ hasText: "Participação confirmada" })).toBeVisible({ timeout: 10_000 });
    await guest.page.getByRole("link", { name: "Ver detalhes" }).click();
    await expect(guest.page.getByRole("heading", { name: "Simulado UI — Turma A" })).toBeVisible({ timeout: 10_000 });
    const guestText = await guest.page.locator("main#conteudo").innerText();
    expect(guestText).not.toContain(SECRET);
    expect(guestText).not.toContain("Convites e códigos");
    expect(guestText).not.toContain(org.account.email);
    await expectNoOverflow(guest.page, "participante @390");

    // 5. Organizador vê o participante e revoga com confirmação explícita.
    await page.reload();
    await expect(page.getByRole("row").filter({ hasText: "Pessoa guest" }).getByText("Pessoa guest")).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: /Revogar acesso/ }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Autorizado").first()).toBeVisible();
    await page.getByRole("button", { name: /Revogar acesso/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Confirmar" }).click();
    await expect(page.getByRole("status").filter({ hasText: "revogado" })).toBeVisible({ timeout: 10_000 });
    await guest.page.reload();
    await expect(guest.page.getByRole("alert")).toBeVisible({ timeout: 10_000 });

    // 6. Responsividade, temas, reduced-motion e foco visível.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const qaDir = process.env.EX2A_QA_DIR;
    for (const theme of ["light", "dark", "amoled"]) {
      await page.evaluate((t) => {
        document.documentElement.classList.remove("light", "dark", "amoled");
        document.documentElement.classList.add(t);
      }, theme);
      for (const width of [320, 360, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 820 });
        await expectNoOverflow(page, `${theme} @ ${width}px`);
        if (qaDir && (width === 320 || width === 1440) && theme !== "amoled") {
          await page.screenshot({ path: `${qaDir}/ex2a-detail-${theme}-${width}.png`, fullPage: true });
        }
      }
    }
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.keyboard.press("Tab");
    const focusOutline = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return "none";
      const style = getComputedStyle(el);
      return `${style.outlineStyle}|${style.boxShadow}`;
    });
    expect(focusOutline).not.toBe("none");

    // 7. Lista e visão de participante em larguras estreitas e isolamento A→B→A.
    await page.goto("/provas/studio/aplicacoes");
    await expect(page.getByText("Simulado UI — Turma A").first()).toBeVisible({ timeout: 10_000 });
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 820 });
      await expectNoOverflow(page, `lista @ ${width}px`);
      if (qaDir && (width === 320 || width === 1440)) await page.screenshot({ path: `${qaDir}/ex2a-list-${width}.png`, fullPage: true });
    }

    await loginPage(page, guest.account.email);
    await page.goto("/provas/studio/aplicacoes");
    await expect(page.locator("main#conteudo")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Simulado UI — Turma A")).toHaveCount(0);
    await loginPage(page, org.account.email);
    await page.goto("/provas/studio/aplicacoes");
    await expect(page.getByText("Simulado UI — Turma A").first()).toBeVisible({ timeout: 10_000 });

    expect(org.errors, org.errors.join("; ")).toHaveLength(0);
    expect(guest.errors, guest.errors.join("; ")).toHaveLength(0);
  } finally {
    await org.context.close();
    await guest.context.close();
  }
});
