import "server-only";

import { AIError } from "../AIErrors";
import type { AIProvider, AIProviderStatus, AIResponse, AIStreamEvent } from "../AIProvider";

const API_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const REQUEST_TIMEOUT_MS = 90_000;
const STREAM_IDLE_TIMEOUT_MS = 30_000;
const HEALTH_TIMEOUT_MS = 5_000;
const MAX_ATTEMPTS = 3;
const FALLBACK_MODEL = "gemini-3.5-flash-lite";

type GeminiContent = { role: "model" | "user"; parts: Array<{ text: string }> };
type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
    thoughtsTokenCount?: number;
  };
};

type GeminiModelsResponse = {
  nextPageToken?: string;
  models?: Array<{
    name?: string;
    displayName?: string;
    inputTokenLimit?: number;
    outputTokenLimit?: number;
    supportedGenerationMethods?: string[];
  }>;
};

function toGeminiContent(history: Parameters<AIProvider["generate"]>[0]["history"]): GeminiContent[] {
  return history
    .map((message) => ({
      role: message.role === "assistant" ? "model" as const : "user" as const,
      parts: [{ text: message.content.trim() }],
    }))
    .filter((message) => message.parts[0].text.length > 0);
}

function delay(duration: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(resolve, duration);
    signal?.addEventListener("abort", () => {
      clearTimeout(timeout);
      reject(signal.reason);
    }, { once: true });
  });
}

function isHighDemand(status: number, message?: string) {
  return status === 429 || status === 503 || (status >= 500 && status < 600 && /overload|high demand|resource exhausted/i.test(message ?? ""));
}

export function splitGeminiSSEEvents(buffer: string, flush = false): { events: string[]; remainder: string } {
  const parts = buffer.split(/\r?\n\r?\n/);
  const remainder = flush ? "" : (parts.pop() ?? "");
  return { events: parts.filter((event) => event.trim().length > 0), remainder };
}

function logGeminiPayload(label: string, payload: unknown) {
  let serialized: string;
  try { serialized = JSON.stringify(payload) ?? String(payload); }
  catch { serialized = String(payload); }
  console.warn(`[Gemini] ${label}: ${serialized.slice(0, 1_200)}`);
}

function responseReason(data: GeminiResponse | null | undefined, fallback: string) {
  return data?.promptFeedback?.blockReason ?? data?.candidates?.[0]?.finishReason ?? fallback;
}

function parseGeminiSSEEvent(event: string): GeminiResponse | undefined {
  const payload = event.split(/\r?\n/).find((line) => line.startsWith("data:"))?.slice(5).trim();
  if (!payload || payload === "[DONE]") return undefined;
  try {
    return JSON.parse(payload) as GeminiResponse;
  } catch {
    logGeminiPayload("SSE parse failure", payload);
    throw new AIError("O Gemini retornou um evento SSE inválido (PARSE).", "INVALID_RESPONSE", 502, "gemini");
  }
}

function geminiText(data: GeminiResponse) {
  return data.candidates?.[0]?.content?.parts
    ?.filter((part) => part.thought !== true)
    .map((part) => part.text?.trim() ?? "")
    .filter(Boolean)
    .join("\n\n") ?? "";
}

async function fetchWithBackoff(url: string, init: RequestInit, signal: AbortSignal, maxAttempts = MAX_ATTEMPTS) {
  let lastResponse: Response | undefined;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await fetch(url, { ...init, signal });
    lastResponse = response;
    if (response.ok) return response;
    const clone = response.clone();
    const data = await clone.json().catch(() => null) as GeminiResponse | null;
    if (!isHighDemand(response.status, data?.error?.message) || attempt === maxAttempts - 1) return response;
    await delay(400 * (2 ** attempt), signal);
  }
  return lastResponse!;
}

