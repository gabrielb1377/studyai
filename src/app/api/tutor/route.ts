import { NextResponse } from "next/server";
import { AIService } from "@/features/ai/AIService";
import { jsonBody } from "@/server/auth/http";
import { normalizeAIError } from "@/features/ai/AIErrors";
import {
  isAIModelPreferences,
  isAIProviderId,
  isAISelectionMode,
  type AIFallbackConsent,
  type AIModelPreferences,
  type AIProviderId,
  type AISelectionMode,
} from "@/features/ai/AIProvider";
import { PromptBuilder } from "@/features/ai/PromptBuilder";
import { isRetrievedChunk } from "@/features/retrieval/retrieval-validation";
import type { TutorMessage } from "@/types/tutor";
import type { TutorStudyContext } from "@/types/tutor-context";
import type { RetrievedChunk } from "@/features/retrieval/RetrievalTypes";
import { isTutorStudyContext } from "@/features/tutor/utils/tutor-context-validation";
import { TokenCounter } from "@/features/ai/TokenCounter";
import type { TeacherRequest } from "@/features/teacher/types";
import { isTeacherRequest } from "@/features/teacher/teacher-validation";
import { withAIQuota } from "@/server/ai/QuotaMiddleware";
import { AIRouter } from "@/features/ai/AIRouter";
import { isTutorAdaptation, prepareTutorSkill, type TutorAdaptation } from "@/server/ai/TutorSkillExecution";
import { isPolishSkillRequest, type PolishSkillRequest } from "@/features/ai/skills/polish/request";

export const runtime = "nodejs";

type TutorRequest = {
  history: Array<Pick<TutorMessage, "content" | "role">>;
  message: string;
  context?: TutorStudyContext;
  chunks?: RetrievedChunk[];
  model?: string;
  models?: AIModelPreferences;
  mode?: AISelectionMode;
  provider?: AIProviderId;
  stream?: boolean;
  teaching?: TeacherRequest;
  requestId: string;
  fallbackConsent?: AIFallbackConsent;
  adaptation?: TutorAdaptation;
  skillRequest?: PolishSkillRequest;
};

function isFallbackConsent(value: unknown, requestId: string) : value is AIFallbackConsent {
  if (value === undefined) return true;
  if (typeof value !== "object" || value === null) return false;
  const consent = value as Partial<AIFallbackConsent>;
  return consent.requestId === requestId &&
    isAIProviderId(consent.originalProvider) &&
    isAIProviderId(consent.provider) &&
    consent.provider !== consent.originalProvider &&
    typeof consent.model === "string" && consent.model.trim().length > 0;
}

function isTutorRequest(value: unknown): value is TutorRequest {
  if (typeof value !== "object" || value === null) return false;
  const request = value as Partial<TutorRequest>;
  return typeof request.message === "string" && request.message.trim().length > 0 &&
    typeof request.requestId === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(request.requestId) &&
    isFallbackConsent(request.fallbackConsent, request.requestId) &&
    isTutorAdaptation(request.adaptation) &&
    (request.skillRequest === undefined || isPolishSkillRequest(request.skillRequest)) &&
    (request.model === undefined || (typeof request.model === "string" && request.model.trim().length > 0)) &&
    isAIModelPreferences(request.models) &&
    (request.mode === undefined || isAISelectionMode(request.mode)) &&
    (request.provider === undefined || isAIProviderId(request.provider)) &&
    (request.stream === undefined || typeof request.stream === "boolean") &&
    (request.teaching === undefined || isTeacherRequest(request.teaching)) &&
    (request.context === undefined || isTutorStudyContext(request.context)) &&
    (request.chunks === undefined || (
      Array.isArray(request.chunks) && request.chunks.length <= 10 &&
      request.chunks.every(isRetrievedChunk)
    )) &&
    Array.isArray(request.history) && request.history.every((message) =>
      typeof message === "object" && message !== null &&
      (message.role === "assistant" || message.role === "user") &&
      typeof message.content === "string",
    );
}

