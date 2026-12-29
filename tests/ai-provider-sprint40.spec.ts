import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const testRequire = createRequire(__filename);

test("falha de autenticação não é classificada como rate limit pela mensagem", () => {
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/AIErrors.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: testRequire }));
  const { AIError, normalizeAIError } = compiled.exports as { AIError: new (message: string, code: string, status: number) => Error; normalizeAIError: (error: unknown, fallback: string) => { status: number } };
  expect(normalizeAIError(new AIError("resource exhausted", "PROVIDER_ERROR", 401), "erro").status).toBe(401);
  expect(normalizeAIError(new AIError("limite", "RATE_LIMIT", 429), "erro").status).toBe(429);
});

test("OpenRouter lista modelos da conta e recusa modelo ausente", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fakeFetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith("/models/user")) return Response.json({ data: [{ id: "org/model-a", context_length: 8192 }] });
    return Response.json({ model: "org/model-a", choices: [{ message: { content: "Resposta" } }] });
  };
  class TestAIError extends Error { constructor(message: string) { super(message); } }
  const deps: Record<string, unknown> = { "server-only": {}, "../AIErrors": { AIError: TestAIError }, "../TokenCounter": { TokenCounter: { truncate: (v: string) => v, estimate: () => 1 } } };
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/providers/OpenAICompatibleProvider.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), fetch: fakeFetch, Response, AbortSignal }));
  const make = (compiled.exports as { createOpenAICompatibleProvider: (options: object) => { inspect: (signal?: AbortSignal, key?: string) => Promise<{ available: boolean; models: Array<{ name: string }> }>; generate: (request: object) => Promise<{ model: string }> } }).createOpenAICompatibleProvider;
  const provider = make({ id: "openrouter", name: "OpenRouter", baseUrl: "https://example.invalid/api/v1", apiKey: () => undefined });
  const status = await provider.inspect(undefined, "fake-key");
  expect(status.available).toBe(true);
  expect(status.models.map((model) => model.name)).toEqual(["org/model-a"]);
  expect(calls[0].url).toContain("/models/user");
  let unavailable = false;
  try { await provider.generate({ history: [], message: "Olá", model: "not-available", apiKey: "fake-key" }); }
  catch (error) { unavailable = error instanceof Error && /não está disponível/.test(error.message); }
  expect(unavailable).toBe(true);
  expect(calls.filter((call) => call.url.endsWith("/chat/completions"))).toHaveLength(0);
  const result = await provider.generate({ history: [], message: "Olá", model: "org/model-a", apiKey: "fake-key" });
  expect(result.model).toBe("org/model-a");
  const sent = calls.find((call) => call.url.endsWith("/chat/completions"));
  expect(JSON.parse(String(sent?.init?.body)).model).toBe("org/model-a");
});

test("Gemini lista todas as páginas e somente modelos de geração", async () => {
  const fakeFetch = async (value: string | URL) => {
    const page = new URL(value).searchParams.get("pageToken");
    return Response.json(page
      ? { models: [{ name: "models/gemini-b", supportedGenerationMethods: ["generateContent"] }] }
      : { models: [{ name: "models/gemini-a", supportedGenerationMethods: ["generateContent"] }, { name: "models/embed", supportedGenerationMethods: ["embedContent"] }], nextPageToken: "next" });
  };
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/providers/GeminiProvider.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = { "server-only": {}, "../AIErrors": { AIError: class extends Error {} } };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), fetch: fakeFetch, Response, URL, AbortController, AbortSignal, setTimeout, clearTimeout, performance, process: { env: {} } }));
  const provider = (compiled.exports as { GeminiProvider: { inspect: (signal?: AbortSignal, key?: string) => Promise<{ available: boolean; models: Array<{ name: string }> }> } }).GeminiProvider;
  const status = await provider.inspect(undefined, "fake-key");
  expect(status.available).toBe(true);
  expect(status.models.map((model) => model.name)).toEqual(["gemini-a", "gemini-b"]);
});

