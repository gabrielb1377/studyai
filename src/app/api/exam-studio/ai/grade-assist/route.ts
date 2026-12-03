import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { quotaBlockedResponse, withAIQuota } from "@/server/ai/QuotaMiddleware";
import { examAIRequestId, runExamAIOperation } from "@/server/exam-studio/ai/ExamAIOperations";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { EX1D_LIMITS, type GradeAssistRequest } from "@/features/exam-studio/ai/contracts";
import { buildManualGradeResult, clampIntegerUnits, evaluateDeterministically } from "@/features/exam-studio/ai/deterministicGrader";
import { defaultProviderCaller, executeAssistedGrading } from "@/server/exam-studio/ai/ExamAIExecutor";
import { ExamStudioError, parseQuestion } from "@/server/exam-studio/validation";

export const runtime = "nodejs";

function validateGradeRequest(raw: unknown): { ok: true; value: GradeAssistRequest } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Payload de correção inválido." };
  }
  const data = raw as Partial<GradeAssistRequest>;
  if (!data.question || typeof data.question !== "object") {
    return { ok: false, error: "Questão obrigatória ausente." };
  }
  try {
    parseQuestion(data.question);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Questão fora do contrato EX-1A." };
  }
  if (data.requestId !== undefined && !examAIRequestId(data.requestId)) {
    return { ok: false, error: "Identificador de requisição inválido." };
  }
  const answer = data.answer ?? {};
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  const isText = (value: unknown) => typeof value === "string";
  const isOptional = (value: unknown, check: (value: unknown) => boolean) => value === undefined || check(value);
  const isTextList = (value: unknown) => Array.isArray(value) && value.every(isText);
  if (!isRecord(answer) ||
      ![answer.selectedOptionId, answer.textAnswer, answer.unit, answer.codeText, answer.justificationText]
        .every((value) => isOptional(value, isText)) ||
      !isOptional(answer.selectedOptionIds, isTextList) || !isOptional(answer.order, isTextList) ||
      !isOptional(answer.booleanValue, (value) => typeof value === "boolean") ||
      !isOptional(answer.numericValue, (value) => typeof value === "number" && Number.isFinite(value)) ||
      !isOptional(answer.blankAnswers, (value) => isRecord(value) && Object.values(value).every(isText)) ||
      !isOptional(answer.pairs, (value) => Array.isArray(value) &&
        value.every((pair) => isRecord(pair) && isText(pair.leftId) && isText(pair.rightId)))) {
    return { ok: false, error: "Resposta de correção inválida." };
  }
  const mode = data.mode ?? "auto";
  if (!["auto", "deterministic_only", "manual_only"].includes(mode)) {
    return { ok: false, error: "Modo de correção inválido." };
  }
  return {
    ok: true,
    value: {
      requestId: data.requestId,
      question: data.question,
      answer: answer,
      mode,
      manualScoreUnits: typeof data.manualScoreUnits === "number" ? data.manualScoreUnits : undefined,
      manualNote: typeof data.manualNote === "string" ? data.manualNote.slice(0, 1200) : undefined,
      provider: data.provider,
      model: data.model,
      providerMode: data.providerMode,
      fallbackConsent: data.fallbackConsent,
      skipCache: Boolean(data.skipCache),
    },
  };
}

