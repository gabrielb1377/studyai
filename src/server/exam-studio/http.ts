import "server-only";

import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { ExamStudioStore } from "./ExamStudioStore";
import { ExamStudioError, identifier, integer, object, parseExam, parseList, parseQuestion, resourceId } from "./validation";

type Resource = "questions" | "exams";
type Reply = { data: unknown; status?: number };
const MAX_BODY = 256 * 1024;

function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function execute(request: Request, action: (owner: string) => Promise<Reply>) {
  try {
    const write = request.method !== "GET";
    if (write) requireCsrf(request);
    const { sub } = await requireActiveSession(request);
    requireSessionOwner(request, sub);
    if (!hasPostgres({ allowMissing: true })) return response({ error: "EXAM_STUDIO_UNAVAILABLE" }, 503);
    const limit = await rateLimitStrict(`exam-studio:${write ? "write" : "read"}:${sub}`, write ? 90 : 180, 60_000);
    if (!limit.allowed) {
      const denied = rateLimitRejection(limit, "Aguarde antes de repetir a solicitação.");
      denied.headers.set("Cache-Control", "private, no-store");
      return denied;
    }
    const result = await action(sub);
    return response(result.data, result.status);
  } catch (error) {
    if (error instanceof ExamStudioError) {
      return response({ error: error.code, field: error.field, currentRevision: error.currentRevision }, error.status);
    }
    if (error instanceof Response) {
      const denial = apiError(error);
      denial.headers.set("Cache-Control", "private, no-store");
      return denial;
    }
    if (error && typeof error === "object" && "code" in error && error.code === "23503") {
      return response({ error: "INVALID_REFERENCE", field: "items.questionVersionId" }, 400);
    }
    return response({ error: "EXAM_STUDIO_UNAVAILABLE" }, 503);
  }
}

function creation(result: { data: unknown; created: boolean }): Reply {
  return { data: result.data, status: result.created ? 201 : 200 };
}

async function revisionBody(request: Request) {
  const raw = object(await jsonBody(request, MAX_BODY), ["expectedRevision", "idempotencyKey"]);
  return {
    expectedRevision: integer(raw.expectedRevision, "expectedRevision"),
    idempotencyKey: identifier(raw.idempotencyKey, "idempotencyKey"),
  };
}

export function collection(request: Request, resource: Resource) {
  return execute(request, async (owner) => {
    if (request.method === "GET") {
      const filters = parseList(new URL(request.url).searchParams);
      return { data: resource === "questions" ? await ExamStudioStore.listQuestions(owner, filters) : await ExamStudioStore.listExams(owner, filters) };
    }
    const { draft, idempotencyKey } = object(await jsonBody(request, MAX_BODY), ["draft", "idempotencyKey"]);
    const key = identifier(idempotencyKey, "idempotencyKey");
    return creation(resource === "questions"
      ? await ExamStudioStore.createQuestion(owner, key, parseQuestion(draft))
      : await ExamStudioStore.createExam(owner, key, parseExam(draft)));
  });
}

export function detail(request: Request, resource: Resource, params: Promise<{ id: string }>) {
  return execute(request, async (owner) => {
    const id = resourceId((await params).id);
    if (request.method === "GET") {
      return { data: resource === "questions" ? await ExamStudioStore.question(owner, id) : await ExamStudioStore.exam(owner, id) };
    }
    if (request.method === "DELETE") {
      const payload = object(await jsonBody(request, MAX_BODY), ["expectedRevision"]);
      const expected = integer(payload.expectedRevision, "expectedRevision");
      return { data: resource === "questions"
        ? await ExamStudioStore.saveQuestion(owner, id, expected, null)
        : await ExamStudioStore.saveExam(owner, id, expected, null) };
    }
    const raw: unknown = await jsonBody(request, MAX_BODY);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ExamStudioError("INVALID_INPUT", 400, "body");
    const { expectedRevision, ...draft } = raw as Record<string, unknown>;
    const expected = integer(expectedRevision, "expectedRevision");
    return { data: resource === "questions"
      ? await ExamStudioStore.saveQuestion(owner, id, expected, parseQuestion(draft))
      : await ExamStudioStore.saveExam(owner, id, expected, parseExam(draft)) };
  });
}

export function duplicate(request: Request, resource: Resource, params: Promise<{ id: string }>) {
  return execute(request, async (owner) => {
    const id = resourceId((await params).id);
    const operation = await revisionBody(request);
    return creation(resource === "questions"
      ? await ExamStudioStore.duplicateQuestion(owner, id, operation)
      : await ExamStudioStore.duplicateExam(owner, id, operation));
  });
}

export function approve(request: Request, params: Promise<{ id: string }>) {
  return execute(request, async (owner) => creation(
    await ExamStudioStore.approveQuestion(owner, resourceId((await params).id), await revisionBody(request)),
  ));
}

export function version(request: Request, params: Promise<{ id: string; versionId: string }>) {
  return execute(request, async (owner) => {
    const { id, versionId } = await params;
    return { data: await ExamStudioStore.questionVersion(owner, resourceId(id), resourceId(versionId, "versionId")) };
  });
}

export function preview(request: Request, params: Promise<{ id: string }>) {
  return execute(request, async (owner) => ({ data: await ExamStudioStore.preview(owner, resourceId((await params).id)) }));
}