test("Gemini escolhe modelo estável e define thinkingConfig conforme a geração", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fakeFetch = async (value: string | URL, init?: RequestInit) => {
    const url = String(value);
    calls.push({ url, init });
    if (url.includes(":generateContent")) return Response.json({ candidates: [{ content: { parts: [{ text: "Resposta estável" }] } }] });
    if (url.includes(":streamGenerateContent")) return new Response('data: {"candidates":[{"content":{"parts":[{"text":"Fluxo"}]}}]}', { headers: { "Content-Type": "text/event-stream" } });
    return Response.json({ models: [
      { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-flash-latest", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-2.5-flash-preview-tts", supportedGenerationMethods: ["generateContent"] },
    ] });
  };
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/providers/GeminiProvider.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = { "server-only": {}, "../AIErrors": { AIError: class extends Error {} } };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), fetch: fakeFetch, Response, URL, AbortController, AbortSignal, setTimeout, clearTimeout, performance, process: { env: {} } }));
  const provider = (compiled.exports as { GeminiProvider: { inspect: (signal?: AbortSignal, key?: string) => Promise<{ models: Array<{ name: string }> }>; generate: (request: object) => Promise<{ model: string; text: string }>; stream: (request: object) => AsyncGenerator<unknown> } }).GeminiProvider;
  const status = await provider.inspect(undefined, "fake-key");
  expect(status.models.map((model) => model.name)).toEqual(["gemini-2.5-flash", "gemini-3.5-flash-lite"]);
  const result = await provider.generate({ history: [], message: "Olá", apiKey: "fake-key" });
  expect(result.model).toBe("gemini-3.5-flash-lite");
  const request = calls.find((call) => call.url.includes(":generateContent"));
  expect(request?.url).toContain("/gemini-3.5-flash-lite:");
  expect(JSON.parse(String(request?.init?.body)).generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });

  await provider.generate({ history: [], message: "Olá", model: "gemini-2.5-flash", apiKey: "fake-key" });
  const legacyGenerate = calls.find((call) => call.url.includes("/gemini-2.5-flash:generateContent"));
  expect(JSON.parse(String(legacyGenerate?.init?.body)).generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });

  for await (const _event of provider.stream({ history: [], message: "Olá", model: "gemini-3.5-flash-lite", apiKey: "fake-key" })) { /* consume */ }
  const modernStream = calls.find((call) => call.url.includes("/gemini-3.5-flash-lite:streamGenerateContent"));
  expect(JSON.parse(String(modernStream?.init?.body)).generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });

  for await (const _event of provider.stream({ history: [], message: "Olá", model: "gemini-2.5-flash", apiKey: "fake-key" })) { /* consume */ }
  const legacyStream = calls.find((call) => call.url.includes("/gemini-2.5-flash:streamGenerateContent"));
  expect(JSON.parse(String(legacyStream?.init?.body)).generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
});

test("Gemini explica bloqueio safety em resposta vazia e registra payload diagnóstico", async () => {
  const warnings: string[] = [];
  const fakeFetch = async (value: string | URL) => String(value).includes(":generateContent")
    ? Response.json({ promptFeedback: { blockReason: "SAFETY" }, candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] })
    : Response.json({ models: [{ name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent"] }] });
  class TestAIError extends Error { constructor(message: string, public code: string, public status: number) { super(message); } }
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/providers/GeminiProvider.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = { "server-only": {}, "../AIErrors": { AIError: TestAIError } };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), fetch: fakeFetch, Response, URL, AbortController, AbortSignal, setTimeout, clearTimeout, performance, console: { warn: (...args: unknown[]) => warnings.push(args.join(" ")) }, process: { env: {} } }));
  const provider = (compiled.exports as { GeminiProvider: { generate: (request: object) => Promise<unknown> } }).GeminiProvider;
  let failure: unknown;
  try { await provider.generate({ history: [], message: "Olá", apiKey: "fake-key" }); } catch (error) { failure = error; }
  expect(String(failure)).toContain("SAFETY");
  expect(warnings.join(" ")).toContain("empty generate response");
});

