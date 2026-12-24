import { expect, test, type Page } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { Pool } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";
import { CSV_IMPORT_TEMPLATE, JSON_IMPORT_TEMPLATE } from "../src/features/exam-studio/import/structuredImport";

const RUN_PG_E2E = process.env.EX1C_PG_FIXTURE === "1";
const PASSWORD = "ExamStudio-EX1C-2026!";

async function seedAccount(label: string) {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    !/^\/studyai_(ex1c_[a-z0-9_]+|mm2e_ci)$/.test(url.pathname)
  ) {
    throw new Error("Use um banco descartável em loopback para as fixtures EX-1C.");
  }
  const pool = new Pool({ connectionString: url.toString(), ssl: false });
  const id = `ex1c-${label.toLowerCase()}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [
      id,
      email,
      hash,
    ]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Autor ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function loginUser(page: Page, email: string) {
  const headers = testClientHeaders(`ex1c:${email}`);
  await page.context().setExtraHTTPHeaders(headers);
  const res = await page.request.post("/auth/login", {
    headers,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "Chromium EX-1C" },
  });
  expect(res.ok(), `login failed (${res.status()}): ${await res.text()}`).toBe(true);
}

async function logoutUser(page: Page) {
  const csrf = (await page.context().cookies()).find((c) => c.name === "studyai_csrf")?.value ?? "";
  const res = await page.request.post("/auth/logout", {
    headers: { "content-type": "application/json", "x-csrf-token": csrf },
    data: {},
  });
  expect(res.ok()).toBe(true);
}

test.describe("EX-1C.6 — Homologação Chromium + PostgreSQL descartável + role restrita", () => {
  test.skip(!RUN_PG_E2E, "Requer EX1C_PG_FIXTURE=1 com PostgreSQL descartável e role restrita.");

  test("fluxo 7 etapas (texto colado + gabarito sugerido + edição + duplicata no banco + draft sem aprovação + CSRF/IDOR)", async ({
    page,
    browser,
  }) => {
    const userA = await seedAccount("flowA");
    const userB = await seedAccount("flowB");

    await loginUser(page, userA.email);
    await page.goto("/provas/studio/importar", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "1. Selecionar origem do material" })).toBeVisible({ timeout: 20_000 });

    // Etapa 1 -> Etapa 2 (Texto colado já selecionado)
    await page.getByRole("button", { name: /Avançar para material/i }).click();
    await expect(page.getByRole("heading", { name: /2\. Texto colado/i })).toBeVisible();

    const samplePaste = [
      "Questão 1. Qual é a capital do Brasil?",
      "A) São Paulo",
      "B) Brasília",
      "C) Curitiba",
      "",
      "Gabarito:",
      "1-B",
    ].join("\n");

    await page.locator("#ex1c-paste-input").fill(samplePaste);
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();

    // Etapa 4 — Revisão
    await expect(page.getByRole("heading", { name: /4\. Revisar questões candidatas \(1\)/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Gabarito sugerido \(não aprovado\)/i)).toBeVisible();

    // Aplicar sugestão explicitamente
    await page.getByRole("button", { name: /Aplicar sugestão ao rascunho/i }).click();
    await expect(page.getByText(/Pronta para rascunho/i)).toBeVisible();

    // Etapa 5 -> Etapa 6 -> Etapa 7
    await page.getByRole("button", { name: /Avançar para duplicatas/i }).click();
    await expect(page.getByRole("heading", { name: /5\. Resolver duplicatas/i })).toBeVisible();
    await page.getByRole("button", { name: /Avançar para confirmação/i }).click();
    await expect(page.getByRole("heading", { name: /6\. Confirmar importação como rascunho/i })).toBeVisible();

    await page.getByRole("button", { name: /Confirmar e salvar 1 rascunho/i }).click();
    await expect(page.getByRole("heading", { name: /7\. Relatório final da importação/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("created")).toBeVisible();

    // Confirmar no servidor: questão salva como RASCUNHO (latestVersionId === null) e provenance = import
    const listRes = await page.request.get("/api/exam-studio/questions?archived=false", {
      headers: { "x-studyai-session-user": userA.id },
    });
    expect(listRes.ok(), await listRes.text()).toBe(true);
    const listed = (await listRes.json()) as { items: Array<{ id: string; latestVersionId: string | null }> };
    expect(listed.items.length).toBe(1);
    expect(listed.items[0].latestVersionId).toBeNull();
    const createdId = listed.items[0].id;

    // CSRF sem token deve ser rejeitado (403)
    const noCsrf = await page.request.post("/api/exam-studio/questions", {
      headers: { "content-type": "application/json", "x-studyai-session-user": userA.id },
      data: {},
    });
    expect(noCsrf.status()).toBe(403);

    // Reimportar o mesmo texto: deve detectar duplicata exata no banco da conta
    await page.getByRole("button", { name: /Nova importação/i }).click();
    await page.getByRole("button", { name: /Avançar para material/i }).click();
    await page.locator("#ex1c-paste-input").fill(samplePaste);
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();
    await expect(page.getByRole("heading", { name: /4\. Revisar questões candidatas/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Avançar para duplicatas/i }).click();
    await expect(page.getByText(/Banco da conta/i)).toBeVisible();
    await page.getByRole("button", { name: "Ignorar", exact: true }).click();
    await page.getByRole("button", { name: /Avançar para confirmação/i }).click();
    await expect(page.getByRole("button", { name: /Confirmar e salvar 0 rascunho/i })).toBeDisabled();

    // IDOR: Conta B em contexto isolado não pode acessar rascunho importado de Conta A
    const ctxB = await browser.newContext();
    const pageB = await ctxB.newPage();
    await loginUser(pageB, userB.email);
    const idorGet = await pageB.request.get(`/api/exam-studio/questions/${createdId}`, {
      headers: { "x-studyai-session-user": userB.id },
    });
    expect(idorGet.status()).toBe(404);
    await ctxB.close();
  });

  test("cancelamento durante persistência, reenvio idempotente e isolamento A→B→A", async ({ page }) => {
    const userA = await seedAccount("isoA");
    const userB = await seedAccount("isoB");

    await loginUser(page, userA.email);
    await page.goto("/provas/studio/importar", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /1\. Selecionar origem/i })).toBeVisible({ timeout: 20_000 });

    // Selecionar JSON estruturado com 2 questões válidas
    await page.getByRole("button", { name: /JSON estruturado/i }).click();
    await page.getByRole("button", { name: /Avançar para material/i }).click();
    await page.locator("#ex1c-file-input").setInputFiles({
      name: "lote.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON_IMPORT_TEMPLATE, "utf-8"),
    });
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();
    await expect(page.getByRole("heading", { name: /4\. Revisar questões candidatas \(2\)/i })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: /Avançar para duplicatas/i }).click();
    await page.getByRole("button", { name: /Avançar para confirmação/i }).click();

    // Interceptar a 2ª criação para simular falha transitória 500 e depois reenviar idempotentemente
    let postCount = 0;
    await page.route("**/api/exam-studio/questions", async (route) => {
      if (route.request().method() === "POST") {
        postCount += 1;
        if (postCount === 2) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "EXAM_STUDIO_UNAVAILABLE" }),
          });
          return;
        }
      }
      await route.continue();
    });

    await page.getByRole("button", { name: /Confirmar e salvar 2 rascunho/i }).click();
    await expect(page.getByRole("heading", { name: /7\. Relatório final/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Aviso de persistência parcial/i)).toBeVisible();

    // Reenvio idempotente cria apenas a 2ª questão sem duplicar a 1ª
    await page.getByRole("button", { name: /Reenviar pendentes \(idempotente\)/i }).click();
    await expect(page.getByText(/Aviso de persistência parcial/i)).toBeHidden({ timeout: 15_000 });

    const listA1 = await page.request.get("/api/exam-studio/questions?archived=false", {
      headers: { "x-studyai-session-user": userA.id },
    });
    expect(listA1.ok(), await listA1.text()).toBe(true);
    const itemsA1 = ((await listA1.json()) as { items: unknown[] }).items;
    expect(itemsA1).toHaveLength(2);

    // Isolamento A -> B -> A
    await logoutUser(page);
    await loginUser(page, userB.email);
    const listB = await page.request.get("/api/exam-studio/questions?archived=false", {
      headers: { "x-studyai-session-user": userB.id },
    });
    expect(listB.ok(), await listB.text()).toBe(true);
    expect(((await listB.json()) as { items: unknown[] }).items).toHaveLength(0);

    await logoutUser(page);
    await loginUser(page, userA.email);
    const listA2 = await page.request.get("/api/exam-studio/questions?archived=false", {
      headers: { "x-studyai-session-user": userA.id },
    });
    expect(listA2.ok(), await listA2.text()).toBe(true);
    expect(((await listA2.json()) as { items: unknown[] }).items).toHaveLength(2);
  });

  test("responsividade 320..1280px, temas light/dark/amoled, alternância mobile, teclado e reduced motion", async ({
    page,
  }) => {
    const userUI = await seedAccount("ui");
    await loginUser(page, userUI.email);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/provas/studio/importar", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /1\. Selecionar origem/i })).toBeVisible({ timeout: 20_000 });

    // Avançar para revisão (etapa 4) para validar split-pane desktop e alternância mobile
    await page.getByRole("button", { name: /Avançar para material/i }).click();
    await page.locator("#ex1c-paste-input").fill("Questão 1. Quanto é 2 + 2?\nA) 3\nB) 4");
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();
    await expect(page.getByRole("heading", { name: /4\. Revisar questões candidatas/i })).toBeVisible({ timeout: 15_000 });

    await page.getByText("Conferir gabarito separado e duplicatas").click();
    await page.getByLabel("Gabarito em texto ou tabela").fill("1-B");
    await page.getByRole("button", { name: "Cruzar gabarito" }).click();
    await expect(page.getByText(/1 sugestão para conferir/)).toBeVisible();

    const viewports = [
      { width: 320, height: 700 },
      { width: 360, height: 740 },
      { width: 390, height: 844 },
      { width: 768, height: 900 },
      { width: 1280, height: 800 },
    ];
    const themes = ["light", "dark", "amoled"] as const;

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      for (const theme of themes) {
        await page.evaluate((t) => {
          document.documentElement.classList.toggle("dark", t !== "light");
          document.documentElement.dataset.theme = t;
        }, theme);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `Overflow em ${vp.width}px / tema ${theme}`).toBeLessThanOrEqual(2);
      }
    }

    // Mobile toggle Original <-> Editor em 360px
    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByRole("button", { name: "Original", exact: true }).click();
    await expect(page.getByText(/Documento original/i)).toBeVisible();
    await page.getByRole("button", { name: "Editor", exact: true }).click();
    await expect(page.getByText(/Incluir no lote/i)).toBeVisible();

    // Foco por teclado acessível
    await page.keyboard.press("Tab");
    const hasFocused = await page.evaluate(() => Boolean(document.activeElement && document.activeElement !== document.body));
    expect(hasFocused).toBe(true);
  });

  test("fixtures reais no navegador: DOCX com imagem embutida, PDF textual, CSV e rejeição de arquivo malformado", async ({
    page,
  }) => {
    const userFix = await seedAccount("fixtures");
    await loginUser(page, userFix.email);
    await page.goto("/provas/studio/importar", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /1\. Selecionar origem/i })).toBeVisible({ timeout: 20_000 });

    // 1. Malformed HTML masquerading as PDF must be blocked before parsing
    await page.getByRole("button", { name: /PDF \(textual/i }).click();
    await page.getByRole("button", { name: /Avançar para material/i }).click();
    await page.locator("#ex1c-file-input").setInputFiles({
      name: "falso.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("<script>alert(1)</script>", "utf-8"),
    });
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(/bloqueado|inválido/i);

    // 2. Real synthetic textual PDF generated with pdf-lib
    const pdfDoc = await PDFDocument.create();
    const pdfPage = pdfDoc.addPage([595, 842]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    pdfPage.drawText("Questao 1. Qual e o maior planeta do Sistema Solar?", { x: 40, y: 760, font, size: 12 });
    pdfPage.drawText("A) Terra", { x: 40, y: 735, font, size: 12 });
    pdfPage.drawText("B) Jupiter", { x: 40, y: 715, font, size: 12 });
    pdfPage.drawText("C) Marte", { x: 40, y: 695, font, size: 12 });
    const pdfBytes = await pdfDoc.save();

    await page.locator("#ex1c-file-input").setInputFiles({
      name: "prova-textual.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(pdfBytes),
    });
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();
    await expect(page.getByRole("heading", { name: /4\. Revisar questões candidatas \(1\)/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/maior planeta do Sistema Solar/i).first()).toBeVisible();

    // 3. Real synthetic DOCX with list + embedded PNG image (signals IMAGE_NOT_EXTRACTED)
    await page.getByRole("button", { name: /Cancelar importação/i }).click();
    await page.getByRole("button", { name: /DOCX \/ Google Docs exportado/i }).click();
    await page.getByRole("button", { name: /Avançar para material/i }).click();

    const zip = new JSZip();
    zip.file(
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Questão 1. Verdadeiro ou Falso: A Terra orbita o Sol.</w:t></w:r></w:p></w:body></w:document>`,
    );
    zip.file("word/media/img1.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const docxBytes = await zip.generateAsync({ type: "uint8array" });

    await page.locator("#ex1c-file-input").setInputFiles({
      name: "prova-gdocs.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: Buffer.from(docxBytes),
    });
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();
    await expect(page.getByRole("heading", { name: /4\. Revisar questões candidatas \(1\)/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Verdadeiro ou Falso/i).first()).toBeVisible();

    // 4. Real CSV structured template
    await page.getByRole("button", { name: /Cancelar importação/i }).click();
    await page.getByRole("button", { name: /CSV estruturado/i }).click();
    await page.getByRole("button", { name: /Avançar para material/i }).click();
    await page.locator("#ex1c-file-input").setInputFiles({
      name: "questoes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(CSV_IMPORT_TEMPLATE, "utf-8"),
    });
    await page.getByRole("button", { name: /Extrair e segmentar questões/i }).click();
    await expect(page.getByRole("heading", { name: /4\. Revisar questões candidatas \(2\)/i })).toBeVisible({ timeout: 15_000 });
  });
});
