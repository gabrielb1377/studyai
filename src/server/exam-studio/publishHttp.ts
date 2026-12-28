import "server-only";

import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import type { ExamExportFormat, ExamExportMode } from "@/features/exam-studio/publish/contracts";
import { ExamPublishStore } from "./ExamPublishStore";
import { ExamStudioError, identifier, integer, object, resourceId } from "./validation";

const MAX_BODY = 64 * 1024;

function jsonReply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function runAuthorized(request: Request, action: (owner: string) => Promise<Response>) {
  try {
    const write = request.method !== "GET";
    if (write) requireCsrf(request);
    const { sub } = await requireActiveSession(request);
    requireSessionOwner(request, sub);
    if (!hasPostgres({ allowMissing: true })) return jsonReply({ error: "EXAM_STUDIO_UNAVAILABLE" }, 503);
    const limit = await rateLimitStrict(`exam-studio:publish:${write ? "write" : "read"}:${sub}`, write ? 30 : 120, 60_000);
    if (!limit.allowed) {
      const denied = rateLimitRejection(limit, "Aguarde antes de repetir a solicitação.");
      denied.headers.set("Cache-Control", "private, no-store");
      return denied;
    }
    return await action(sub);
  } catch (error) {
    if (error instanceof ExamStudioError) {
      return jsonReply({ error: error.code, field: error.field, currentRevision: error.currentRevision }, error.status);
    }
    if (error instanceof Response) {
      const denial = apiError(error);
      denial.headers.set("Cache-Control", "private, no-store");
      return denial;
    }
    return jsonReply({ error: "EXAM_STUDIO_UNAVAILABLE" }, 503);
  }
}

export function publishEndpoint(request: Request, params: Promise<{ id: string }>) {
  return runAuthorized(request, async (owner) => {
    const examId = resourceId((await params).id);
    if (request.method === "GET") {
      return jsonReply(await ExamPublishStore.readiness(owner, examId));
    }
    const raw = object(await jsonBody(request, MAX_BODY), ["expectedRevision", "idempotencyKey", "approved", "releaseNotes"]);
    const expectedRevision = integer(raw.expectedRevision, "expectedRevision");
    const idempotencyKey = identifier(raw.idempotencyKey, "idempotencyKey");
    if (raw.approved !== true) {
      throw new ExamStudioError("INVALID_INPUT", 400, "approved");
    }
    let releaseNotes = "";
    if (raw.releaseNotes !== undefined) {
      if (typeof raw.releaseNotes !== "string" || raw.releaseNotes.length > 1000) {
        throw new ExamStudioError("INVALID_INPUT", 400, "releaseNotes");
      }
      releaseNotes = raw.releaseNotes;
    }
    const result = await ExamPublishStore.publishExam(owner, examId, {
      expectedRevision,
      idempotencyKey,
      approved: true,
      releaseNotes,
    });
    return jsonReply(result.data, result.created ? 201 : 200);
  });
}

export function versionsCollectionEndpoint(request: Request, params: Promise<{ id: string }>) {
  return runAuthorized(request, async (owner) => {
    const examId = resourceId((await params).id);
    const versions = await ExamPublishStore.listVersions(owner, examId);
    return jsonReply({ items: versions });
  });
}

export function versionDetailEndpoint(
  request: Request,
  params: Promise<{ id: string; versionId: string }>,
) {
  return runAuthorized(request, async (owner) => {
    const { id, versionId } = await params;
    const examId = resourceId(id);
    const validVersionId = resourceId(versionId, "versionId");
    const compareToRaw = new URL(request.url).searchParams.get("compareTo");
    const compareTo = compareToRaw
      ? (compareToRaw === "draft" ? "draft" : resourceId(compareToRaw, "compareTo"))
      : undefined;
    return jsonReply(await ExamPublishStore.versionDetail(owner, examId, validVersionId, compareTo));
  });
}

export function versionExportEndpoint(
  request: Request,
  params: Promise<{ id: string; versionId: string }>,
) {
  return runAuthorized(request, async (owner) => {
    const { id, versionId } = await params;
    const examId = resourceId(id);
    const validVersionId = resourceId(versionId, "versionId");
    const url = new URL(request.url);
    const rawFormat = url.searchParams.get("format") ?? "pdf";
    const rawMode = url.searchParams.get("mode") ?? "student";
    if (!["pdf", "html", "json"].includes(rawFormat)) {
      throw new ExamStudioError("INVALID_INPUT", 400, "format");
    }
    if (!["student", "answer_key"].includes(rawMode)) {
      throw new ExamStudioError("INVALID_INPUT", 400, "mode");
    }
    const file = await ExamPublishStore.exportVersion(
      owner,
      examId,
      validVersionId,
      rawFormat as ExamExportFormat,
      rawMode as ExamExportMode,
    );
    const headers: Record<string, string> = {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (rawFormat === "html") {
      headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
    }
    return new Response(Uint8Array.from(file.body).buffer, {
      status: 200,
      headers,
    });
  });
}