export async function POST(request: Request) {
  // Clone para validar sem consumir o corpo que `withAIQuota` lerá em seguida.
  const parsed = await jsonBody<unknown>(request.clone(), 256 * 1024).catch((error: unknown) => error);
  if (parsed instanceof Response) {
    return new NextResponse(parsed.body, { status: parsed.status, headers: parsed.headers });
  }
  const body: unknown = parsed;
  if (!isTutorRequest(body)) {
    return NextResponse.json(
      { code: "INVALID_REQUEST", error: "Mensagem ou histórico inválido." },
      { status: 400 }
    );
  }

  const prompt = PromptBuilder.contextual({
    question: body.message,
    history: body.history,
    studyContext: body.context,
    chunks: body.chunks,
    teaching: body.teaching,
  });
  const task = AIRouter.describeTutorTask({
    message: body.message,
    history: body.history,
    promptTokens: prompt.metrics.promptTokens,
    contextTokens: prompt.metrics.contextTokens,
  });

  return withAIQuota(request, async (request, aiRequest) => {
    try {
      if (body.stream) {
        const encoder = new TextEncoder();
        const cancellation = new AbortController();
        const signal = AbortSignal.any([request.signal, cancellation.signal]);
        const stream = new ReadableStream<Uint8Array>({
          cancel() { cancellation.abort(); },
          async start(controller) {
            try {
              for await (const event of AIService.stream({ ...aiRequest, signal, fallbackPolicy: "consent" })) {
                if (signal.aborted) break;
                const payload = event.type === "done"
                  ? {
                      ...event,
                      response: {
                        ...event.response,
                        usage: {
                          ...event.response.usage,
                          estimated: event.response.usage?.inputTokens === undefined || event.response.usage?.outputTokens === undefined,
                          inputTokens: event.response.usage?.inputTokens ?? prompt.metrics.promptTokens,
                          outputTokens: event.response.usage?.outputTokens ?? TokenCounter.estimate(event.response.text),
                          totalTokens: event.response.usage?.totalTokens ?? prompt.metrics.promptTokens + TokenCounter.estimate(event.response.text),
                          contextTokens: prompt.metrics.contextTokens,
                          historyTokens: prompt.metrics.compressedHistoryTokens,
                          chunkTokens: prompt.metrics.chunkTokens,
                          contextLimited: prompt.metrics.removedMessages > 0 || prompt.metrics.removedChunks > 0,
                        },
                      },
                    }
                  : event;
                controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
              }
            } catch (error) {
              const normalized = normalizeAIError(error, "Erro inesperado ao consultar o Tutor IA.");
              if (!signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify({ type: "error", ...normalized.body })}\n`));
            } finally {
              if (!cancellation.signal.aborted) controller.close();
            }
          },
        });
        return new Response(stream, {
          headers: {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
          },
        });
      }
      const response = await AIService.generate({ ...aiRequest, signal: request.signal, fallbackPolicy: "consent" });
      const outputTokens = response.usage?.outputTokens ?? TokenCounter.estimate(response.text);
      return NextResponse.json({
        ...response,
        usage: {
          ...response.usage,
          estimated: response.usage?.inputTokens === undefined || response.usage?.outputTokens === undefined,
          inputTokens: response.usage?.inputTokens ?? prompt.metrics.promptTokens,
          outputTokens,
          totalTokens: response.usage?.totalTokens ?? prompt.metrics.promptTokens + outputTokens,
          contextTokens: prompt.metrics.contextTokens,
          historyTokens: prompt.metrics.compressedHistoryTokens,
          chunkTokens: prompt.metrics.chunkTokens,
          contextLimited: prompt.metrics.removedMessages > 0 || prompt.metrics.removedChunks > 0,
        },
      });
    } catch (error) {
      const normalized = normalizeAIError(error, "Erro inesperado ao consultar o Tutor IA.");
      return NextResponse.json(normalized.body, { status: normalized.status });
    }
  }, {
    history: prompt.history,
    message: prompt.message,
    task,
    routingPolicy: "smart",
    executeSkill: prepareTutorSkill(body, request.signal),
  });
}
