import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { TUTOR_BEGINNER_FALLBACK_JSON } from "../src/features/ai/skills/foundation/tutorBeginner";
import { createRealStudy } from "./helpers/real-study";
import { readIndexedDBStore } from "./helpers/indexed-db";

test("Tutor e Professor validam a geração e descartam resposta após troca de sessão no Chromium", async ({ page }) => {
  const port = Number(process.env.STUDYAI_TEST_OLLAMA_PORT);
  test.skip(!port, "Requer o harness loopback do Lote C e contas sintéticas.");
  const providerUrl = `http://127.0.0.1:${port}`;
  expect(process.env.OLLAMA_URL).toBe(providerUrl);
  expect(process.env.NEXT_PUBLIC_ENABLE_AI_SKILLS).toBe("true");
  test.setTimeout(120_000);

  const calls: string[] = [];
  let seededStudyId = "";
  let unblock!: () => void;
  const released = new Promise<void>((resolve) => { unblock = resolve; });
  const provider = createServer(async (req, res) => {
    if (req.url !== "/api/chat") {
      res.writeHead(404).end();
      return;
    }
    const buffers: Buffer[] = [];
    for await (const chunk of req) buffers.push(Buffer.from(chunk));
    const { messages } = JSON.parse(Buffer.concat(buffers).toString("utf8"));
    const prompt = messages.at(-1).content as string;
    calls.push(prompt);
    const chart = "flowchart TD\n  A[Início] --> B[Fim]";
    let text = prompt.includes("teacher.flowchart") ? `\`\`\`mermaid\n${chart}\n\`\`\`` : TUTOR_BEGINNER_FALLBACK_JSON;
    if (prompt.includes("buscar vetores na biblioteca")) {
      text = JSON.stringify({ tool: "library", args: { query: "vetores" } });
    }
    if (seededStudyId && prompt.includes("technique.active-recall") && prompt.includes(seededStudyId)) {
      const items = prompt.includes("reabrir a sessão")
        ? [{ question: "Qual é o primeiro índice em JavaScript?", answer: "Zero." }]
        : [{ question: "O que é um vetor?", answer: "Uma sequência indexada." }];
      text = JSON.stringify({ tool: "flashcards", args: {
        mode: "prepare", studyId: seededStudyId, items,
      } });
    }
    if (seededStudyId && prompt.includes("teacher.lesson_plan")) {
      text = JSON.stringify({ tool: "plan", args: {
        mode: "prepare", title: "Revisar vetores", goal: "Praticar índices", selectedStudyIds: [seededStudyId],
        dailyMinutes: 30, horizonDays: 3,
      } });
    }
    if (seededStudyId && prompt.includes("teacher.exercise")) {
      text = JSON.stringify({ tool: "quiz", args: {
        mode: "prepare", studyId: seededStudyId, questions: [{
          question: "Como se acessa um elemento de um vetor?",
          alternatives: ["Pelo índice", "Pela URL", "Pelo nome do arquivo", "Pelo relógio"],
          correctAnswer: 0,
          explanation: "Explicação privada do gabarito.",
        }],
      } });
    }
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write(`${JSON.stringify({ message: { content: text }, done: false })}\n`);
    if (prompt.includes("atrasada")) await released;
    res.end(`${JSON.stringify({ done: !prompt.includes("interrompida"), eval_count: 42 })}\n`);
  });
  await new Promise<void>((resolve, reject) => {
    provider.once("error", reject);
    provider.listen(port, "127.0.0.1", resolve);
  });

  const password = "StudyAI-local-2026!";
  const a = `lote-c-a-${randomUUID()}@example.com`;
  const b = `lote-c-b-${randomUUID()}@example.com`;
  const headers = async (browser: Page, owner?: string) => ({
    "x-csrf-token": (await browser.context().cookies()).find((cookie) => cookie.name === "studyai_csrf")?.value ?? "",
    ...(owner ? { "x-studyai-session-user": owner } : {}),
  });
  async function account(email: string, register: boolean) {
    const response = await page.request.post(register ? "/auth/register" : "/auth/login", {
      data: { email, password, name: "Lote C sintético", deviceId: "lote-c-chromium", deviceName: "Chromium local" },
      headers: await headers(page),
    });
    expect(response.ok()).toBe(true);
    const session = await page.request.get("/auth/session");
    expect(session.ok()).toBe(true);
    return (await session.json()).user.id as string;
  }
  async function reply(owner: string, message: string, teacher = false) {
    return page.request.post("/api/tutor", {
      headers: await headers(page, owner),
      data: {
        requestId: randomUUID(), history: [], message, stream: true, provider: "ollama", model: "synthetic",
        mode: "manual", adaptation: { enabled: true },
        context: {
          studyId: "synthetic-study", title: "Programação", subject: "Computação", topic: "Estruturas de dados",
          progress: 0, status: "in_progress", notes: [],
        },
        ...(teacher ? { teaching: { mode: "teacher", action: "flowchart", level: "advanced", method: "socratic", summaryStyle: "medium" } } : {}),
      },
    });
  }
  async function logout() {
    const response = await page.request.post("/auth/logout", { headers: await headers(page) });
    expect(response.ok()).toBe(true);
  }

  try {
    await page.goto("/conta");
    const ownerA = await account(a, true);
    const valid = await reply(ownerA, "Explique uma fila");
    expect(valid.ok()).toBe(true);
    expect(valid.headers()["content-type"]).toContain("application/json");
    expect((await valid.json()).text).toContain("Conceito base");
    const cached = await reply(ownerA, "Explique uma fila");
    expect((await cached.json()).execution.cached).toBe(true);
    const teacher = await reply(ownerA, "Mostre as etapas", true);
    expect((await teacher.json()).text).toContain("flowchart TD");

    const interrupted = await reply(ownerA, "Resposta interrompida");
    expect(interrupted.ok()).toBe(false);
    expect(await interrupted.text()).not.toContain("Conceito base");
    const pending = reply(ownerA, "Resposta atrasada");
    await expect.poll(() => calls.some((prompt) => prompt.includes("atrasada"))).toBe(true);
    await logout();
    const ownerB = await account(b, true);
    unblock();
    const stale = await pending;
    expect(stale.status()).toBe(401);
    expect(await stale.text()).not.toContain("Conceito base");

    const wrongOwner = await reply(ownerA, "Explique uma fila");
    expect(wrongOwner.status()).toBe(409);
    const fresh = await reply(ownerB, "Explique uma fila");
    expect((await fresh.json()).execution.cached).toBe(false);
    await logout();
    expect(await account(a, false)).toBe(ownerA);
    const back = await reply(ownerA, "Explique uma fila");
    expect((await back.json()).execution.cached).toBe(true);

    if (process.env.NEXT_PUBLIC_ENABLE_AI_TOOLS === "true") {
      await test.step("executa leitura local e confirma uma única gravação pela interface do chat", async () => {
        seededStudyId = await createRealStudy(page);
        await page.goto("/tutor");
        await page.getByRole("button", { name: "Nova conversa" }).first().click();
        await page.evaluate(() => localStorage.setItem("studyai:ai-settings", JSON.stringify({
          version: 3, mode: "manual", provider: "ollama", models: { ollama: "synthetic" },
        })));
        async function awaitChatReply(action: () => Promise<void>) {
          const [response] = await Promise.all([
            page.waitForResponse(
              (item) => item.request().method() === "POST" && new URL(item.url()).pathname === "/api/tutor",
              { timeout: 15_000 },
            ),
            action(),
          ]);
          expect(response.ok()).toBe(true);
        }
        async function send(message: string) {
          await page.getByLabel("Mensagem para o Tutor IA").fill(message);
          await awaitChatReply(() => page.getByRole("button", { name: "Enviar", exact: true }).click());
        }
        await send("buscar vetores na biblioteca");
        const library = page.getByRole("region", { name: "Ferramenta solicitada: Biblioteca" });
        await expect(library).toBeVisible();
        const generated = calls.length;
        await library.getByRole("button", { name: "Executar consulta" }).click();
        await expect(library.getByRole("status")).toHaveText("Consulta concluída.");
        await expect(library).toContainText("fundamentos.txt");
        expect(calls).toHaveLength(generated);

        const priorCards = await readIndexedDBStore(page, "flashcards");
        await send("Criar flashcards sobre vetores");
        const flashcards = page.getByRole("region", { name: "Ferramenta solicitada: Flashcards" });
        await flashcards.getByRole("button", { name: "Preparar prévia" }).click();
        await expect(flashcards).toContainText("O que é um vetor?");
        expect(await readIndexedDBStore(page, "flashcards")).toEqual(priorCards);
        await flashcards.getByRole("button", { name: "Cancelar" }).click();
        await expect(flashcards.getByRole("status")).toHaveText("Solicitação cancelada.");
        expect(await readIndexedDBStore(page, "flashcards")).toEqual(priorCards);

        await send("Criar flashcards de revisão sobre vetores");
        await flashcards.getByRole("button", { name: "Preparar prévia" }).click();
        await expect(flashcards).toContainText(seededStudyId);
        await flashcards.getByRole("button", { name: "Confirmar e salvar" }).click();
        await expect(flashcards.getByRole("status")).toHaveText("Alterações salvas.");
        expect(await readIndexedDBStore(page, "flashcards")).toHaveLength(priorCards.length + 1);

        await page.getByRole("button", { name: "Professor", exact: true }).click();
        await page.locator("summary").filter({ hasText: "Ferramentas de aula" }).click();
        await awaitChatReply(() => page.getByRole("button", { name: "Plano de aula", exact: true }).click());
        const plan = page.getByRole("region", { name: "Ferramenta solicitada: Plano de estudos" });
        await plan.getByRole("button", { name: "Preparar prévia" }).click();
        await expect(plan).toContainText("Revisar vetores");
        await plan.getByRole("button", { name: "Confirmar e salvar" }).click();
        await expect(plan.getByRole("status")).toHaveText("Alterações salvas.");
        expect(await readIndexedDBStore(page, "metadata")).toContainEqual(expect.objectContaining({
          key: "study-plan-v1", value: expect.objectContaining({ title: "Revisar vetores" }),
        }));

        const priorQuiz = await readIndexedDBStore(page, "quizzes");
        await awaitChatReply(() => page.getByRole("button", { name: "Exercício", exact: true }).click());
        const quiz = page.getByRole("region", { name: "Ferramenta solicitada: Quiz" });
        await quiz.getByRole("button", { name: "Preparar prévia" }).click();
        await expect(quiz).toContainText("Como se acessa um elemento de um vetor?");
        await expect(quiz).not.toContainText("Explicação privada do gabarito.");
        expect(await readIndexedDBStore(page, "quizzes")).toEqual(priorQuiz);
        await quiz.getByRole("button", { name: "Confirmar e salvar" }).click();
        await expect(quiz.getByRole("status")).toHaveText("Alterações salvas.");
        expect(await readIndexedDBStore(page, "quizzes")).toHaveLength(priorQuiz.length + 1);

        await test.step("preserva gravações confirmadas e descarta a prévia após reload e reabertura", async () => {
          await page.setViewportSize({ width: 390, height: 844 });
          const assistantMode = page.getByRole("group", { name: "Modo do assistente" });
          await assistantMode.getByRole("button", { name: "Tutor", exact: true }).press("Enter");
          await send("Criar flashcards para reabrir a sessão");
          const prepare = flashcards.getByRole("button", { name: "Preparar prévia" });
          await prepare.focus();
          await expect(prepare).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(flashcards.getByRole("status")).toHaveText("Prévia pronta para confirmação.");
          await expect(flashcards).toContainText("Qual é o primeiro índice em JavaScript?");
          const confirm = flashcards.getByRole("button", { name: "Confirmar e salvar" });
          await confirm.focus();
          await expect(confirm).toBeFocused();
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
          expect(await readIndexedDBStore(page, "flashcards")).toHaveLength(priorCards.length + 1);

          await page.reload();
          await expect(assistantMode).toBeVisible();
          await expect(flashcards).toHaveCount(0);
          expect(await readIndexedDBStore(page, "flashcards")).toHaveLength(priorCards.length + 1);

          const reopened = await page.context().newPage();
          try {
            await reopened.goto("/tutor");
            await expect(reopened.getByRole("group", { name: "Modo do assistente" })).toBeVisible();
            await expect(reopened.getByRole("button", { name: "Confirmar e salvar" })).toHaveCount(0);
            expect(await readIndexedDBStore(reopened, "flashcards")).toHaveLength(priorCards.length + 1);
            expect(await readIndexedDBStore(reopened, "quizzes")).toHaveLength(priorQuiz.length + 1);
          } finally {
            await reopened.close();
          }
        });
      });
    }
  } finally {
    unblock();
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});
