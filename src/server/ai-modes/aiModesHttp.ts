import "server-only";

import { NextResponse } from "next/server";
import { AIService } from "@/features/ai/AIService";
import { normalizeAIError } from "@/features/ai/AIErrors";
import { isAIModelPreferences, isAIProviderId, isAISelectionMode } from "@/features/ai/AIProvider";
import { requireActiveSession } from "@/server/auth/http";
import { withAIQuota } from "@/server/ai/QuotaMiddleware";
import {
  AI_MODE_DEFINITIONS,
  AI_MODE_LIMITS,
  aiModeById,
  auditEntry,
  buildModeSystemPrompt,
  buildModeUserMessage,
  catalogDigest,
  enabledAIModeIds,
  fallbackOutput,
  validateModeOutput,
  type AIModeDefinition,
} from "@/features/ai-modes/AIModeCatalog";
import { futureError, futureGuard, futureReply } from "@/server/future/futureHttp";

const RUN_FIELDS = ["modeId", "input", "sources", "provider", "model", "models", "mode", "requestId", "fallbackPolicy", "fallbackConsent", "stream"] as const;
const MAX_RUN_BYTES = 64 * 1024;

/** GET /api/ai-modes — catálogo auditável (somente leitura). */
export async function handleCatalog(request: Request) {
  try {
    const guard = await futureGuard(request, false, "ai-modes-catalog", 60, "Muitas consultas ao catálogo de modos.");
    if (guard.rejection) return guard.rejection;
    const enabled = enabledAIModeIds();
    const modes = AI_MODE_DEFINITIONS.filter((mode) => enabled.includes(mode.spec.id)).map(auditEntry);
    await requireActiveSession(request, guard.user, true);
    return futureReply({ enabled: enabled.length > 0, modes, catalogDigest: catalogDigest(enabled), limits: AI_MODE_LIMITS });
  } catch (error) {
    return futureError(error);
  }
}

interface RunInput {
  readonly definition: AIModeDefinition;
  readonly input: string;
  readonly sources: string[];
}

function parseRunBody(body: unknown, enabled: readonly string[]): RunInput | string {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "Corpo da requisição inválido.";
  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) if (!(RUN_FIELDS as readonly string[]).includes(key)) return `Campo desconhecido: ${key}.`;
  if (typeof record.modeId !== "string") return "Informe o modo.";
  const definition = aiModeById(record.modeId);
  if (!definition || !enabled.includes(record.modeId)) return "Modo indisponível.";
  if (typeof record.input !== "string") return "Informe o texto de entrada.";
  const input = record.input.trim();
  if (input.length < 10 || input.length > AI_MODE_LIMITS.input) return `Use de 10 a ${AI_MODE_LIMITS.input} caracteres.`;
  const sources: string[] = [];
  if (record.sources !== undefined) {
    if (!Array.isArray(record.sources) || record.sources.length > AI_MODE_LIMITS.sources) return `Use até ${AI_MODE_LIMITS.sources} fontes.`;
    for (const source of record.sources) {
      if (typeof source !== "string" || source.trim().length < 10 || source.length > AI_MODE_LIMITS.source) return `Cada fonte deve ter de 10 a ${AI_MODE_LIMITS.source} caracteres.`;
      sources.push(source.trim());
    }
  }
  if (definition.multiSource && sources.length < 2) return "Este modo exige ao menos duas fontes.";
  if (!definition.multiSource && sources.length > 0) return "Este modo não aceita fontes adicionais.";
  if (record.provider !== undefined && !isAIProviderId(record.provider)) return "Provedor inválido.";
  if (record.model !== undefined && (typeof record.model !== "string" || record.model.trim().length === 0 || record.model.length > 120)) return "Modelo inválido.";
  if (!isAIModelPreferences(record.models)) return "Preferências de modelo inválidas.";
  if (record.mode !== undefined && !isAISelectionMode(record.mode)) return "Modo de seleção inválido.";
  if (record.stream !== undefined && record.stream !== false) return "Modos de IA não usam streaming.";
  return { definition, input, sources };
}

/** POST /api/ai-modes/run — única reserva de quota; saída inválida vira resposta estática, sem segunda chamada. */
export async function handleRun(request: Request) {
  const enabled = enabledAIModeIds();
  if (enabled.length === 0) return futureReply({ error: "AI_MODES_DISABLED" }, 404);
  let parsed: RunInput | undefined;
  // `message` só é conhecida após a validação do corpo (que roda depois de CSRF/autenticação dentro do middleware).
  const prepared = {
    history: [] as { role: "user" | "assistant"; content: string }[],
    message: "",
    maxBytes: MAX_RUN_BYTES,
    validate: (body: unknown) => {
      const result = parseRunBody(body, enabled);
      if (typeof result === "string") return result;
      parsed = result;
      prepared.message = buildModeUserMessage(result.definition, result.input, result.sources);
      return null;
    },
  };
  return withAIQuota(
    request,
    async (req, aiRequest) => {
      const run = parsed!;
      try {
        const response = await AIService.generate({
          ...aiRequest,
          systemPrompt: buildModeSystemPrompt(run.definition),
          stream: false,
          maxOutputTokens: run.definition.spec.tokenBudget.output,
          signal: req.signal,
        });
        const validation = validateModeOutput(run.definition, response.text, run.sources.length);
        const fallbackUsed = !validation.valid;
        return futureReply({
          modeId: run.definition.spec.id,
          version: run.definition.spec.version,
          output: validation.valid ? validation.parsed : fallbackOutput(run.definition),
          fallbackUsed,
          errors: validation.valid ? [] : validation.errors,
          provider: response.provider,
          model: response.model,
        });
      } catch (error) {
        const normalized = normalizeAIError(error, "Erro inesperado ao executar o modo de IA.");
        const reply = NextResponse.json(normalized.body, { status: normalized.status });
        reply.headers.set("Cache-Control", "private, no-store");
        return reply;
      }
    },
    prepared,
  );
}
