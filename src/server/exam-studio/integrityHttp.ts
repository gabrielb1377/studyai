import "server-only";
import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { isIntegrityEventType, validateIntegrityEvent, validateIntegrityReview } from "@/features/exam-studio/integrity/contracts";
import { AttemptError } from "./ExamAttemptStore";
import { IntegrityStore } from "./IntegrityStore";
import { ExamStudioError, resourceId } from "./validation";

const reply = (value: unknown, status = 200) => NextResponse.json(value, {status, headers: {"Cache-Control": "private, no-store"}});

export async function integrityEndpoint(request: Request, params: Promise<{id: string; attemptId?: string}>, action: "events" | "timeline" | "review") {
  try {
    if (request.method !== "GET") requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    const rate = await rateLimitStrict(`exam-studio:integrity:${user.sub}`, 120, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de repetir a operação.");
    const path = await params;
    const applicationId = resourceId(path.id, "applicationId");
    let result: unknown;
    if (action === "timeline" && request.method === "GET") {
      result = await IntegrityStore.timeline(user.sub, user.sessionId, applicationId);
    } else {
      const attemptId = resourceId(path.attemptId, "attemptId");
      const body: unknown = await jsonBody(request, 4096);
      if (action === "events" && validateIntegrityEvent(body) && isIntegrityEventType(body.eventType)) {
        result = await IntegrityStore.record(user.sub, user.sessionId, applicationId, attemptId, body.eventType, body.clientTimestamp);
      } else if (action === "review" && validateIntegrityReview(body)) {
        result = await IntegrityStore.review(user.sub, user.sessionId, applicationId, attemptId, body.status, body.rationale);
      } else throw new AttemptError("INVALID_INPUT", 400);
    }
    await requireActiveSession(request, user, true);
    return reply(result);
  } catch (error) {
    if (error instanceof AttemptError || error instanceof ExamStudioError) return reply({error: error.code}, error.status);
    if (error instanceof Response) {const response = apiError(error); response.headers.set("Cache-Control", "private, no-store"); return response;}
    return reply({error: "UNAVAILABLE"}, 503);
  }
}
