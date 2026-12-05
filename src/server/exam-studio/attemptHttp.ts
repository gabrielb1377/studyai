import "server-only";

import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { AttemptError, ExamAttemptStore } from "./ExamAttemptStore";
import { ExamStudioError, identifier, integer, object, resourceId } from "./validation";

function reply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function attemptEndpoint(request: Request, params: Promise<{ id: string; attemptId?: string }>) {
  try {
    if (request.method !== "GET") requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const limit = await rateLimitStrict(`exam-studio:attempt:${user.sub}`, 120, 60_000);
    if (!limit.allowed) {
      const response = rateLimitRejection(limit, "Aguarde antes de repetir a operação.");
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    const path = await params;
    const applicationId = resourceId(path.id, "applicationId");
    let result;
    if (request.method === "GET" && !path.attemptId) {
      result = await ExamAttemptStore.latest(user.sub, user.sessionId, applicationId);
    } else if (request.method === "POST" && !path.attemptId) {
      const data = object(await jsonBody(request, 4 * 1024), ["requestId"]);
      result = await ExamAttemptStore.start(user.sub, user.sessionId, applicationId, identifier(data.requestId, "requestId"));
    } else {
      const attemptId = resourceId(path.attemptId, "attemptId");
      if (request.method === "GET") {
        result = await ExamAttemptStore.read(user.sub, user.sessionId, applicationId, attemptId);
      } else {
        const data = object(await jsonBody(request, 512 * 1024), ["requestId", "expectedRevision", "action", "answers"]);
        const requestId = identifier(data.requestId, "requestId");
        const revision = integer(data.expectedRevision, "expectedRevision");
        if (data.action !== "save" && data.action !== "submit") throw new AttemptError("INVALID_INPUT", 400);
        if (data.action === "save" && (!data.answers || typeof data.answers !== "object" || Array.isArray(data.answers))) {
          throw new AttemptError("INVALID_INPUT", 400);
        }
        if (data.action === "submit" && data.answers !== undefined) throw new AttemptError("INVALID_INPUT", 400);
        result = await ExamAttemptStore.write(user.sub, user.sessionId, applicationId, attemptId, requestId, revision,
          data.action, data.answers as Record<string, unknown> | undefined);
      }
    }
    await requireActiveSession(request, user, true);
    return reply(result);
  } catch (error) {
    if (error instanceof AttemptError) return reply({ error: error.code, currentRevision: error.revision }, error.status);
    if (error instanceof ExamStudioError) return reply({ error: error.code, field: error.field }, error.status);
    if (error instanceof Response) {
      const response = apiError(error);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    return reply({ error: "UNAVAILABLE" }, 503);
  }
}