async function listModels(apiKey: string, signal?: AbortSignal) {
  const models: Array<{ name: string; contextWindow?: number; outputTokenLimit?: number }> = [];
  const seen = new Set<string>();
  let token: string | undefined;
  do {
    const url = new URL(API_URL);
    if (token) url.searchParams.set("pageToken", token);
    const response = await fetch(url, { headers: { "x-goog-api-key": apiKey }, cache: "no-store", signal });
    const data = await response.json().catch(() => null) as GeminiModelsResponse | null;
    if (!response.ok || !data) throw new AIError("Não foi possível listar os modelos do Gemini.", "PROVIDER_UNAVAILABLE", response.status || 502, "gemini");
    for (const model of data.models ?? []) {
      const name = model.name?.trim().replace(/^models\//, "");
      if (name && !/(?:^|-)tts(?:-|$)/i.test(name) && !name.endsWith("-latest") && model.supportedGenerationMethods?.includes("generateContent")) models.push({ name, contextWindow: model.inputTokenLimit, outputTokenLimit: model.outputTokenLimit });
    }
    token = data.nextPageToken;
    if (token && (seen.has(token) || seen.size >= 100)) throw new AIError("Não foi possível concluir a listagem de modelos do Gemini.", "PROVIDER_UNAVAILABLE", 502, "gemini");
    if (token) seen.add(token);
  } while (token);
  return models;
}

async function modelCandidates(apiKey: string, model: string | undefined, signal: AbortSignal) {
  const models = await listModels(apiKey, signal);
  const requestedModel = model?.trim().replace(/^models\//, "");
  if (requestedModel && !requestedModel.endsWith("-latest")) {
    const selected = models.find((candidate) => candidate.name === requestedModel);
    if (!selected) throw new AIError("O modelo selecionado não está disponível no Gemini. Selecione outro modelo.", "PROVIDER_UNAVAILABLE", 503, "gemini");
    return [selected];
  }
  const selected = models.find((candidate) => candidate.name === FALLBACK_MODEL);
  if (!selected) throw new AIError(`O modelo padrão ${FALLBACK_MODEL} não está disponível no Gemini.`, "PROVIDER_UNAVAILABLE", 503, "gemini");
  return [selected];
}

function thinkingConfigForModel(model: string) {
  const match = model.replace(/^models\//, "").match(/^gemini-(\d+)(?:\.|-|$)/i);
  const major = match ? Number(match[1]) : 0;
  if (major >= 3) return { thinkingLevel: "minimal" };
  if (major === 2) return { thinkingBudget: 0 };
  return undefined;
}

function normalizeGeminiUsage(metadata: GeminiResponse["usageMetadata"]): AIResponse["usage"] {
  if (!metadata) return undefined;
  const inputTokens = typeof metadata.promptTokenCount === "number" && Number.isFinite(metadata.promptTokenCount) && metadata.promptTokenCount >= 0
    ? Math.trunc(metadata.promptTokenCount)
    : undefined;
  const outputTokens = typeof metadata.candidatesTokenCount === "number" && Number.isFinite(metadata.candidatesTokenCount) && metadata.candidatesTokenCount >= 0
    ? Math.trunc(metadata.candidatesTokenCount)
    : undefined;
  const rawTotal = typeof metadata.totalTokenCount === "number" && Number.isFinite(metadata.totalTokenCount) && metadata.totalTokenCount >= 0
    ? Math.trunc(metadata.totalTokenCount)
    : undefined;
  const totalTokens = rawTotal ?? (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined);
  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined) return undefined;
  return { inputTokens, outputTokens, totalTokens, source: "provider" };
}

export const GeminiProvider: AIProvider = {
  id: "gemini",
  name: "Gemini",
  available: true,

  async inspect(signal, apiKeyOverride?: string): Promise<AIProviderStatus> {
    const apiKey = (apiKeyOverride?.trim() || process.env.GEMINI_API_KEY?.trim());
    if (!apiKey) {
      return {
        provider: this.id,
        available: false,
        latencyMs: 0,
        models: [],
        endpoint: API_URL,
        error: "GEMINI_API_KEY não configurada.",
      };
    }

    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), HEALTH_TIMEOUT_MS);
    const requestSignal = signal
      ? AbortSignal.any([signal, timeoutController.signal])
      : timeoutController.signal;
    const startedAt = performance.now();
    try {
      const models = await listModels(apiKey, requestSignal);
      return {
        provider: this.id,
        available: models.length > 0,
        latencyMs: Math.round(performance.now() - startedAt),
        models,
        endpoint: API_URL,
        error: models.length > 0 ? undefined : "Nenhum modelo compatível encontrado no Gemini.",
      };
    } catch {
      return {
        provider: this.id,
        available: false,
        latencyMs: Math.round(performance.now() - startedAt),
        models: [],
        endpoint: API_URL,
        error: "Gemini indisponível.",
      };
    } finally {
      clearTimeout(timeout);
    }
  },

  async generate({ history, message, model, signal, maxOutputTokens, timeoutMs, apiKey: apiKeyOverride, strictByok }): Promise<AIResponse> {
    const apiKey = strictByok
      ? apiKeyOverride?.trim()
      : (apiKeyOverride?.trim() || process.env.GEMINI_API_KEY?.trim());
    if (!apiKey) {
      throw new AIError(
        strictByok
          ? "Sua chave pessoal (BYOK) do Gemini não está disponível. Confira Configurações → IA."
          : "Configure GEMINI_API_KEY em .env.local para utilizar o Tutor IA.",
        "MISSING_API_KEY",
        503,
        this.id,
      );
    }

    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), timeoutMs ?? REQUEST_TIMEOUT_MS);
    const requestSignal = signal
      ? AbortSignal.any([signal, timeoutController.signal])
      : timeoutController.signal;

    try {
      const candidates = await modelCandidates(apiKey, model, requestSignal);
      if (candidates.length === 0) throw new AIError("Nenhum modelo compatível encontrado no Gemini.", "PROVIDER_UNAVAILABLE", 503, this.id);
      let activeModel = candidates[0];
      let response: Response | undefined;
      let data: GeminiResponse | null = null;
      for (const candidate of candidates.slice(0, 1)) {
        activeModel = candidate;
        const outputLimit = Math.min(maxOutputTokens ?? candidate.outputTokenLimit ?? 8_192, candidate.outputTokenLimit ?? Number.MAX_SAFE_INTEGER);
        const thinkingConfig = thinkingConfigForModel(candidate.name);
        response = await fetchWithBackoff(`${API_URL}/${candidate.name}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [
              ...toGeminiContent(history),
              { role: "user", parts: [{ text: message.trim() }] },
            ],
            generationConfig: { maxOutputTokens: outputLimit, ...(thinkingConfig ? { thinkingConfig } : {}) },
          }),
          cache: "no-store",
        }, requestSignal, model?.trim() ? MAX_ATTEMPTS : 1);
        data = await response.json().catch(() => null) as GeminiResponse | null;
        if (response.ok) {
          break;
        }
        if (!isHighDemand(response.status, data?.error?.message)) break;
      }
      if (!response) throw new AIError("Nenhum modelo compatível encontrado no Gemini.", "PROVIDER_UNAVAILABLE", 503, this.id);
      if (!response.ok) {
        throw new AIError(
          data?.error?.message ?? "O provedor de IA não conseguiu responder agora.",
          "PROVIDER_ERROR",
          response.status >= 400 && response.status < 600 ? response.status : 502,
          this.id,
        );
      }
      const text = data ? geminiText(data) : "";
      if (!text) {
        const reason = responseReason(data, "PARSE");
        logGeminiPayload("empty generate response", { finishReason: data?.candidates?.[0]?.finishReason, blockReason: data?.promptFeedback?.blockReason, thoughtsTokenCount: data?.usageMetadata?.thoughtsTokenCount, payload: data });
        throw new AIError(`O Gemini retornou uma resposta vazia (${reason}).`, "INVALID_RESPONSE", 502, this.id);
      }
      return {
        provider: this.id,
        model: activeModel.name,
        text,
        usage: normalizeGeminiUsage(data?.usageMetadata),
      };
    } catch (error) {
      if (error instanceof AIError) throw error;
      if (requestSignal.aborted) {
        throw new AIError("A IA demorou demais para responder. Tente novamente.", "TIMEOUT", 504, this.id);
      }
      throw new AIError(
        "Não foi possível conectar ao provedor de IA. Verifique sua conexão e tente novamente.",
        "PROVIDER_ERROR",
        502,
        this.id,
      );
    } finally {
      clearTimeout(timeout);
    }
  },

  async *stream({ history, message, model, signal, maxOutputTokens, timeoutMs, apiKey: apiKeyOverride, strictByok }): AsyncGenerator<AIStreamEvent> {
    const apiKey = strictByok
      ? apiKeyOverride?.trim()
      : (apiKeyOverride?.trim() || process.env.GEMINI_API_KEY?.trim());
    if (!apiKey) {
      throw new AIError(
        strictByok
          ? "Sua chave pessoal (BYOK) do Gemini não está disponível. Confira Configurações → IA."
          : "Configure GEMINI_API_KEY em .env.local para utilizar o Tutor IA.",
        "MISSING_API_KEY",
        503,
        this.id,
      );
    }
    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), timeoutMs ?? REQUEST_TIMEOUT_MS);
    let idleTimeout: ReturnType<typeof setTimeout> | undefined;
    const resetIdleTimeout = () => {
      if (idleTimeout) clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => timeoutController.abort(), STREAM_IDLE_TIMEOUT_MS);
    };
    resetIdleTimeout();
    const requestSignal = signal ? AbortSignal.any([signal, timeoutController.signal]) : timeoutController.signal;
    let text = "";
    let usage: AIResponse["usage"];
    let lastResponse: GeminiResponse | undefined;

    try {
      const [activeModel] = await modelCandidates(apiKey, model, requestSignal);
      if (!activeModel) throw new AIError("Nenhum modelo compatível encontrado no Gemini.", "PROVIDER_UNAVAILABLE", 503, this.id);
      const outputLimit = Math.min(maxOutputTokens ?? activeModel.outputTokenLimit ?? 8_192, activeModel.outputTokenLimit ?? Number.MAX_SAFE_INTEGER);
      const thinkingConfig = thinkingConfigForModel(activeModel.name);
      const response = await fetchWithBackoff(`${API_URL}/${activeModel.name}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [...toGeminiContent(history), { role: "user", parts: [{ text: message.trim() }] }],
          generationConfig: { maxOutputTokens: outputLimit, ...(thinkingConfig ? { thinkingConfig } : {}) },
        }),
        cache: "no-store",
      }, requestSignal);
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => null) as GeminiResponse | null;
        throw new AIError(data?.error?.message ?? "O Gemini não conseguiu iniciar o streaming.", "PROVIDER_ERROR", response.status || 502, this.id);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = splitGeminiSSEEvents(buffer);
        buffer = parsed.remainder;
        for (const event of parsed.events) {
          const data = parseGeminiSSEEvent(event);
          if (!data) continue;
          lastResponse = data;
          const delta = data.candidates?.[0]?.content?.parts?.filter((part) => part.thought !== true).map((part) => part.text ?? "").join("") ?? "";
          if (delta) {
            text += delta;
            resetIdleTimeout();
            yield { type: "delta", text: delta };
          }
          const chunkUsage = normalizeGeminiUsage(data.usageMetadata);
          if (chunkUsage) {
            usage = {
              inputTokens: chunkUsage.inputTokens ?? usage?.inputTokens,
              outputTokens: chunkUsage.outputTokens ?? usage?.outputTokens,
              totalTokens: chunkUsage.totalTokens ?? usage?.totalTokens,
              source: "provider",
            };
          }
        }
      }
      buffer += decoder.decode();
      const finalEvents = splitGeminiSSEEvents(buffer, true).events;
      for (const event of finalEvents) {
        const data = parseGeminiSSEEvent(event);
        if (!data) continue;
        lastResponse = data;
        const delta = data.candidates?.[0]?.content?.parts?.filter((part) => part.thought !== true).map((part) => part.text ?? "").join("") ?? "";
        if (delta) {
          text += delta;
          resetIdleTimeout();
          yield { type: "delta", text: delta };
        }
        const chunkUsage = normalizeGeminiUsage(data.usageMetadata);
        if (chunkUsage) {
          usage = {
            inputTokens: chunkUsage.inputTokens ?? usage?.inputTokens,
            outputTokens: chunkUsage.outputTokens ?? usage?.outputTokens,
            totalTokens: chunkUsage.totalTokens ?? usage?.totalTokens,
            source: "provider",
          };
        }
      }
      if (!text.trim()) {
        const reason = responseReason(lastResponse, "PARSE");
        logGeminiPayload("empty stream response", { finishReason: lastResponse?.candidates?.[0]?.finishReason, blockReason: lastResponse?.promptFeedback?.blockReason, thoughtsTokenCount: lastResponse?.usageMetadata?.thoughtsTokenCount, payload: lastResponse ?? buffer });
        throw new AIError(`O Gemini retornou uma resposta vazia (${reason}).`, "INVALID_RESPONSE", 502, this.id);
      }
      yield { type: "done", response: { provider: this.id, model: activeModel.name, text: text.trim(), usage } };
    } catch (error) {
      if (error instanceof AIError) throw error;
      if (requestSignal.aborted) throw new AIError("A IA demorou demais para responder. Tente novamente.", "TIMEOUT", 504, this.id);
      throw new AIError("Não foi possível conectar ao Gemini.", "PROVIDER_ERROR", 502, this.id);
    } finally {
      clearTimeout(timeout);
      if (idleTimeout) clearTimeout(idleTimeout);
    }
  },
};
