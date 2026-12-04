import "server-only";

import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import {
  answerKeyVisibilities,
  applicationStatuses,
  inviteKinds,
  lateEntryPolicies,
  normalizeInviteCode,
  reconnectPolicies,
  scoreVisibilities,
  type ApplicationInviteKind,
  type CreateApplicationInviteRequest,
  type CreateExamApplicationRequest,
  type ExamApplicationStatus,
  type LateEntryPolicy,
  type ReconnectPolicy,
  type RespondApplicationInviteRequest,
  type ScoreVisibility,
  type AnswerKeyVisibility,
  type UpdateExamApplicationRequest,
} from "@/features/exam-studio/applications/contracts";
import { ExamApplicationError, ExamApplicationStore } from "./ExamApplicationStore";
import { ExamStudioError, identifier, integer, object, resourceId } from "./validation";

const MAX_BODY = 64 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function jsonReply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function invalid(field: string): never {
  throw new ExamApplicationError("INVALID_INPUT", 400, field);
}

function text(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== "string" || value.includes("\0")) invalid(field);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) invalid(field);
  return trimmed;
}

function optionalIsoDate(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 64) invalid(field);
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) invalid(field);
  return new Date(ms).toISOString();
}

function requiredIsoDate(value: unknown, field: string): string {
  const parsed = optionalIsoDate(value, field);
  if (!parsed) invalid(field);
  return parsed;
}

function pick<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) invalid(field);
  return value as T;
}

function parseSchedule(value: unknown): Partial<{ opensAt: string | null; closesAt: string | null }> | undefined {
  if (value === undefined) return undefined;
  const raw = object(value, ["opensAt", "closesAt"], "schedule");
  const out: Partial<{ opensAt: string | null; closesAt: string | null }> = {};
  if ("opensAt" in raw) out.opensAt = optionalIsoDate(raw.opensAt, "schedule.opensAt") ?? null;
  if ("closesAt" in raw) out.closesAt = optionalIsoDate(raw.closesAt, "schedule.closesAt") ?? null;
  return out;
}

function parsePolicy(value: unknown): CreateExamApplicationRequest["policy"] | undefined {
  if (value === undefined) return undefined;
  const raw = object(
    value,
    ["durationMinutes", "maxAttempts", "lateEntryPolicy", "reconnectPolicy", "reconnectGraceSeconds"],
    "policy",
  );
  const out: NonNullable<CreateExamApplicationRequest["policy"]> = {};
  if ("durationMinutes" in raw) {
    out.durationMinutes = raw.durationMinutes === null ? null : integer(raw.durationMinutes, "policy.durationMinutes", 5, 480);
  }
  if ("maxAttempts" in raw) {
    out.maxAttempts = integer(raw.maxAttempts, "policy.maxAttempts", 1, 10);
  }
  if ("lateEntryPolicy" in raw) {
    out.lateEntryPolicy = pick<LateEntryPolicy>(raw.lateEntryPolicy, lateEntryPolicies, "policy.lateEntryPolicy");
  }
  if ("reconnectPolicy" in raw) {
    out.reconnectPolicy = pick<ReconnectPolicy>(raw.reconnectPolicy, reconnectPolicies, "policy.reconnectPolicy");
  }
  if ("reconnectGraceSeconds" in raw) {
    out.reconnectGraceSeconds = integer(raw.reconnectGraceSeconds, "policy.reconnectGraceSeconds", 0, 1800);
  }
  return out;
}

function parseResultRelease(value: unknown): CreateExamApplicationRequest["resultRelease"] | undefined {
  if (value === undefined) return undefined;
  const raw = object(value, ["scoreVisibility", "answerKeyVisibility"], "resultRelease");
  const out: NonNullable<CreateExamApplicationRequest["resultRelease"]> = {};
  if ("scoreVisibility" in raw) {
    out.scoreVisibility = pick<ScoreVisibility>(raw.scoreVisibility, scoreVisibilities, "resultRelease.scoreVisibility");
  }
  if ("answerKeyVisibility" in raw) {
    out.answerKeyVisibility = pick<AnswerKeyVisibility>(
      raw.answerKeyVisibility,
      answerKeyVisibilities,
      "resultRelease.answerKeyVisibility",
    );
  }
  return out;
}

