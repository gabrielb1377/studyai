import { expect, test, type Page } from "@playwright/test";
import type { StudioDocument } from "../src/features/academy/studio/types";
import type { AcademyStudy } from "../src/features/academy/types";
import { STORAGE_DATABASE_VERSION } from "../src/lib/storage/StorageVersion";
import { readIndexedDBStore } from "./helpers/indexed-db";

const editor = (page: Page) => page.getByRole("region", { name: "Editor", exact: true });
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Painel do Studio" });
const documents = (page: Page) => readIndexedDBStore<StudioDocument>(page, "studio-documents");

async function planCourse(page: Page, mode: "manual" | "hybrid") {
  await page.goto("/academy");
  await page.getByRole("button", { name: "Criar estudo livre" }).click();
  await page.getByRole("textbox", { name: "Tema", exact: true }).fill("Forças e movimento");
  await page.getByRole("textbox", { name: "Matéria", exact: true }).fill("Física");
  await page.getByRole("button", { name: "Criar estudo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Forças e movimento" })).toBeVisible();
  await page.goto("/academy/studio");
  const planButton = page.getByRole("button", { name: "Planejar curso" });
  await expect(planButton).toBeVisible();
  await planButton.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nome do curso").fill("Física por investigação");
  await dialog.getByLabel("Objetivo de aprendizagem").fill("Explicar como forças mudam o movimento.");
  await dialog.getByLabel("Modalidade").selectOption(mode);
  await dialog.getByLabel("Metodologia").selectOption("Active Recall");
  await dialog.getByText("Configurações avançadas", { exact: true }).press("Enter");
  await dialog.getByLabel("Aulas por tema").fill("2");
  await dialog.getByLabel("Referências indicadas pelo autor").fill("Apostila local de Física, capítulo 1");
  await dialog.getByRole("button", { name: "Revisar estrutura" }).click();
  await expect(dialog.getByRole("heading", { name: "Prévia da estrutura" })).toBeVisible();
  await expect(dialog.getByText(/2 temas e 4 aulas/)).toBeVisible();
  expect(await documents(page)).toHaveLength(0);
  await dialog.getByRole("button", { name: "Salvar e abrir no Studio" }).click();
  await expect(editor(page)).toBeVisible();
  await expect.poll(async () => (await documents(page)).length).toBe(1);
}

test("plano manual mantém estrutura, configurações e edição após recarregar", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let calls = 0;
  await page.route("**/api/academy/**", (route) => {
    calls += 1;
    return route.abort("failed");
  });
  await planCourse(page, "manual");
  const [course] = await documents(page);
  expect(course.coursePlan).toMatchObject({ mode: "manual", method: "Active Recall", lessonsPerTopic: 2 });
  expect(course.documentStructure?.sections.filter((section) => section.courseLesson)).toHaveLength(4);
  await editor(page).getByPlaceholder("Escreva o conteúdo da seção (Markdown permitido)").fill("Material escrito à mão.");
  await expect.poll(async () => (await documents(page))[0].documentStructure?.sections[0].content).toBe("Material escrito à mão.");
  await page.reload();
  await expect(editor(page).getByPlaceholder("Escreva o conteúdo da seção (Markdown permitido)")).toHaveValue("Material escrito à mão.");
  expect(await documents(page)).toHaveLength(1);
  expect(calls).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("curso-manual-mobile.png") });
});

test("proposta híbrida é cancelável e só grava a aula confirmada", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.addInitScript(() => localStorage.setItem("studyai-theme", "dark"));
  let calls = 0;
  let resume = () => {};
  const pending = new Promise<void>((resolve) => { resume = resolve; });
  await page.route("**/api/academy/studio/assist", async (route) => {
    calls += 1;
    const input = route.request().postDataJSON();
    expect(input).toMatchObject({ action: "create-lesson", context: expect.stringContaining("Active Recall") });
    if (calls === 1) {
      await pending;
      await route.abort().catch(() => undefined);
      return;
    }
    if (calls === 2) {
      await route.fulfill({ status: 429, json: { error: "Limite da fixture" } });
      return;
    }
    await route.fulfill({ json: { action: input.action, originalText: input.text, suggestedText: "## Objetivo\n\nReconhecer forças.", explanation: "Fixture de aula." } });
  });
  await planCourse(page, "hybrid");
  const panel = sidebar(page);
  await panel.getByRole("button", { name: /Aula 1\.1/ }).click();
  const box = editor(page).getByPlaceholder("Escreva o conteúdo da seção (Markdown permitido)");
  await box.fill("Introdução manual a forças.");
  await expect.poll(async () => (await documents(page))[0].documentStructure?.sections.find((section) => section.title === "Aula 1.1")?.content)
    .toBe("Introdução manual a forças.");
  await panel.getByRole("tab", { name: "Assistência por IA" }).click();
  const lesson = panel.getByRole("button", { name: /Gerar proposta de aula/ });
  const request = page.waitForRequest((item) => item.url().endsWith("/api/academy/studio/assist"));
  await lesson.click();
  await request;
  await panel.getByRole("button", { name: "Cancelar solicitação" }).click();
  resume();
  await expect(panel.getByText("Proposta da IA")).toHaveCount(0);
  await lesson.click();
  await expect(panel.getByRole("alert")).toHaveText("Limite da fixture");
  await expect(box).toHaveValue("Introdução manual a forças.");
  await lesson.click();
  await expect(panel.getByText("Proposta da IA")).toBeVisible();
  await expect(box).toHaveValue("Introdução manual a forças.");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await panel.getByText("Proposta da IA").scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("proposta-curso-desktop-escuro.png") });
  await panel.getByRole("button", { name: "Aplicar sugestão" }).click();
  await expect.poll(async () => (await documents(page))[0].documentStructure?.sections.find((section) => section.title === "Aula 1.1")?.content)
    .toContain("Reconhecer forças.");
  expect((await documents(page))[0].documentStructure?.sections.find((section) => section.title === "Aula 1.2")?.content).toBe("");
  expect(calls).toBe(3);
  await panel.getByRole("tab", { name: "Estrutura", exact: true }).click();
  await expect(panel.getByText("1 de 4 aulas com conteúdo")).toBeVisible();
});

