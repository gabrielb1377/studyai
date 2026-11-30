import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { TUTOR_BEGINNER_FALLBACK_JSON } from "../src/features/ai/skills/foundation/tutorBeginner";

test("Tutor e Professor validam a geração e descartam resposta após troca de sessão no Chromium", async ({ page }) => {
  const port = Number(process.env.STUDYAI_TEST_OLLAMA_PORT);
  test.skip(!port, "Requer o harness loopback do Lote C e contas sintéticas.");
  const providerUrl = `http://127.0.0.1:${port}`;
  expect(process.env.OLLAMA_URL).toBe(providerUrl);
  expect(process.env.NEXT_PUBLIC_ENABLE_AI_SKILLS).toBe("true");
  test.setTimeout(120_000);

  const calls: string[] = [];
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
    const text = prompt.includes("teacher.flowchart") ? `\`\`\`mermaid\n${chart}\n\`\`\`` : TUTOR_BEGINNER_FALLBACK_JSON;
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
  } finally {
    unblock();
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});
