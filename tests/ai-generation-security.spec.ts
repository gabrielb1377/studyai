import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const generationRoutes = [
  "src/app/api/tutor/route.ts",
  "src/app/api/tutor/flashcards/route.ts",
  "src/app/api/tutor/quiz/route.ts",
  "src/app/api/tutor/summary/route.ts",
  "src/app/api/academy/generate/route.ts",
  "src/app/api/lab/review/route.ts",
];

function loadMiddleware(options: { authenticated: boolean; allowedModels?: string[]; accountQuotaAllowed?: boolean }) {
  const counters = { activeSessionChecks: 0, keyReads: 0, modelInspections: 0, accountQuotaChecks: 0, providerCalls: 0 };
  const quota = {
    daily: { used: 1, limit: 500, remaining: 499, resetAt: new Date(Date.now() + 86_400_000).toISOString() },
    minute: { used: 1, limit: 20, remaining: 19, resetAt: new Date(Date.now() + 60_000).toISOString() },
    sharedKeysUsed: false,
  };
  const source = readFileSync(path.join(process.cwd(), "src/server/ai/QuotaMiddleware.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = {
    "node:crypto": { randomUUID: () => "test-request-id" },
    "next/server": { NextResponse: { json: (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init) } },
    "./QuotaService": {
      estimateReservationTokens: () => ({ inputEstimate: 1, outputEstimate: 1, reserveTokens: 2 }),
      QuotaService: {
        isEmailVerified: async () => false,
        checkAndConsume: async (userId: string) => {
          expect(userId).toBe("authenticated-user");
          counters.accountQuotaChecks += 1;
          return {
            allowed: options.accountQuotaAllowed ?? true,
            remaining: (options.accountQuotaAllowed ?? true) ? 499 : 0,
            limit: 500,
            resetAt: quota.daily.resetAt,
            retryAfter: options.accountQuotaAllowed === false ? 60 : undefined,
            blockedBy: options.accountQuotaAllowed === false ? "minute" : undefined,
            quota,
          };
        },
      },
    },
    "@/server/auth/http": {
      requireCsrf: (request: Request) => {
        const hasCookie = (request.headers.get("cookie") ?? "").includes("studyai_csrf=csrf-test");
        if (!hasCookie || request.headers.get("x-csrf-token") !== "csrf-test") throw new Response(JSON.stringify({ error: "CSRF_INVALID" }), { status: 403 });
      },
      requireUser: () => {
        if (!options.authenticated) throw new Response(JSON.stringify({ error: "UNAUTHORIZED" }), { status: 401 });
        return { sub: "authenticated-user", email: "user@example.test", sessionId: "session-1" };
      },
      requireActiveSession: async () => { counters.activeSessionChecks += 1; },
      jsonBody: async (request: Request) => request.json(),
    },
    "@/features/ai/AIProvider": {
      aiProviderIds: ["gemini", "ollama", "openrouter", "groq"],
      isAIProviderId: (value: unknown) => ["gemini", "ollama", "openrouter", "groq"].includes(String(value)),
    },
    "@/server/ai/ApiKeyService": { ApiKeyService: { getDecrypted: async (_userId: string, provider: string) => { counters.keyReads += 1; return provider === "gemini" ? "server-byok-key" : undefined; } } },
    "@/features/ai/AIService": {
      AIService: {
        inspect: async () => {
          counters.modelInspections += 1;
          return { provider: "gemini", available: true, models: (options.allowedModels ?? ["gemini-approved"]).map((name) => ({ name })) };
        },
        generate: async () => { counters.providerCalls += 1; return { provider: "gemini", model: "gemini-approved", text: "ok" }; },
      },
    },
    "@/features/ai/AIErrors": { AIError: class extends Error {} },
    "@/features/tutor/utils/tutor-context-validation": { isTutorStudyContext: () => false },
    "@/features/retrieval/retrieval-validation": { isRetrievedChunk: () => true },
    "./AIRoutingService": { AIRoutingService: { resolve: async (request: unknown) => request } },
    "./quota-policy": {
      needsSharedQuota: (providers: string[], keys: Record<string, string>) => providers.some((provider) => provider !== "ollama" && !keys[provider]),
      providersToCheckFor: (_mode: string | undefined, provider: string | undefined, consentedProvider?: string) => [consentedProvider ?? provider ?? "gemini"],
      resolveCredentialOrigin: (providers: string[], keys: Record<string, string>) => providers.every((provider) => provider === "ollama" || keys[provider]) ? "byok" : "shared",
      quotaExceededMessage: () => "quota exceeded",
      quotaRateLimitHeaders: () => ({ "X-StudyAI-Minute-Limit": "20" }),
    },
  };
  vm.runInNewContext(js, {
    module: compiled, exports: compiled.exports, require: (id: string) => deps[id],
    Request, Response, URL, AbortSignal, AbortController, TextEncoder, Promise, Map, Set, Object, JSON, Date, Math,
    console, process: { env: { NODE_ENV: "test" } },
  });
  return {
    counters,
    withAIQuota: (compiled.exports as { withAIQuota: (request: Request, handler: (request: Request, aiRequest: Record<string, unknown>) => Promise<Response>, prepared: { history: unknown[]; message: string }) => Promise<Response> }).withAIQuota,
  };
}

function request(pathname: string, body: unknown) {
  return new Request("https://studyai.test" + pathname, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "studyai_csrf=csrf-test", "x-csrf-token": "csrf-test" },
    body: JSON.stringify(body),
  });
}