test("curso com o mesmo identificador segue o escopo da conta e rejeita resposta após logout", async ({ page }) => {
  test.setTimeout(120_000);
  const password = "Academy-fixture-2026!";
  const emailA = `course-a-${crypto.randomUUID()}@example.com`;
  const emailB = `course-b-${crypto.randomUUID()}@example.com`;
  const register = async (email: string) => {
    await page.goto("/conta");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await page.getByLabel("Nome").fill("Conta sintética");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Senha").fill(password);
    await page.getByRole("button", { name: "Cadastrar" }).click();
    await expect(page.getByRole("heading", { name: "Conta e sincronização" })).toBeVisible({ timeout: 15_000 });
  };
  const logout = async () => {
    await page.goto("/conta");
    const [response] = await Promise.all([
      page.waitForResponse((item) => item.url().endsWith("/auth/logout") && item.request().method() === "POST"),
      page.getByRole("button", { name: "Sair", exact: true }).click(),
    ]);
    expect(response.ok()).toBe(true);
    await expect(page.getByRole("heading", { name: "Conta StudyAI" })).toBeVisible();
  };
  await register(emailA);
  await planCourse(page, "hybrid");
  const [studyA] = await readIndexedDBStore<AcademyStudy>(page, "academy");
  const [original] = await documents(page);
  await expect(page).toHaveURL((url) =>
    url.pathname === "/academy/studio" &&
    url.searchParams.get("estudo") === studyA.id &&
    url.searchParams.get("documento") === original.id
  );
  const originalUrl = page.url();
  let release = () => {};
  const suspendedResponse = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/academy/studio/assist", async (route) => {
    await suspendedResponse;
    await route.fulfill({ json: { action: "create-lesson", suggestedText: "Resposta atrasada da conta A" } }).catch(() => undefined);
  });
  await sidebar(page).getByRole("button", { name: /Aula 1\.1/ }).click();
  await sidebar(page).getByRole("tab", { name: "Assistência por IA" }).click();
  const pending = page.waitForRequest((request) => request.url().endsWith("/api/academy/studio/assist"));
  await sidebar(page).getByRole("button", { name: /Gerar proposta de aula/ }).click();
  await pending;
  await logout();
  release();
  await register(emailB);
  async function seedAccountB(studioDocument?: StudioDocument) {
    await page.evaluate(async ({ study, version, studioDocument }) => {
      const scope = localStorage.getItem("studyai:storage-scope");
      if (!scope?.startsWith("user-")) throw new Error("A conta B ainda não está ativa.");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(`studyai-db:${scope}`, version);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(["academy", "studio-documents"], "readwrite");
          tx.objectStore("academy").put(study);
          if (studioDocument) tx.objectStore("studio-documents").put(studioDocument);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    }, {
      study: { ...studyA, title: "Curso da conta B", contents: [], exports: [] },
      version: STORAGE_DATABASE_VERSION,
      studioDocument,
    });
  }
  await seedAccountB();
  await page.goto(originalUrl);
  await expect(page.getByRole("heading", { name: "Conteúdo não encontrado" })).toBeVisible();
  expect(await documents(page)).toHaveLength(0);
  await seedAccountB({
    ...original,
    title: "Documento da conta B",
    documentStructure: original.documentStructure && {
      ...original.documentStructure,
      title: "Documento da conta B",
      sections: original.documentStructure.sections.slice(0, 1).map((section) => ({
        ...section, content: "Conteúdo exclusivo da conta B",
      })),
    },
  });
  await page.reload();
  await expect(editor(page).getByPlaceholder("Escreva o conteúdo da seção (Markdown permitido)"))
    .toHaveValue("Conteúdo exclusivo da conta B");
  await logout();
  await page.getByLabel("Email").fill(emailA);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Conta e sincronização" })).toBeVisible();
  await page.goto(originalUrl);
  await expect(editor(page)).toBeVisible();
  expect((await documents(page))[0].id).toBe(original.id);
  expect((await documents(page))[0].title).toBe(original.title);
  expect((await documents(page))[0].documentStructure?.sections.find((section) => section.courseLesson)?.content).toBe("");
});
