import { expect, test, type Page } from "@playwright/test";
import { ReviewScheduler } from "../src/features/learning/ReviewScheduler";
import { parseSharePayload } from "../src/features/sharing/share-content";
import { createRealStudy } from "./helpers/real-study";
import { readIndexedDBStore } from "./helpers/indexed-db";
import { testClientHeaders } from "./helpers/test-client-ip";
import type { Flashcard } from "../src/types/flashcard";

async function register(page: Page, name: string) {
  await page.context().setExtraHTTPHeaders(testClientHeaders(`v14:${name}:${Date.now()}`));
  await page.goto("/conta");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.getByLabel("Nome").fill(name);
  await page.getByLabel("Email").fill(`v14-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`);
  await page.getByLabel("Senha").fill("StudyAI2026secure");
  await page.getByRole("button", { name: "Cadastrar" }).click();
  await expect(page.getByRole("heading", { name: "Conta e sincronização" })).toBeVisible({ timeout: 15_000 });
}

async function api<T>(page: Page, url: string, method = "GET", body?: unknown, withCsrf = true) {
  return page.evaluate(async ({ url, method, body, withCsrf }) => {
    const csrf = document.cookie.split(";").map((item) => item.trim()).find((item) => item.startsWith("studyai_csrf="))?.split("=").slice(1).join("=") ?? "";
    const headers: Record<string, string> = { "content-type": "application/json", ...(withCsrf ? { "x-csrf-token": csrf } : {}) };
    const response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, cache: response.headers.get("cache-control"), data: (await response.json().catch(() => ({}))) as T };
  }, { url, method, body, withCsrf });
}

test("Fácil espaça mais que Acertei", () => {
  const base = { difficulty: "medium", repetitions: 2, reviewIntervalDays: 6, easeFactor: 2.5 } as Flashcard;
  const right = ReviewScheduler.schedule(base, "acertei").reviewIntervalDays!;
  expect(ReviewScheduler.schedule(base, "facil").reviewIntervalDays!).toBeGreaterThan(right);
  expect(ReviewScheduler.schedule({ ...base, repetitions: 0, reviewIntervalDays: 0 }, "facil").reviewIntervalDays).toBe(4);
});

test("conteúdo compartilhado descarta ids e desempenho e rejeita formato inválido", () => {
  const parsed = parseSharePayload({ kind: "flashcards", title: "Deck", items: [{ id: "x", studyId: "s", question: "P?", answer: "R", wrongAnswers: 9 }] });
  expect(parsed).toEqual({ kind: "flashcards", title: "Deck", items: [{ question: "P?", answer: "R", difficulty: "medium" }] });
  expect(parseSharePayload({ kind: "quiz", title: "Q", items: [{ question: "P?", alternatives: ["a"], correctAnswer: 0 }] })).toBeUndefined();
});

test("link curto: cria, outra conta abre e importa; anônimo e sem CSRF são recusados", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await register(page, "Autora");
  const payload = { kind: "flashcards", title: "Vetores", items: [{ question: "Índice inicial?", answer: "Zero", difficulty: "easy" }] };
  expect((await api(page, "/api/shares", "POST", payload, false)).status).toBe(403);
  const created = await api<{ code: string }>(page, "/api/shares", "POST", payload);
  expect(created.status).toBe(201);

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/conta");
  expect((await api(other, `/api/shares/${created.data.code}`)).status).toBe(401);
  await register(other, "Colega");
  const read = await api(other, `/api/shares/${created.data.code}`);
  expect(read.status).toBe(200);
  expect(read.cache).toContain("no-store");
  expect((await api(other, "/api/shares/AAAAAAAAAAAA")).status).toBe(404);

  await createRealStudy(other);
  await other.goto(`/compartilhado/${created.data.code}`);
  await other.getByRole("button", { name: "Adicionar ao meu estudo" }).click();
  await expect(other.getByText("Adicionado.")).toBeVisible();
  const cards = await readIndexedDBStore<{ question: string }>(other, "flashcards");
  expect(cards.map((item) => item.question)).toEqual(["Índice inicial?"]);
  await context.close();
});

test("sala: check-in diário, meta semanal só pelo admin e isolamento de não membro", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await register(page, "Dona");
  const room = await api<{ room: { id: string } }>(page, "/api/collaboration/rooms", "POST", { name: "Grupo de vetores", kind: "study" });
  const url = `/api/collaboration/rooms/${room.data.room.id}`;

  const context = await browser.newContext();
  const outsider = await context.newPage();
  await register(outsider, "Fora");
  expect((await api(outsider, `${url}/checkins`, "POST", {})).status).toBeGreaterThanOrEqual(400);
  expect((await api(outsider, url, "PATCH", { weeklyGoal: 7 })).status).toBeGreaterThanOrEqual(400);
  await context.close();

  await page.goto("/salas");
  const panel = page.getByRole("region", { name: "Meta semanal da sala" });
  await panel.getByLabel("Dias por semana").selectOption("1");
  await expect(panel).toContainText("0 de 1", { timeout: 15_000 });
  await panel.getByRole("button", { name: "Fazer check-in" }).click();
  await expect(panel).toContainText("1 de 1 · meta cumprida");
  await expect(panel.getByRole("button", { name: "Check-in de hoje feito" })).toBeDisabled();
});

test("Configurações mostra o uso mensal das chaves próprias", async ({ page }) => {
  test.setTimeout(100_000);
  await register(page, "Chaves");
  const usage = await api<{ providers: unknown[] }>(page, "/api/settings/ai/byok-usage");
  expect(usage.status).toBe(200);
  expect(usage.cache).toContain("no-store");
  expect(usage.data.providers).toEqual([]);
  await page.goto("/configuracoes");
  await page.getByRole("button", { name: /^IA$/i }).first().click();
  await expect(page.getByRole("region", { name: "Uso das suas chaves no mês" })).toContainText("Nenhuma requisição");
});
