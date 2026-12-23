import { expect, test, type Page } from "@playwright/test";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { testClientHeaders } from "./helpers/test-client-ip";

const PASSWORD = "ExamStudio-EX1E-UI-2026!";
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
  "base64",
);

test.skip(process.env.EX1E_PG_FIXTURE !== "1", "Requer runner EX-1E com PostgreSQL descartável e Chromium.");

async function seedAccount(label: string) {
  const url = new URL(process.env.DATABASE_URL ?? "about:blank");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      !/^\/studyai_(ex1a_[a-z0-9_]+|mm2e_ci)$/.test(url.pathname)) {
    throw new Error("EX-1E E2E exige PostgreSQL descartável em loopback.");
  }
  const pool = new Pool({ connectionString: url.toString(), ssl: false });
  const id = `ex1e-ui-${label}-${randomUUID().slice(0, 8)}`;
  const email = `${id}@example.com`;
  const salt = randomBytes(16);
  const hash = ["scrypt", salt.toString("base64url"), scryptSync(PASSWORD, salt, 64).toString("base64url")].join(":");
  try {
    await pool.query("INSERT INTO users (id, email, password_hash, email_verified_at) VALUES ($1, $2, $3, NOW())", [id, email, hash]);
    await pool.query("INSERT INTO user_profiles (user_id, name) VALUES ($1, $2)", [id, `Docente ${label}`]);
  } finally {
    await pool.end();
  }
  return { id, email };
}

async function loginPage(page: Page, email: string) {
  const headers = testClientHeaders(`ex1e-ui:${email}`);
  await page.context().setExtraHTTPHeaders(headers);
  const res = await page.request.post("/auth/login", {
    headers,
    data: { email, password: PASSWORD, deviceId: randomUUID(), deviceName: "Chromium EX-1E" },
  });
  expect(res.ok(), `login failed (${res.status()}): ${await res.text()}`).toBe(true);
  const sessionRes = await page.request.get("/auth/session", { headers });
  const session = (await sessionRes.json()) as { csrfToken: string };
  return { headers, csrfToken: session.csrfToken };
}