test("parser SSE Gemini preserva resposta em um chunk, separadores CRLF e resíduo final", () => {
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/providers/GeminiProvider.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = { "server-only": {}, "../AIErrors": { AIError: class extends Error {} } };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id) }));
  const split = (compiled.exports as { splitGeminiSSEEvents: (buffer: string, flush?: boolean) => { events: string[]; remainder: string } }).splitGeminiSSEEvents;
  const singleChunk = 'data: {"candidates":[{"content":{"parts":[{"text":"Resposta curta"}]}}]}';
  expect(split(singleChunk)).toEqual({ events: [], remainder: singleChunk });
  expect(split(singleChunk, true)).toEqual({ events: [singleChunk], remainder: "" });

  const firstEvent = 'data: {"candidates":[{"content":{"parts":[{"text":"A"}]}}]}';
  const trailingEvent = 'data: {"candidates":[{"content":{"parts":[{"text":"B"}]}}]}';
  const separated = split(`${firstEvent}\r\n\r\n${trailingEvent}`);
  expect(separated).toEqual({ events: [firstEvent], remainder: trailingEvent });
  expect(split(separated.remainder, true)).toEqual({ events: [trailingEvent], remainder: "" });
});

test("Gemini não repete requisições rejeitadas por autenticação mesmo com mensagem ambígua", async () => {
  let attempts = 0;
  const fakeFetch = async (value: string | URL) => {
    if (String(value).includes(":generateContent")) {
      attempts++;
      return Response.json({ error: { message: "resource exhausted" } }, { status: 401 });
    }
    return Response.json({ models: [{ name: "models/gemini-test", supportedGenerationMethods: ["generateContent"] }] });
  };
  class TestAIError extends Error { constructor(message: string, public code: string, public status: number) { super(message); } }
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/providers/GeminiProvider.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  const deps: Record<string, unknown> = { "server-only": {}, "../AIErrors": { AIError: TestAIError } };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), fetch: fakeFetch, Response, URL, AbortController, AbortSignal, setTimeout, clearTimeout, performance, process: { env: {} } }));
  const provider = (compiled.exports as { GeminiProvider: { generate: (request: object) => Promise<unknown> } }).GeminiProvider;
  let failure: unknown;
  try { await provider.generate({ history: [], message: "Olá", model: "gemini-test", apiKey: "fake-key" }); } catch (error) { failure = error; }
  expect(failure).toMatchObject({ status: 401 });
  expect(attempts).toBe(1);
});

test("OpenRouter preserva o status seguro de falha ao consultar modelos", async () => {
  class TestAIError extends Error { constructor(message: string, public code: string, public status: number) { super(message); } }
  const deps: Record<string, unknown> = { "server-only": {}, "../AIErrors": { AIError: TestAIError }, "../TokenCounter": { TokenCounter: {} } };
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/providers/OpenAICompatibleProvider.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), fetch: async () => Response.json({}, { status: 403 }), Response, AbortSignal }));
  const make = (compiled.exports as { createOpenAICompatibleProvider: (options: object) => { generate: (request: object) => Promise<unknown> } }).createOpenAICompatibleProvider;
  const provider = make({ id: "openrouter", name: "OpenRouter", baseUrl: "https://example.invalid", apiKey: () => undefined });
  let failure: unknown;
  try { await provider.generate({ history: [], message: "Olá", apiKey: "fake-key" }); } catch (error) { failure = error; }
  expect(failure).toMatchObject({ code: "PROVIDER_ERROR", status: 403 });
});

test("estado com chave pessoal não é compartilhado entre contas", async () => {
  let inspections = 0;
  const provider = { id: "gemini", inspect: async (_: unknown, key?: string) => { inspections++; return { provider: "gemini", available: true, models: [{ name: key ?? "shared" }], latencyMs: 0 }; } };
  const deps: Record<string, unknown> = { "server-only": {}, "./ProviderRegistry": { ProviderRegistry: { get: () => provider } }, "./LatencyService": { LatencyService: { measure: async (operation: () => Promise<unknown>) => ({ value: await operation(), latencyMs: 1 }) } } };
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/HealthService.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), Date, Map }));
  const service = (compiled.exports as { HealthService: { check: (provider: string, options: object) => Promise<{ models: Array<{ name: string }> }> } }).HealthService;
  const a = await service.check("gemini", { apiKey: "key-a" });
  const b = await service.check("gemini", { apiKey: "key-b" });
  expect(a.models[0].name).toBe("key-a");
  expect(b.models[0].name).toBe("key-b");
  expect(inspections).toBe(2);
});

