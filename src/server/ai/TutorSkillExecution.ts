import "server-only";

import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { AIError } from "@/features/ai/AIErrors";
import { AIService } from "@/features/ai/AIService";
import { OutputValidator, SkillRegistry, isSkillsEnabled } from "@/features/ai/skills";
import { selectAdaptiveSkill } from "@/features/ai/skills/adaptive/AdaptiveSkillSelector";
import { SkillBudgetExecutor, type SkillProviderCallInput } from "@/features/ai/skills/SkillBudgetExecutor";
import type { RetrievedChunk } from "@/features/retrieval/RetrievalTypes";
import { parseMermaid } from "@/features/diagrams/parse/mermaid";
import { chatToolInstructions, getChatToolIntent } from "@/features/ai/tools/ChatToolIntent";
import { isToolsEnabled } from "@/features/ai/tools/config";
import type { ExplanationLevel } from "@/features/learning/memory/types";
import type { TeacherRequest } from "@/features/teacher/types";
import type { TutorStudyContext } from "@/types/tutor-context";
import type { AIMessage, AIResponse } from "@/features/ai/AIProvider";
import type { TutorBeginnerOutput } from "@/features/ai/skills/foundation/tutorBeginner";
import type { SocraticOutput } from "@/features/ai/skills/pilot/socratic";
import { quotaBlockedResponse, type QuotaAwareAIRequest } from "./QuotaMiddleware";
import { QuotaService } from "./QuotaService";

export type TutorAdaptation = { enabled: boolean; level?: ExplanationLevel };

export function isTutorAdaptation(value: unknown): value is TutorAdaptation | undefined {
  if (value === undefined) return true;
  if (!value || typeof value !== "object") return false;
  const { enabled, level } = value as Partial<TutorAdaptation>;
  return typeof enabled === "boolean" && (level === undefined ||
    level === "basic" || level === "intermediate" || level === "advanced" || level === "technical");
}

type ChatInput = {
  message: string;
  requestId: string;
  history: readonly AIMessage[];
  teaching?: TeacherRequest;
  context?: TutorStudyContext;
  chunks?: RetrievedChunk[];
  adaptation?: TutorAdaptation;
};