async function runAuthorized(
  request: Request,
  options: { bucket?: string; limit?: number },
  action: (userId: string) => Promise<Response>,
): Promise<Response> {
  try {
    const write = request.method !== "GET";
    if (write) requireCsrf(request);
    const { sub } = await requireActiveSession(request);
    requireSessionOwner(request, sub);
    if (!hasPostgres({ allowMissing: true })) {
      return jsonReply({ error: "EXAM_STUDIO_UNAVAILABLE" }, 503);
    }
    const bucket = options.bucket ?? (write ? "write" : "read");
    const maxRequests = options.limit ?? (write ? 60 : 180);
    const limit = await rateLimitStrict(`exam-studio:apps:${bucket}:${sub}`, maxRequests, 60_000);
    if (!limit.allowed) {
      const denied = rateLimitRejection(limit, "Aguarde antes de repetir a solicitação.");
      denied.headers.set("Cache-Control", "private, no-store");
      return denied;
    }
    return await action(sub);
  } catch (error) {
    if (error instanceof ExamApplicationError) {
      return jsonReply({ error: error.code, field: error.field, currentRevision: error.currentRevision }, error.status);
    }
    if (error instanceof ExamStudioError) {
      return jsonReply({ error: error.code, field: error.field, currentRevision: error.currentRevision }, error.status);
    }
    if (error instanceof Response) {
      const denial = apiError(error);
      denial.headers.set("Cache-Control", "private, no-store");
      return denial;
    }
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return jsonReply({ error: "ALREADY_PARTICIPATING" }, 409);
    }
    return jsonReply({ error: "EXAM_STUDIO_UNAVAILABLE" }, 503);
  }
}

export function applicationsCollectionEndpoint(request: Request) {
  return runAuthorized(request, {}, async (userId) => {
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const scope = params.get("scope") ?? "organizer";
      if (scope !== "organizer" && scope !== "participant") invalid("scope");
      const pageRaw = params.get("page");
      const limitRaw = params.get("limit");
      const page = pageRaw ? integer(Number(pageRaw), "page", 1, 1000) : 1;
      const limit = limitRaw ? integer(Number(limitRaw), "limit", 1, 50) : 20;

      if (scope === "participant") {
        return jsonReply(await ExamApplicationStore.listParticipantApplications(userId, { page, limit }));
      }
      const statusRaw = params.get("status");
      const status = statusRaw ? pick<ExamApplicationStatus>(statusRaw, applicationStatuses, "status") : undefined;
      const examIdRaw = params.get("examId");
      const examId = examIdRaw ? resourceId(examIdRaw, "examId") : undefined;
      return jsonReply(await ExamApplicationStore.listOrganizerApplications(userId, { page, limit, status, examId }));
    }

    const raw = object(
      await jsonBody(request, MAX_BODY),
      ["idempotencyKey", "examId", "examVersionId", "name", "instructions", "status", "schedule", "policy", "resultRelease"],
    );
    const payload: CreateExamApplicationRequest = {
      idempotencyKey: identifier(raw.idempotencyKey, "idempotencyKey"),
      examId: resourceId(raw.examId, "examId"),
      examVersionId: resourceId(raw.examVersionId, "examVersionId"),
      name: text(raw.name, "name", 3, 140),
      instructions: raw.instructions === undefined ? "" : text(raw.instructions, "instructions", 0, 4000),
      status:
        raw.status === undefined
          ? "draft"
          : pick<"draft" | "scheduled" | "open">(raw.status, ["draft", "scheduled", "open"] as const, "status"),
      schedule: parseSchedule(raw.schedule),
      policy: parsePolicy(raw.policy),
      resultRelease: parseResultRelease(raw.resultRelease),
    };
    const result = await ExamApplicationStore.createApplication(userId, payload);
    return jsonReply(result.data, result.created ? 201 : 200);
  });
}

export function applicationDetailEndpoint(request: Request, params: Promise<{ id: string }>) {
  return runAuthorized(request, {}, async (userId) => {
    const applicationId = resourceId((await params).id, "id");
    if (request.method === "GET") {
      return jsonReply(await ExamApplicationStore.getApplicationForViewer(userId, applicationId));
    }

    const raw = object(
      await jsonBody(request, MAX_BODY),
      ["expectedRevision", "name", "instructions", "status", "schedule", "policy", "resultRelease"],
    );
    const payload: UpdateExamApplicationRequest = {
      expectedRevision: integer(raw.expectedRevision, "expectedRevision", 1),
      ...(raw.name !== undefined ? { name: text(raw.name, "name", 3, 140) } : {}),
      ...(raw.instructions !== undefined ? { instructions: text(raw.instructions, "instructions", 0, 4000) } : {}),
      ...(raw.status !== undefined
        ? { status: pick<ExamApplicationStatus>(raw.status, applicationStatuses, "status") }
        : {}),
      ...(raw.schedule !== undefined ? { schedule: parseSchedule(raw.schedule) } : {}),
      ...(raw.policy !== undefined ? { policy: parsePolicy(raw.policy) } : {}),
      ...(raw.resultRelease !== undefined ? { resultRelease: parseResultRelease(raw.resultRelease) } : {}),
    };
    return jsonReply(await ExamApplicationStore.updateApplication(userId, applicationId, payload));
  });
}