const prepared = { history: [] as unknown[], message: "prompt preparado" };
const validModelRequest = { provider: "gemini", model: "gemini-approved", message: "Olá" };

test("as seis rotas de geração passam pela barreira autenticada de quota", () => {
  for (const route of generationRoutes) {
    const source = readFileSync(path.join(process.cwd(), route), "utf8");
    expect(source, route).toMatch(/return\s+withAIQuota\s*\(\s*request/);
  }
});

test("sem sessão as seis rotas retornam 401 antes de chave, catálogo ou geração", async () => {
  const harness = loadMiddleware({ authenticated: false });
  for (const route of generationRoutes) {
    const response = await harness.withAIQuota(request(route, validModelRequest), async () => {
      harness.counters.providerCalls += 1;
      return Response.json({ ok: true });
    }, prepared);
    expect(response.status, route).toBe(401);
  }
  expect(harness.counters).toMatchObject({
    activeSessionChecks: 0,
    keyReads: 0,
    modelInspections: 0,
    accountQuotaChecks: 0,
    providerCalls: 0,
  });
});

test("usuário autenticado, com modelo permitido, mantém o fluxo local/BYOK", async () => {
  const harness = loadMiddleware({ authenticated: true });
  const response = await harness.withAIQuota(request("/api/tutor", validModelRequest), async (_request, aiRequest) => {
    const result = await (async () => {
      harness.counters.providerCalls += 1;
      return { provider: aiRequest.provider, model: aiRequest.model, text: "Resposta válida" };
    })();
    return Response.json(result);
  }, prepared);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ model: "gemini-approved", text: "Resposta válida" });
  expect(harness.counters).toMatchObject({ activeSessionChecks: 1, keyReads: 4, modelInspections: 1, accountQuotaChecks: 1, providerCalls: 1 });
});

test("Ollama local autenticado permanece disponível com quota por conta", async () => {
  const harness = loadMiddleware({ authenticated: true, allowedModels: ["qwen2.5:3b"] });
  const response = await harness.withAIQuota(request("/api/lab/review", { provider: "ollama", model: "qwen2.5:3b", request: {} }), async (_request, aiRequest) => {
    expect(aiRequest.provider).toBe("ollama");
    harness.counters.providerCalls += 1;
    return Response.json({ provider: "ollama", model: "qwen2.5:3b", text: "Resposta local" });
  }, prepared);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ provider: "ollama", model: "qwen2.5:3b" });
  expect(harness.counters).toMatchObject({ modelInspections: 1, accountQuotaChecks: 1, providerCalls: 1 });
});

test("modelo fora do catálogo suportado retorna 400 sem gerar", async () => {
  const harness = loadMiddleware({ authenticated: true, allowedModels: ["gemini-approved"] });
  const response = await harness.withAIQuota(request("/api/tutor", { ...validModelRequest, model: "invented-model" }), async () => {
    harness.counters.providerCalls += 1;
    return Response.json({ ok: true });
  }, prepared);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: "MODEL_NOT_ALLOWED" });
  expect(harness.counters.providerCalls).toBe(0);
});

test("BYOK e Ollama respeitam limite por usuário/minuto/dia", async () => {
  const harness = loadMiddleware({ authenticated: true, accountQuotaAllowed: false });
  const response = await harness.withAIQuota(request("/api/tutor", validModelRequest), async () => {
    harness.counters.providerCalls += 1;
    return Response.json({ ok: true });
  }, prepared);
  expect(response.status).toBe(429);
  expect(await response.json()).toMatchObject({ code: "USER_AI_RATE_LIMIT", blockedBy: "minute" });
  expect(harness.counters.accountQuotaChecks).toBe(1);
  expect(harness.counters.providerCalls).toBe(0);
});