export async function POST(request: Request) {
  // First check whether the request can be resolved purely deterministically or manually
  // (works even when NO AI provider is configured or available!)
  let parsedReq: GradeAssistRequest;
  try {
    const raw = await jsonBody<unknown>(request.clone(), 128 * 1024);
    const checked = validateGradeRequest(raw);
    if (!checked.ok) {
      return NextResponse.json({ code: "INVALID_REQUEST", error: checked.error }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    }
    parsedReq = checked.value;
  } catch (error) {
    if (error instanceof Response) return apiError(error);
    return NextResponse.json({ code: "INVALID_REQUEST", error: "JSON inválido." }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
  }

  const question = parseQuestion(parsedReq.question);
  const det = evaluateDeterministically(question, parsedReq.answer);
  const needsAi = parsedReq.mode === "auto" && !det.canFinalizeDeterministically;

  if (!needsAi) {
    try {
      requireCsrf(request);
      const { sub } = await requireActiveSession(request);
      requireSessionOwner(request, sub);
      const limit = await rateLimitStrict(`exam-studio:ai:grade:${sub}`, 90, 60_000);
      if (!limit.allowed) {
        const denied = rateLimitRejection(limit, "Limite de correções atingido.");
        denied.headers.set("Cache-Control", "private, no-store");
        return denied;
      }

      const data =
        parsedReq.mode === "manual_only"
          ? buildManualGradeResult(question, parsedReq.manualScoreUnits ?? 0, parsedReq.manualNote)
          : {
              ...det.result,
              ...(typeof parsedReq.manualScoreUnits === "number"
                ? {
                    manualComparison: {
                      manualUnits: clampIntegerUnits(parsedReq.manualScoreUnits, question.maxUnits),
                      deltaUnits: clampIntegerUnits(parsedReq.manualScoreUnits, question.maxUnits) - det.result.suggestedUnits,
                      note: parsedReq.manualNote?.trim() || undefined,
                    },
                  }
                : {}),
            };
      return NextResponse.json(data, { status: 200, headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      if (error instanceof ExamStudioError) {
        return NextResponse.json({ error: error.code, field: error.field }, { status: error.status, headers: { "Cache-Control": "private, no-store" } });
      }
      if (error instanceof Response) {
        const denied = apiError(error);
        denied.headers.set("Cache-Control", "private, no-store");
        return denied;
      }
      return NextResponse.json({ error: "GRADE_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
    }
  }

  // AI-assisted grading path goes strictly through withAIQuota governance
  return withAIQuota(
    request,
    async () => NextResponse.json({ error: "INVALID_EXECUTION_PATH" }, { status: 500 }),
    {
      history: [],
      message: "EX-1D assisted grading",
      maxBytes: 128 * 1024,
      routingPolicy: "smart",
      mode: parsedReq.providerMode ?? "automatic",
      task: {
        category: "correction_evaluation",
        requiredCapabilities: ["structured_text"],
        estimatedInputTokens: 500,
        maxOutputTokens: EX1D_LIMITS.maxGradeOutputTokens,
      },
      executeSkill: async (aiRequest, shared, assertActive) => {
        const owner = aiRequest.requestOwner;
        if (!owner) {
          return NextResponse.json({ code: "INVALID_REQUEST", error: "Sessão inválida." }, { status: 400 });
        }
        const limit = await rateLimitStrict(`exam-studio:ai:grade:${owner}`, 40, 60_000);
        if (!limit.allowed) {
          const denied = rateLimitRejection(limit, "Limite de correções assistidas atingido.");
          denied.headers.set("Cache-Control", "private, no-store");
          return denied;
        }
        const provider = aiRequest.fallbackConsent?.provider ?? aiRequest.provider ?? aiRequest.routingDecision?.provider ?? "gemini";
        const model = aiRequest.fallbackConsent?.model ?? aiRequest.model ?? aiRequest.models?.[provider] ?? aiRequest.routingDecision?.model;

        const requestId = parsedReq.requestId ?? randomUUID();
        const outcome = await runExamAIOperation(owner, "grade", requestId, aiRequest.fallbackConsent, request.signal, (signal, quotaAdapter) => executeAssistedGrading({
          userId: owner,
          request: { ...parsedReq, requestId },
          shared,
          credentialOrigin: aiRequest.credentialOrigin ?? (shared ? "shared" : "local"),
          provider,
          model,
          signal,
          assertActive,
          quotaAdapter,
          callProvider: defaultProviderCaller({ ...aiRequest, requestId }, "correction_evaluation"),
        }));

        if (!outcome.ok) {
          const response = quotaBlockedResponse(outcome.blockedQuota);
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }

        return NextResponse.json(outcome.data, {
          status: 200,
          headers: { "Cache-Control": "private, no-store" },
        });
      },
    },
  );
}
