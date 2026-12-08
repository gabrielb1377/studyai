import "server-only";

import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { FutureError } from "./FutureError";

export function futureReply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function futureError(error: unknown) {
  if (error instanceof FutureError) {
    return futureReply({ error: error.code, field: error.details?.field, message: error.details?.message, errors: error.details?.errors }, error.status);
  }
  if (error instanceof Response) {
    const response = apiError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  return futureReply({ error: "UNAVAILABLE" }, 503);
}

/** Autenticação ativa, CSRF em mutações, dono da sessão, banco disponível e limite por usuário. */
export async function futureGuard(request: Request, write: boolean, bucket: string, limit: number, message: string) {
  if (write) requireCsrf(request);
  const user = await requireActiveSession(request);
  requireSessionOwner(request, user.sub);
  if (!hasPostgres({ allowMissing: true })) throw new FutureError("UNAVAILABLE", 503);
  const rate = await rateLimitStrict(`future:${bucket}:${user.sub}`, limit, 60_000);
  if (!rate.allowed) return { user, rejection: rateLimitRejection(rate, message) };
  return { user, rejection: null };
}

export async function futureBody(request: Request, maxBytes: number, allowed: readonly string[]): Promise<Record<string, unknown>> {
  const raw = await jsonBody<unknown>(request, maxBytes);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new FutureError("INVALID_INPUT", 400);
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) if (!allowed.includes(key)) throw new FutureError("INVALID_INPUT", 400, { field: key });
  return record;
}
