import "server-only";

import { NextResponse } from "next/server";
import { EXTENSION_CONTEXT_KINDS } from "@/features/extensions/contracts";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { ExtensionError, ExtensionStore } from "./ExtensionStore";

function reply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

function handleError(error: unknown) {
  if (error instanceof ExtensionError) {
    return reply({ error: error.code, field: error.details?.field, errors: error.details?.errors }, error.status);
  }
  if (error instanceof Response) {
    const response = apiError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  return reply({ error: "UNAVAILABLE" }, 503);
}

type Params = Promise<{ id: string }>;

async function guard(request: Request, write: boolean, bucket: string, limit: number, message: string) {
  if (write) requireCsrf(request);
  const user = await requireActiveSession(request);
  requireSessionOwner(request, user.sub);
  if (!hasPostgres({ allowMissing: true })) throw new ExtensionError("UNAVAILABLE", 503);
  const rate = await rateLimitStrict(`extensions:${bucket}:${user.sub}`, limit, 60_000);
  if (!rate.allowed) return { user, rejection: rateLimitRejection(rate, message) };
  return { user, rejection: null };
}

function body(raw: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new ExtensionError("INVALID_INPUT", 400);
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) if (!allowed.includes(key)) throw new ExtensionError("INVALID_INPUT", 400, { field: key });
  return record;
}

export async function listExtensionsEndpoint(request: Request) {
  try {
    const { user, rejection } = await guard(request, false, "list", 120, "Aguarde antes de listar extensões.");
    if (rejection) return rejection;
    const data = await ExtensionStore.dashboard(user.sub, user.sessionId);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function importExtensionEndpoint(request: Request) {
  try {
    const { user, rejection } = await guard(request, true, "import", 20, "Aguarde antes de importar outro manifesto.");
    if (rejection) return rejection;
    const raw = body(await jsonBody(request, 48 * 1024), ["manifest"]);
    const result = await ExtensionStore.importManifest(user.sub, user.sessionId, raw.manifest);
    await requireActiveSession(request, user, true);
    return reply(result, result.created ? 201 : 200);
  } catch (error) {
    return handleError(error);
  }
}

export async function getExtensionEndpoint(request: Request, params: Params) {
  try {
    const { user, rejection } = await guard(request, false, "get", 240, "Muitas consultas à extensão.");
    if (rejection) return rejection;
    const { id } = await params;
    const data = await ExtensionStore.get(user.sub, user.sessionId, id);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function permissionsEndpoint(request: Request, params: Params) {
  try {
    const { user, rejection } = await guard(request, true, "permissions", 60, "Aguarde antes de alterar permissões.");
    if (rejection) return rejection;
    const { id } = await params;
    const raw = body(await jsonBody(request, 8 * 1024), ["action", "scopes", "acceptUnsignedRisk"]);
    if (raw.action !== "grant" && raw.action !== "revoke") throw new ExtensionError("INVALID_INPUT", 400, { field: "action" });
    const scopes = raw.scopes === undefined ? [] : raw.scopes;
    if (!Array.isArray(scopes) || scopes.length > 10 || scopes.some((scope) => typeof scope !== "string")) {
      throw new ExtensionError("INVALID_INPUT", 400, { field: "scopes" });
    }
    if (raw.action === "grant" && scopes.length === 0) throw new ExtensionError("INVALID_INPUT", 400, { field: "scopes" });
    if (raw.acceptUnsignedRisk !== undefined && typeof raw.acceptUnsignedRisk !== "boolean") {
      throw new ExtensionError("INVALID_INPUT", 400, { field: "acceptUnsignedRisk" });
    }
    const data = await ExtensionStore.setPermissions(user.sub, user.sessionId, id, {
      action: raw.action,
      scopes: scopes as string[],
      acceptUnsignedRisk: raw.acceptUnsignedRisk === true,
    });
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function toggleEndpoint(request: Request, params: Params) {
  try {
    const { user, rejection } = await guard(request, true, "toggle", 60, "Aguarde antes de alternar a extensão.");
    if (rejection) return rejection;
    const { id } = await params;
    const raw = body(await jsonBody(request, 1024), ["enabled"]);
    if (typeof raw.enabled !== "boolean") throw new ExtensionError("INVALID_INPUT", 400, { field: "enabled" });
    const data = await ExtensionStore.toggle(user.sub, user.sessionId, id, raw.enabled);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function executeEndpoint(request: Request, params: Params) {
  try {
    const { user, rejection } = await guard(request, true, "execute", 30, "Aguarde antes de executar novamente.");
    if (rejection) return rejection;
    const { id } = await params;
    const raw = body(await jsonBody(request, 96 * 1024), ["toolId", "input", "contextSource"]);
    if (typeof raw.toolId !== "string" || !/^[a-z][a-z0-9_]{1,31}$/.test(raw.toolId)) throw new ExtensionError("INVALID_INPUT", 400, { field: "toolId" });
    if (typeof raw.input !== "string") throw new ExtensionError("INVALID_INPUT", 400, { field: "input" });
    let contextSource: string | undefined;
    if (raw.contextSource !== undefined) {
      if (typeof raw.contextSource !== "string" || !(EXTENSION_CONTEXT_KINDS as readonly string[]).includes(raw.contextSource)) {
        throw new ExtensionError("INVALID_INPUT", 400, { field: "contextSource" });
      }
      contextSource = raw.contextSource;
    }
    const result = await ExtensionStore.execute(user.sub, user.sessionId, id, { toolId: raw.toolId, input: raw.input, contextSource });
    await requireActiveSession(request, user, true);
    return reply({ result });
  } catch (error) {
    return handleError(error);
  }
}