test("EX-1E UI completa: checklist, diff, aprovação por teclado, publicação imutável, prévia/exportação, temas, reduced-motion, 360/768/1280px e isolamento A->B->A", async ({ browser }) => {
  const userA = await seedAccount("a");
  const userB = await seedAccount("b");
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    const authA = await loginPage(page, userA.email);
    const writeHeaders = {
      ...authA.headers,
      "x-studyai-session-user": userA.id,
      "x-csrf-token": authA.csrfToken,
    };

    // Semear anexo + questão aprovada + prova salva pela API autenticada da conta A
    const fileId = randomUUID();
    const upload = await page.request.put(`/api/files/${fileId}`, {
      headers: { ...writeHeaders, "content-type": "image/png", "x-file-name": "figura-ex1e.png" },
      data: PNG_1X1,
    });
    expect(upload.status()).toBe(200);
    const fileMeta = (await upload.json()) as { id: string; hash: string };

    const qRes = await page.request.post("/api/exam-studio/questions", {
      headers: writeHeaders,
      data: {
        idempotencyKey: `ui-q1-${randomUUID()}`,
        draft: {
          kind: "true_false",
          title: "Conservação de energia",
          discipline: "Física",
          topics: ["Energia"],
          tags: ["ex1e"],
          difficulty: "easy",
          style: "college",
          maxUnits: 250,
          prompt: "Em um sistema isolado a energia mecânica total se conserva na ausência de forças dissipativas.",
          assets: [{ fileId: fileMeta.id, hash: fileMeta.hash, kind: "image", alternative: "Esquema do pêndulo" }],
          provenance: { kind: "manual" },
          fields: {},
          correction: { correct: true, explanation: "SEGREDO_UI_EXPLICACAO_PRIVADA" },
        },
      },
    });
    expect(qRes.status()).toBe(201);
    const q = (await qRes.json()) as { id: string; revision: number };

    const qvRes = await page.request.post(`/api/exam-studio/questions/${q.id}/versions`, {
      headers: writeHeaders,
      data: { expectedRevision: q.revision, idempotencyKey: `ui-qv-${randomUUID()}` },
    });
    expect(qvRes.status()).toBe(201);
    const qv = (await qvRes.json()) as { id: string };

    const examRes = await page.request.post("/api/exam-studio/exams", {
      headers: writeHeaders,
      data: {
        idempotencyKey: `ui-exam-${randomUUID()}`,
        draft: {
          title: "Avaliação Oficial EX-1E",
          instructions: "Leia cada enunciado atentamente.",
          items: [{ id: "item-1", questionVersionId: qv.id, maxUnits: 250 }],
        },
      },
    });
    expect(examRes.status()).toBe(201);
    const exam = (await examRes.json()) as { id: string };

    // Abrir editor da prova e ir para aba Publicação e versões
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.goto(`/provas/studio/${exam.id}`);
    await expect(page.locator("main#conteudo")).toBeVisible({ timeout: 10_000 });
    const [readinessRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.request().method() === "GET" && res.url().includes(`/api/exam-studio/exams/${exam.id}/publish`),
        { timeout: 15_000 },
      ),
      page.getByRole("tab", { name: "Publicação e versões" }).click(),
    ]);
    expect(readinessRes.status()).toBe(200);

    await expect(page.getByRole("heading", { name: "Checklist de publicação" })).toBeVisible();
    await expect(page.getByText("Pronta para publicar")).toBeVisible();
    await expect(page.getByText("Verificado (SHA-256)")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Comparação de versões" })).toBeVisible();

    // Botão publicar bloqueado até aprovação explícita; acionar checkbox via teclado (Space)
    const publishBtn = page.getByRole("button", { name: "Publicar versão 1" });
    await expect(publishBtn).toBeDisabled();
    await page.getByLabel("Notas da versão (opcional)").fill("Edição homologada EX-1E");
    const approvalBox = page.getByRole("checkbox");
    await approvalBox.focus();
    await page.keyboard.press("Space");
    await expect(approvalBox).toBeChecked();
    await expect(publishBtn).toBeEnabled();

    await publishBtn.click();
    await expect(page.getByText(/Versão 1 publicada de forma imutável/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Retido em versão publicada")).toBeVisible();

    // Prévia de exportação: modo participante omite explicação privada; modo gabarito exibe
    const previewBox = page.getByLabel("Prévia do conteúdo exportado");
    await expect(previewBox).toBeVisible();
    await expect(previewBox).not.toContainText("SEGREDO_UI_EXPLICACAO_PRIVADA");

    await page.getByRole("button", { name: "Gabarito do autor" }).click();
    await expect(previewBox).toContainText("SEGREDO_UI_EXPLICACAO_PRIVADA");

    await page.getByRole("button", { name: "Caderno do participante" }).click();
    const [pdfDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Exportar PDF" }).click(),
    ]);
    expect(pdfDownload.suggestedFilename()).toMatch(/-v1-participante\.pdf$/);

    const [htmlDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Exportar HTML imprimível" }).click(),
    ]);
    expect(htmlDownload.suggestedFilename()).toMatch(/-v1-participante\.html$/);

    // Reduced motion + temas light/dark/AMOLED + responsividade 360/768/1280px sem overflow
    await page.emulateMedia({ reducedMotion: "reduce" });
    const qaDir = process.env.EX1E_QA_DIR;
    for (const theme of ["light", "dark", "amoled"]) {
      await page.evaluate((t) => {
        document.documentElement.classList.remove("light", "dark", "amoled");
        document.documentElement.classList.add(t);
      }, theme);
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 820 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `overflow em ${theme} @ ${width}px`).toBeLessThanOrEqual(0);
        if (qaDir && ((theme === "light" && width === 1280) || (theme === "dark" && width === 360))) {
          await page.screenshot({ path: `${qaDir}/ex1e-${theme}-${width}px.png`, fullPage: true });
        }
      }
    }

    // Isolamento A -> B -> A
    await loginPage(page, userB.email);
    await page.goto(`/provas/studio/${exam.id}`);
    await expect(page.locator("main#conteudo")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("main#conteudo").getByRole("alert")).toContainText(/não encontrado|indisponível/i);

    await loginPage(page, userA.email);
    await page.goto(`/provas/studio/${exam.id}`);
    await expect(page.locator("main#conteudo")).toBeVisible({ timeout: 10_000 });
    await page.getByRole("tab", { name: "Publicação e versões" }).click();
    await expect(page.getByText("Versão 1", { exact: true })).toBeVisible();

    expect(pageErrors, `Erros de página: ${pageErrors.join("; ")}`).toHaveLength(0);
    // Filtrar apenas o 404 esperado no teste IDOR da conta B
    const unexpectedConsole = consoleErrors.filter((line) => !line.includes("404 (Not Found)"));
    expect(unexpectedConsole, `Erros de console: ${unexpectedConsole.join("; ")}`).toHaveLength(0);
  } finally {
    await context.close();
  }
});
