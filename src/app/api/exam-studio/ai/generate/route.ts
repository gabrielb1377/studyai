import { NextResponse } from "next/server";
import { quotaBlockedResponse, withAIQuota } from "@/server/ai/QuotaMiddleware";
import { runExamAIOperation } from "@/server/exam-studio/ai/ExamAIOperations";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { EX1D_LIMITS, type ExamGenerationRequest } from "@/features/exam-studio/ai/contracts";
import {
  defaultProviderCaller,
  executeExamGeneration,
  validateExamGenerationRequest,
} from "@/server/exam-studio/ai/ExamAIExecutor";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let validatedReq: ExamGenerationRequest | null = null;

  return withAIQuota(
    request,
    async () => NextResponse.json({ error: "INVALID_EXECUTION_PATH" }, { status: 500 }),
    {
      history: [],
      message: "EX-1D exam generation",
      maxBytes: 128 * 1024,
      routingPolicy: "smart",
      task: {
        category: "question_generation",
        requiredCapabilities: ["structured_text"],
        estimatedInputTokens: 600,
        maxOutputTokens: EX1D_LIMITS.maxGenerateOutputTokens,
      },
      validate: (body) => {
        const res = validateExamGenerationRequest(body);
        if (!res.ok) return res.error;
        validatedReq = res.value;
        return null;
      },
      executeSkill: async (aiRequest, shared, assertActive) => {
        const owner = aiRequest.requestOwner;
        if (!owner || !validatedReq) {
          return NextResponse.json({ code: "INVALID_REQUEST", error: "Sessão ou requisição inválida." }, { status: 400 });
        }

        const limit = await rateLimitStrict(`exam-studio:ai:generate:${owner}`, 30, 60_000);
        if (!limit.allowed) {
          const denied = rateLimitRejection(limit, "Limite de geração de provas atingido. Aguarde um instante.");
          denied.headers.set("Cache-Control", "private, no-store");
          return denied;
        }

        const provider = aiRequest.fallbackConsent?.provider ?? aiRequest.provider ?? aiRequest.routingDecision?.provider ?? "gemini";
        const model = aiRequest.fallbackConsent?.model ?? aiRequest.model ?? aiRequest.models?.[provider] ?? aiRequest.routingDecision?.model;

        const generation = validatedReq;
        const outcome = await runExamAIOperation(owner, "generate", generation.requestId, aiRequest.fallbackConsent, request.signal, (signal, quotaAdapter) => executeExamGeneration({
          userId: owner,
          request: generation,
          shared,
          credentialOrigin: aiRequest.credentialOrigin ?? (shared ? "shared" : "local"),
          provider,
          model,
          signal,
          assertActive,
          quotaAdapter,
          callProvider: defaultProviderCaller({ ...aiRequest, requestId: generation.requestId }, "question_generation"),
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