function validDiagram(text: string, action: TeacherRequest["action"]) {
  const source = OutputValidator.extractMermaid(text);
  if (/(?:%%|<|>|\bclick\b|\bhttps?:)/i.test(source.replaceAll("-->", ""))) return false;
  if (action === "flowchart") return /^flowchart\s+TD\b/i.test(source) && parseMermaid(source).ok;
  const [header, ...nodes] = source.split("\n").filter((line) => line.trim());
  return header?.trim() === "mindmap" && nodes.length > 0 &&
    nodes.every((line) => /^\s+[\p{L}\p{N}_][\p{L}\p{N}_ ()\[\].,!?:"'-]*$/u.test(line));
}

export function prepareTutorSkill(body: ChatInput, requestSignal: AbortSignal) {
  if (!isSkillsEnabled()) return undefined;
  const teaching = body.teaching;
  const toolsEnabled = isToolsEnabled();
  const flashcardsRequested = toolsEnabled && !teaching && Boolean(body.context) &&
    /^\s*(?:criar|gerar|preparar)\s+flashcards?\b/i.test(body.message);
  let readRequest: "performance" | "errors" | "doc_reader" | undefined;
  if (toolsEnabled && !teaching) {
    if (/^\s*(?:consultar|mostrar|ver)\s+(?:(?:meu|o)\s+)?desempenho\b/i.test(body.message)) readRequest = "performance";
    else if (/^\s*(?:consultar|mostrar|ver)\s+(?:(?:meu|o)\s+)?caderno de erros\b/i.test(body.message)) readRequest = "errors";
    else if (/^\s*ler\s+(?:a\s+)?página\s+\d+/i.test(body.message) && body.chunks?.length) readRequest = "doc_reader";
  }
  if (!teaching && !body.adaptation?.enabled && !flashcardsRequested && !readRequest) return undefined;
  const learning = body.context?.learning;
  const selection = selectAdaptiveSkill({
    personalizationEnabled: body.adaptation?.enabled ?? false,
    memoryEnabled: Boolean(body.adaptation?.enabled && body.adaptation.level),
    memorySettings: body.adaptation?.enabled && body.adaptation.level
      ? { enabled: true, explanationLevel: body.adaptation.level }
      : undefined,
    manualPreference: teaching && { action: teaching.action, level: teaching.level, method: teaching.method },
    knowledge: learning && Number.isFinite(learning.knowledge) && learning.knowledge >= 0 && learning.knowledge <= 100
      ? learning
      : undefined,
    availableContext: [
      "history",
      ...(body.context ? ["study" as const] : []),
      ...(body.chunks?.length ? ["chunks" as const] : []),
      ...(teaching?.selection ? ["selection" as const] : []),
    ],
  });
  const readSkill = readRequest === "doc_reader" ? "doc.analysis" : "gap.detection";
  const spec = flashcardsRequested
    ? SkillRegistry.get("technique.active-recall")
    : readRequest ? SkillRegistry.get(readSkill)
    : SkillRegistry.get(selection.skillId, selection.skillVersion);
  if (!spec || (!teaching && !flashcardsRequested && !readRequest && spec.id !== "tutor.beginner" && spec.id !== "technique.socratic")) return undefined;
  const reason = flashcardsRequested ? "Pedido de flashcards ou recordação ativa no estudo atual."
    : readRequest ? "Pedido explícito de consulta local." : selection.reasons.join(" ");
  const allowedTools = readRequest ? spec.allowedTools.filter((id) => id === readRequest) : spec.allowedTools;
  const toolInstructions = toolsEnabled ? chatToolInstructions(allowedTools) : "";
  const toolIntentFor = (text: string) => toolInstructions ? getChatToolIntent(text, allowedTools) : null;
  const instruction = teaching
    ? spec.buildInstruction?.({ request: teaching, options: { omitSelection: true } })
    : [
        spec.buildInstruction?.({}),
        `Nível da explicação: ${selection.suggestedLevelLabel}. Método: ${selection.suggestedMethodLabel}.`,
      ].filter(Boolean).join("\n");
  const inputs = teaching
    ? {
        mode: teaching.mode, action: teaching.action, level: teaching.level, method: teaching.method,
        question: body.message,
        ...(teaching.selection && spec.allowedContext.includes("selection")
          ? { selection: teaching.selection.text } : {}),
      }
    : flashcardsRequested
      ? { studyId: body.context?.studyId, topic: body.context?.topic, question: body.message.slice(0, 1000) }
    : readRequest
      ? { question: body.message.slice(0, 1000), referenceDate: new Date().toISOString(),
          ...(readRequest === "doc_reader" && { documentTitle: body.chunks?.[0]?.metadata.sourceName.slice(0, 200) }) }
    : spec.id === "technique.socratic"
      ? { topic: (body.context?.topic || body.message).slice(0, 200), currentQuestion: body.message.slice(0, 1000) }
      : { concept: (body.context?.topic || body.context?.title || body.message).slice(0, 200), question: body.message.slice(0, 1000) };

  return async (ai: QuotaAwareAIRequest, shared: boolean, assertActive: () => Promise<void>) => {
    const owner = ai.requestOwner;
    if (!owner) throw new AIError("Sessão de IA indisponível.", "PROVIDER_ERROR", 401);
    const provider = ai.fallbackConsent?.provider ?? ai.provider ?? "gemini";
    const model = ai.fallbackConsent?.model ?? ai.model ?? ai.models?.[provider];
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(65_000)]);
    // Consent keeps the client request ID. The shared ledger uses a separate ID per provider and attempt.
    const attemptId = `tutor-skill:${createHash("sha256").update(JSON.stringify([body.requestId, provider])).digest("hex")}`;

    const callProvider = async (attempt: SkillProviderCallInput): Promise<AIResponse> => {
      try {
        await assertActive();
        signal.throwIfAborted();
      } catch (error) {
        attempt.reportSettlement({ outcome: "cancelled", provider, model, providerContacted: false });
        throw error;
      }
      const cancellation = new AbortController();
      const attemptSignal = AbortSignal.any([signal, cancellation.signal]);
      const request = {
        ...ai,
        systemPrompt: attempt.systemPrompt,
        history: attempt.history,
        message: attempt.message,
        maxOutputTokens: attempt.maxOutputTokens,
        signal: attemptSignal,
        requireCompleteStream: true,
        skipResponseCache: true,
        onSettlement: attempt.reportSettlement,
        fallbackPolicy: "consent" as const,
      };
      const maxCharacters = Math.min(32_768, attempt.maxOutputTokens * 16);
      let characters = 0;
      for await (const event of AIService.stream(request)) {
        signal.throwIfAborted();
        if (event.type === "delta") {
          characters += event.text.length;
          if (characters <= maxCharacters) continue;
          cancellation.abort();
          throw new AIError("A resposta excedeu o limite da habilidade.", "INVALID_RESPONSE", 502, provider);
        }
        if (event.response.text.length > maxCharacters) {
          throw new AIError("A resposta excedeu o limite da habilidade.", "INVALID_RESPONSE", 502, provider);
        }
        await assertActive();
        signal.throwIfAborted();
        return event.response;
      }
      throw new AIError("A resposta terminou antes de ser concluída.", "INVALID_RESPONSE", 502, provider);
    };

    await assertActive();
    const result = await SkillBudgetExecutor.execute({
      skillId: spec.id,
      version: spec.version,
      userId: owner,
      requestId: attemptId,
      providerId: provider,
      model,
      apiKey: ai.apiKeys?.[provider],
      useSharedKeys: shared,
      emailVerified: ai.emailVerified,
      providerOutputLimit: ai.routingDecision?.maxOutputTokens ?? ai.task?.maxOutputTokens,
      instruction: [instruction, toolInstructions, readRequest && "Para este pedido, devolva somente a intenção da consulta local."].filter(Boolean).join("\n"),
      inputs: {
        ...inputs,
        ...(toolInstructions && body.context && spec.allowedContext.includes("study")
          ? { studyId: body.context.studyId } : {}),
        ...(toolInstructions && body.chunks?.length && spec.allowedContext.includes("chunks")
          ? { materialIds: [...new Set(body.chunks.map((chunk) => chunk.fileId))].slice(0, 10).join(", ") } : {}),
      },
      validateToolIntent: toolInstructions ? (text) => {
        if (toolIntentFor(text)) return true;
        if (/^\s*(?:\x60{3}json\s*)?\{/.test(text) && /"(?:tool|args)"\s*:/.test(text)) return false;
      } : undefined,
      context: { studyContext: body.context, chunks: body.chunks, history: body.history },
      signal,
      skipCache: Boolean(ai.fallbackConsent),
      propagateProviderErrors: true,
      quotaAdapter: {
        async reserveSharedBudget(userId, options) {
          await assertActive();
          signal.throwIfAborted();
          const quota = await QuotaService.reserveSharedBudget(userId, options);
          if (!quota.allowed) throw quotaBlockedResponse(quota);
          return quota;
        },
        reconcileReservation: QuotaService.reconcileReservation,
      },
      provider: async (attempt) => {
        const response = await callProvider(attempt);
        if (teaching && spec.output.type === "mermaid" && !toolIntentFor(response.text) && !validDiagram(response.text, teaching.action)) {
          return { ...response, text: "" };
        }
        return response;
      },
      contextualValidator: (parsed, compression) => {
        if (readRequest) return { valid: false, errors: ["Este pedido exige uma intenção de consulta local."] };
        if (spec.id !== "tutor.beginner" || compression.chunks.length) return { valid: true, errors: [] };
        const sources = (parsed as { sourceRefs?: string[] } | undefined)?.sourceRefs ?? [];
        return sources.every((source) => source.trim().toLowerCase() === "sem apoio no material")
          ? { valid: true, errors: [] }
          : { valid: false, errors: ["A resposta citou fontes sem material de apoio autorizado."] };
      },
    });
    await assertActive();
    signal.throwIfAborted();
    if (result.budgetExceeded) {
      throw new AIError("A pergunta e o contexto excedem o limite desta habilidade. Envie uma solicitação mais curta.", "INVALID_RESPONSE", 413);
    }
    const response = result.response;
    const toolIntent = result.toolIntent ? toolIntentFor(result.output) : null;
    if (!response && !result.fallbackUsed) {
      throw new AIError("Não foi possível validar a resposta desta habilidade. Tente novamente.", "INVALID_RESPONSE", 502, provider);
    }
    const explanation = spec.id === "tutor.beginner" ? result.parsed as TutorBeginnerOutput | undefined : undefined;
    const dialogue = spec.id === "technique.socratic" ? result.parsed as SocraticOutput | undefined : undefined;
    const content = explanation
      ? [
          ...explanation.definedTerms.map(({ term, definition }) => `${term} — ${definition}`),
          explanation.shortSteps.join("\n\n"),
          explanation.concreteExample,
          explanation.comprehensionCheck,
          ...explanation.sourceRefs.filter((ref) => ref !== "sem apoio no material"),
        ].join("\n\n")
      : dialogue
        ? [dialogue.understandingAssessment, dialogue.guidingQuestion, dialogue.hint].filter(Boolean).join("\n\n")
        : result.output;
    const text = toolIntent ? "O assistente sugeriu usar uma ferramenta."
      : readRequest ? "A consulta local ficou indisponível. Você pode continuar a conversa ou consultar o conteúdo no seu espaço de estudos."
      : result.success ? content : `A resposta do modelo não passou pela validação.\n\n${content}`;
    return NextResponse.json({
      provider: response?.provider ?? provider,
      model: response?.model ?? model,
      text,
      usage: result.cached ? { inputTokens: 0, outputTokens: 0, totalTokens: 0 } : response?.usage,
      execution: { ...response?.execution, cached: result.cached, adaptiveReason: reason },
      ...(toolIntent && { toolRequest: { intent: toolIntent, skillId: spec.id, skillVersion: spec.version } }),
    }, { headers: { "cache-control": "no-store" } });
  };
}