export function applicationInvitesEndpoint(request: Request, params: Promise<{ id: string }>) {
  return runAuthorized(request, {}, async (userId) => {
    const applicationId = resourceId((await params).id, "id");
    if (request.method === "GET") {
      const items = await ExamApplicationStore.listInvites(userId, applicationId);
      return jsonReply({ items });
    }
    const raw = object(
      await jsonBody(request, MAX_BODY),
      ["idempotencyKey", "kind", "label", "targetEmail", "maxUses", "expiresAt"],
    );
    const kind = pick<ApplicationInviteKind>(raw.kind, inviteKinds, "kind");
    let targetEmail: string | undefined;
    if (kind === "private_invite") {
      const email = text(raw.targetEmail, "targetEmail", 3, 254).toLowerCase();
      if (!EMAIL_RE.test(email)) invalid("targetEmail");
      targetEmail = email;
    } else if (raw.targetEmail !== undefined && raw.targetEmail !== null && raw.targetEmail !== "") {
      invalid("targetEmail");
    }

    const maxUses =
      kind === "private_invite"
        ? 1
        : raw.maxUses === undefined
          ? 25
          : integer(raw.maxUses, "maxUses", 1, 500);

    const payload: CreateApplicationInviteRequest = {
      idempotencyKey: identifier(raw.idempotencyKey, "idempotencyKey"),
      kind,
      label: raw.label === undefined ? "" : text(raw.label, "label", 0, 120),
      targetEmail,
      maxUses,
      expiresAt: requiredIsoDate(raw.expiresAt, "expiresAt"),
    };
    const result = await ExamApplicationStore.createInvite(userId, applicationId, payload);
    return jsonReply(result.data, result.created ? 201 : 200);
  });
}

export function applicationInviteRevokeEndpoint(
  request: Request,
  params: Promise<{ id: string; inviteId: string }>,
) {
  return runAuthorized(request, {}, async (userId) => {
    const { id, inviteId } = await params;
    const applicationId = resourceId(id, "id");
    const validInviteId = resourceId(inviteId, "inviteId");
    return jsonReply(await ExamApplicationStore.revokeInvite(userId, applicationId, validInviteId));
  });
}

export function applicationParticipantsEndpoint(request: Request, params: Promise<{ id: string }>) {
  return runAuthorized(request, {}, async (userId) => {
    const applicationId = resourceId((await params).id, "id");
    const items = await ExamApplicationStore.listParticipants(userId, applicationId);
    return jsonReply({ items });
  });
}

export function applicationParticipantRevokeEndpoint(
  request: Request,
  params: Promise<{ id: string; participantId: string }>,
) {
  return runAuthorized(request, {}, async (userId) => {
    const { id, participantId } = await params;
    const applicationId = resourceId(id, "id");
    const validParticipantId = resourceId(participantId, "participantId");
    return jsonReply(await ExamApplicationStore.revokeParticipant(userId, applicationId, validParticipantId));
  });
}

export function applicationInviteRespondEndpoint(request: Request) {
  // Limite dedicado mais estrito (15/min por conta) para mitigar força bruta em códigos de convite.
  return runAuthorized(request, { bucket: "invite-respond", limit: 15 }, async (userId) => {
    const raw = object(await jsonBody(request, MAX_BODY), ["idempotencyKey", "code", "action"]);
    const idempotencyKey = identifier(raw.idempotencyKey, "idempotencyKey");
    const rawCode = text(raw.code, "code", 12, 80);
    const normalized = normalizeInviteCode(rawCode);
    if (!/^[A-Z0-9]{12,64}$/.test(normalized)) {
      throw new ExamApplicationError("INVITE_INVALID", 404, "code");
    }
    const action = pick<"accept" | "decline">(raw.action, ["accept", "decline"] as const, "action");
    const payload: RespondApplicationInviteRequest = { idempotencyKey, code: rawCode, action };
    const result = await ExamApplicationStore.respondToInvite(userId, payload);
    return jsonReply(result.data, result.created ? 201 : 200);
  });
}