test("modelo escolhido não troca silenciosamente de provedor", async () => {
  const attempts: string[] = [];
  class TestAIError extends Error {}
  const registry = { get: (id: string) => ({ generate: async () => { attempts.push(id); throw new TestAIError("modelo indisponível"); } }) };
  const deps: Record<string, unknown> = {
    "server-only": {}, "./AIErrors": { AIError: TestAIError, safeAIErrorLogMessage: () => "indisponível" },
    "./AIProvider": { aiProviderIds: ["gemini", "ollama", "openrouter", "groq"] },
    "./HealthService": { HealthService: { checkAll: async () => [] } }, "./ProviderRegistry": { ProviderRegistry: registry },
    "./LatencyService": { LatencyService: { measure: async (operation: () => Promise<unknown>) => { try { return { value: await operation(), latencyMs: 1 }; } catch (error) { return { error, latencyMs: 1 }; } } } },
    "./AIResponseCache": { AIResponseCache: { keyFor: () => "key", get: () => undefined, set: () => undefined } },
    "./TokenCounter": { TokenCounter: { messages: () => 0, estimate: () => 0 } },
  };
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/ProviderManager.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), crypto: { randomUUID: () => "test-id" }, Date, performance }));
  const manager = (compiled.exports as { ProviderManager: { generate: (request: object) => Promise<unknown> } }).ProviderManager;
  try { await manager.generate({ provider: "gemini", mode: "automatic", model: "modelo-a", history: [], message: "Olá" }); } catch { /* provider intentionally failed */ }
  expect(attempts).toEqual(["gemini"]);
  attempts.length = 0;
  try { await manager.generate({ provider: "gemini", mode: "automatic", history: [], message: "Olá" }); } catch { /* provider intentionally failed */ }
  expect(attempts).toEqual(["gemini"]);
});

test("limite de uso não troca provider no modo automático legado nem em streaming", async () => {
  const attempts: string[] = [];
  class TestAIError extends Error { constructor(public code: string, public status: number) { super("limit"); } }
  const registry = { get: (id: string) => ({ generate: async () => { attempts.push(id); throw new TestAIError("RATE_LIMIT", 429); }, async *stream() { attempts.push(id); throw new TestAIError("RATE_LIMIT", 429); yield { type: "delta", text: "" }; } }) };
  const deps: Record<string, unknown> = {
    "server-only": {}, "./AIErrors": { AIError: TestAIError, safeAIErrorLogMessage: () => "RATE_LIMIT" },
    "./AIProvider": { aiProviderIds: ["gemini", "ollama", "openrouter", "groq"] },
    "./HealthService": { HealthService: { checkAll: async () => [{ provider: "groq", available: true, latencyMs: 1 }] } },
    "./ProviderRegistry": { ProviderRegistry: registry },
    "./LatencyService": { LatencyService: { measure: async (operation: () => Promise<unknown>) => { try { return { value: await operation(), latencyMs: 1 }; } catch (error) { return { error, latencyMs: 1 }; } } } },
    "./AIResponseCache": { AIResponseCache: { keyFor: () => "key", get: () => undefined, set: () => undefined } },
    "./TokenCounter": { TokenCounter: { messages: () => 0, estimate: () => 0 } },
  };
  const source = readFileSync(path.join(process.cwd(), "src/features/ai/ProviderManager.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const compiled = { exports: {} };
  vm.runInContext(js, vm.createContext({ module: compiled, exports: compiled.exports, require: (id: string) => id in deps ? deps[id] : testRequire(id), crypto: { randomUUID: () => "test-id" }, Date, performance }));
  const manager = (compiled.exports as { ProviderManager: { generate: (request: object) => Promise<unknown>; stream: (request: object) => AsyncGenerator<unknown> } }).ProviderManager;
  const request = { provider: "gemini", mode: "automatic", history: [], message: "Olá" };
  try { await manager.generate(request); } catch { /* expected 429 */ }
  expect(attempts).toEqual(["gemini"]);
  attempts.length = 0;
  try { await manager.stream(request).next(); } catch { /* expected 429 */ }
  expect(attempts).toEqual(["gemini"]);
});
