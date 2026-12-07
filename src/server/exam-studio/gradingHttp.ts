import "server-only";

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { quotaBlockedResponse, withAIQuota } from "@/server/ai/QuotaMiddleware";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { defaultProviderCaller, executeAssistedGrading } from "@/server/exam-studio/ai/ExamAIExecutor";
import { runExamAIOperation } from "@/server/exam-studio/ai/ExamAIOperations";
import { validateManualGradeInput } from "@/features/exam-studio/grading/contracts";
import { AttemptError } from "./ExamAttemptStore";
import { ExamGradingStore } from "./ExamGradingStore";
import { ExamStudioError, identifier, object, resourceId } from "./validation";

function reply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

function handleError(error: unknown) {
  if (error instanceof AttemptError) return reply({ error: error.code }, error.status);
  if (error instanceof ExamStudioError) return reply({ error: error.code, field: error.field }, error.status);
  if (error instanceof Response) {
    const response = apiError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  return reply({ error: "UNAVAILABLE" }, 503);
}

export async function gradingOverviewEndpoint(request: Request, params: Promise<{ id: string }>) {
  try {
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:grading:${user.sub}`, 120, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de repetir a operação.");
    const applicationId = resourceId((await params).id, "applicationId");
    const data = await ExamGradingStore.organizerOverview(user.sub, user.sessionId, applicationId);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function manualGradeEndpoint(request: Request, params: Promise<{ id: string; attemptId: string }>) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:grading:${user.sub}`, 90, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de repetir a operação.");
    const { id, attemptId } = await params;
    const applicationId = resourceId(id, "applicationId");
    const validAttemptId = resourceId(attemptId, "attemptId");
    const raw = object(await jsonBody(request, 16 * 1024), ["itemId", "finalScore", "feedback"]);
    const itemId = identifier(raw.itemId, "itemId");
    const parsed = validateManualGradeInput(raw, 100_000);
    if (!parsed.ok) throw new AttemptError("INVALID_INPUT", 400);
    const saved = await ExamGradingStore.saveManualGrade(
      user.sub,
      user.sessionId,
      applicationId,
      validAttemptId,
      itemId,
      parsed.finalScore,
      parsed.feedback,
    );
    await requireActiveSession(request, user, true);
    return reply(saved);
  } catch (error) {
    return handleError(error);
  }
}

export async function releaseResultsEndpoint(request: Request, params: Promise<{ id: string }>) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:grading:${user.sub}`, 60, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de repetir a operação.");
    const applicationId = resourceId((await params).id, "applicationId");
    const raw = (await jsonBody(request, 16 * 1024).catch(() => ({}))) as { attemptIds?: unknown };
    let attemptIds: string[] | undefined;
    if (raw && typeof raw === "object" && "attemptIds" in raw && raw.attemptIds !== undefined) {
      if (!Array.isArray(raw.attemptIds) || raw.attemptIds.length > 200) throw new AttemptError("INVALID_INPUT", 400);
      attemptIds = raw.attemptIds.map((item) => resourceId(item, "attemptIds"));
    }
    const result = await ExamGradingStore.releaseResults(user.sub, user.sessionId, applicationId, attemptIds);
    await requireActiveSession(request, user, true);
    return reply(result);
  } catch (error) {
    return handleError(error);
  }
}

export async function participantResultEndpoint(request: Request, params: Promise<{ id: string; attemptId: string }>) {
  try {
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:result:${user.sub}`, 120, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de repetir a operação.");
    const { id, attemptId } = await params;
    const applicationId = resourceId(id, "applicationId");
    const validAttemptId = resourceId(attemptId, "attemptId");
    const data = await ExamGradingStore.participantResult(user.sub, user.sessionId, applicationId, validAttemptId);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function aiAssistAttemptGradeEndpoint(
  request: Request,
  params: Promise<{ id: string; attemptId: string }>,
) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:grading-ai:${user.sub}`, 20, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Limite de solicitações de correção assistida atingido.");

    const { id, attemptId } = await params;
    const applicationId = resourceId(id, "applicationId");
    const validAttemptId = resourceId(attemptId, "attemptId");
    const raw = object(await jsonBody(request, 8 * 1024), ["itemId", "requestId"]);
    const itemId = identifier(raw.itemId, "itemId");
    const requestId = raw.requestId ? identifier(raw.requestId, "requestId") : `ex2d-${randomUUID()}`;

    const prepared = await ExamGradingStore.prepareAiAssist(
      user.sub,
      user.sessionId,
      applicationId,
      validAttemptId,
      itemId,
    );

    const quotaRequest = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify({
        mode: "automatic",
      }),
      signal: request.signal,
    });

    const aiResponse = await withAIQuota(
      quotaRequest,
      async () => reply({ error: "INVALID_EXECUTION_PATH" }, 500),
      {
        history: [],
        message: prepared.question.prompt.slice(0, 1200),
        maxBytes: 16 * 1024,
        routingPolicy: "smart",
        mode: "automatic",
        task: {
          category: "correction_evaluation",
          requiredCapabilities: ["structured_text"],
          estimatedInputTokens: 500,
          maxOutputTokens: 1200,
        },
        executeSkill: async (aiRequest, shared, assertActive) => {
          const provider =
            aiRequest.fallbackConsent?.provider ??
            aiRequest.provider ??
            aiRequest.routingDecision?.provider ??
            "gemini";
          const model =
            aiRequest.fallbackConsent?.model ??
            aiRequest.model ??
            aiRequest.models?.[provider] ??
            aiRequest.routingDecision?.model;

          const outcome = await runExamAIOperation(
            user.sub,
            "grade",
            requestId,
            aiRequest.fallbackConsent,
            request.signal,
            (signal, quotaAdapter) =>
              executeAssistedGrading({
                userId: user.sub,
                request: {
                  requestId,
                  question: prepared.question,
                  answer: prepared.answer,
                  mode: "auto",
                },
                shared,
                credentialOrigin: aiRequest.credentialOrigin ?? (shared ? "shared" : "local"),
                provider,
                model,
                signal,
                assertActive,
                callProvider: defaultProviderCaller({ ...aiRequest, requestId }, "correction_evaluation"),
                quotaAdapter,
              }),
          );
          if (!outcome.ok) return quotaBlockedResponse(outcome.blockedQuota);
          const saved = await ExamGradingStore.saveAiSuggestion(
            user.sub,
            applicationId,
            validAttemptId,
            itemId,
            outcome.data,
          );
          return reply({ grade: saved, assist: outcome.data });
        },
      },
    );
    aiResponse.headers.set("Cache-Control", "private, no-store");
    return aiResponse;
  } catch (error) {
    return handleError(error);
  }
}
