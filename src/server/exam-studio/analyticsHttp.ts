import "server-only";

import { NextResponse } from "next/server";
import { apiError, requireActiveSession, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { AttemptError } from "./ExamAttemptStore";
import { ExamAnalyticsStore } from "./ExamAnalyticsStore";
import { ExamStudioError, resourceId } from "./validation";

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

export async function applicationAnalyticsEndpoint(request: Request, params: Promise<{ id: string }>) {
  try {
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:analytics:${user.sub}`, 120, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de consultar as análises.");
    const applicationId = resourceId((await params).id, "applicationId");
    const data = await ExamAnalyticsStore.getApplicationAnalytics(user.sub, user.sessionId, applicationId);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}
