import { NextResponse } from "next/server";
import { feedbackCategories, feedbackContextPath, feedbackPriorities, feedbackReasons, feedbackStatuses, hasFeedbackKey } from "@/features/feedback/contracts";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { FeedbackStore } from "@/server/feedback/FeedbackStore";
import { rateLimitStrict } from "@/server/security/RateLimit";

export const dynamic = "force-dynamic";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "private, no-store" };
const respond = (value: unknown, status = 200) => NextResponse.json(value, { status, headers });
const fail = (error: string, status = 400) => respond({ error }, status);
const missing = () => fail("Relato não encontrado.", 404);

function handleError(error: unknown) {
  if (error instanceof Response) {
    const response = apiError(error);
    response.headers.set("Cache-Control", headers["Cache-Control"]);
    return response;
  }
  return fail("A Central de Feedback está temporariamente indisponível.", 503);
}

function clean(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max);
}

async function session(request: Request, write = false) {
  if (write) requireCsrf(request);
  const { sub } = await requireActiveSession(request);
  if (write || request.headers.has("x-studyai-session-user")) requireSessionOwner(request, sub);
  if (!hasPostgres({ allowMissing: true })) throw fail("O histórico de relatos exige o armazenamento de feedback.", 503);
  return { ownerId: sub, admin: (process.env.FEEDBACK_ADMIN_USER_IDS ?? "").split(",").some((id) => id.trim() === sub) };
}

async function limited(owner: string, action: string, max: number) {
  const limit = await rateLimitStrict(`feedback-reports:${action}:${owner}`, max, 10 * 60_000);
  if (limit.allowed) return;
  throw NextResponse.json({ error: "Aguarde antes de enviar outra solicitação." }, {
    status: limit.unavailable ? 503 : 429, headers: { ...headers, "Retry-After": String(limit.retryAfter ?? 60) },
  });
}

export async function GET(request: Request) {
  try {
    const actor = await session(request);
    const url = new URL(request.url);
    const admin = url.searchParams.get("scope") === "admin";
    if (admin && !actor.admin) return fail("Acesso restrito à administração.", 403);
    const scope = { ...actor, admin };
    const id = url.searchParams.get("id");
    if (id !== null) {
      if (!uuid.test(id)) return missing();
      const report = await FeedbackStore.detail(scope, id);
      return report ? respond({ report }) : missing();
    }
    const category = url.searchParams.get("category") ?? "";
    const status = url.searchParams.get("status") ?? "";
    const offset = Number(url.searchParams.get("offset") ?? 0);
    if ((category && !hasFeedbackKey(feedbackCategories, category)) ||
        (status && !hasFeedbackKey(feedbackStatuses, status)) ||
        !Number.isSafeInteger(offset) || offset < 0 || offset > 10000) return fail("Filtros inválidos.");
    const list = await FeedbackStore.list(scope, { category, status, offset, search: clean(url.searchParams.get("q"), 120) });
    return respond({ ...list, canAdmin: actor.admin });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { ownerId } = await session(request, true);
    const body = await jsonBody<Record<string, unknown> | null>(request, 24 * 1024);
    if (!body || typeof body.id !== "string" || !uuid.test(body.id) || !hasFeedbackKey(feedbackCategories, body.category)) return fail("Categoria ou identificador inválido.");
    const title = clean(body.title, 120);
    const description = clean(body.description, 4000);
    if (title.length < 3 || description.length < 10) return fail("Informe um título e uma descrição com pelo menos 10 caracteres.");
    await limited(ownerId, "create", 10);
    const ai = body.category === "ai";
    const result = await FeedbackStore.create(ownerId, body.id, body.category, title, {
      description,
      steps: clean(body.steps, 2000), expected: clean(body.expected, 2000), observed: clean(body.observed, 2000),
      path: typeof body.path === "string" ? feedbackContextPath(body.path) : "",
      ...(ai && (body.assistant === "tutor" || body.assistant === "professor") ? { assistant: body.assistant } : {}),
      ...(ai && (body.rating === "positive" || body.rating === "negative") ? { rating: body.rating } : {}),
      ...(ai && hasFeedbackKey(feedbackReasons, body.reason) ? { reason: body.reason } : {}),
    });
    if (!result) return fail("Identificador de envio indisponível. Abra um novo relato.", 409);
    return respond({ report: result.report }, result.created ? 201 : 200);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await session(request, true);
    if (!actor.admin) return fail("Acesso restrito à administração.", 403);
    const body = await jsonBody<Record<string, unknown> | null>(request, 12 * 1024);
    if (!body || typeof body.id !== "string" || !uuid.test(body.id) || !Number.isSafeInteger(body.revision) ||
        !hasFeedbackKey(feedbackStatuses, body.status) || !hasFeedbackKey(feedbackPriorities, body.priority)) return fail("Atualização inválida.");
    const duplicateOf = clean(body.duplicateOf, 36) || null;
    if (duplicateOf && (!uuid.test(duplicateOf) || duplicateOf === body.id)) return fail("Relato duplicado inválido.");
    await limited(actor.ownerId, "manage", 60);
    const result = await FeedbackStore.update(actor.ownerId, body.id, {
      revision: Number(body.revision), status: body.status, priority: body.priority, duplicateOf,
      reply: clean(body.reply, 2000), privateNote: clean(body.privateNote, 2000),
    });
    if (result === "missing") return missing();
    if (result === "invalid") return fail("O relato indicado como duplicado não existe.");
    if (result === "conflict") return fail("O relato foi atualizado. Reabra-o e revise as alterações.", 409);
    return respond({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { ownerId } = await session(request, true);
    const id = new URL(request.url).searchParams.get("id");
    if (!id || !uuid.test(id)) return missing();
    await limited(ownerId, "withdraw", 20);
    return await FeedbackStore.withdraw(ownerId, id) ? respond({ ok: true }) : missing();
  } catch (error) {
    return handleError(error);
  }
}
