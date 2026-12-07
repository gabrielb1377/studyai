import "server-only";

import { NextResponse } from "next/server";
import type { LiveRoomTransitionAction } from "@/features/exam-studio/live/contracts";
import { isStudyActionType } from "@/features/exam-studio/live/studyBridgeContracts";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { ExamLiveRoomStore, LiveRoomError } from "./ExamLiveRoomStore";
import { LiveStudyBridgeService } from "./LiveStudyBridgeService";
import { ExamStudioError, identifier, object, resourceId } from "./validation";

function reply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

function handleError(error: unknown) {
  if (error instanceof LiveRoomError) return reply({ error: error.code, field: error.field }, error.status);
  if (error instanceof ExamStudioError) return reply({ error: error.code, field: error.field }, error.status);
  if (error instanceof Response) {
    const response = apiError(error);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  return reply({ error: "UNAVAILABLE" }, 503);
}

export async function listLiveRoomsEndpoint(request: Request) {
  try {
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-list:${user.sub}`, 120, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de listar as salas ao vivo.");
    const data = await ExamLiveRoomStore.listDashboard(user.sub, user.sessionId);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function createLiveRoomEndpoint(request: Request) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-create:${user.sub}`, 30, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de criar outra sala.");
    const raw = object(await jsonBody(request, 16 * 1024), [
      "examVersionId",
      "title",
      "questionDurationSeconds",
      "matchMode",
      "teamCount",
      "requestId",
    ]);
    const examVersionId = resourceId(raw.examVersionId, "examVersionId");
    const requestId = identifier(raw.requestId, "requestId");
    const created = await ExamLiveRoomStore.createRoom(user.sub, user.sessionId, {
      examVersionId,
      title: typeof raw.title === "string" ? raw.title : "",
      questionDurationSeconds:
        typeof raw.questionDurationSeconds === "number" ? raw.questionDurationSeconds : Number(raw.questionDurationSeconds),
      matchMode: raw.matchMode,
      teamCount: raw.teamCount,
      requestId,
    });
    await requireActiveSession(request, user, true);
    return reply(created, 201);
  } catch (error) {
    return handleError(error);
  }
}

export async function getLiveRoomStateEndpoint(request: Request, params: Promise<{ code: string }>) {
  try {
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-state:${user.sub}`, 300, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Muitas consultas à sala ao vivo.");
    const { code } = await params;
    const data = await ExamLiveRoomStore.getRoomState(user.sub, user.sessionId, code);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function joinLiveRoomEndpoint(request: Request, params: Promise<{ code: string }>) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-join:${user.sub}`, 60, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de tentar entrar novamente.");
    const { code } = await params;
    const raw = object(await jsonBody(request, 8 * 1024), ["requestId"]);
    const requestId = identifier(raw.requestId, "requestId");
    const joined = await ExamLiveRoomStore.joinRoom(user.sub, user.sessionId, code, requestId);
    await requireActiveSession(request, user, true);
    return reply(joined, 200);
  } catch (error) {
    return handleError(error);
  }
}

export async function setLiveRoomTeamEndpoint(request: Request, params: Promise<{ code: string }>) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-team:${user.sub}`, 60, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de trocar de equipe novamente.");
    const { code } = await params;
    const raw = object(await jsonBody(request, 4 * 1024), ["teamKey"]);
    const result = await ExamLiveRoomStore.setTeam(user.sub, user.sessionId, code, raw.teamKey);
    await requireActiveSession(request, user, true);
    return reply(result);
  } catch (error) {
    return handleError(error);
  }
}

export async function liveStudyActionEndpoint(request: Request, params: Promise<{ code: string }>) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-study:${user.sub}`, 30, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de repetir a ação de estudo.");
    const { code } = await params;
    const raw = object(await jsonBody(request, 4 * 1024), ["action"]);
    if (!isStudyActionType(raw.action)) throw new LiveRoomError("INVALID_INPUT", 400, "action");
    const result = await LiveStudyBridgeService.run(user.sub, user.sessionId, code, raw.action);
    await requireActiveSession(request, user, true);
    return reply(result);
  } catch (error) {
    return handleError(error);
  }
}

export async function advanceLiveRoomEndpoint(request: Request, params: Promise<{ code: string }>) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-advance:${user.sub}`, 120, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de avançar a rodada.");
    const { code } = await params;
    const raw = (await jsonBody(request, 8 * 1024).catch(() => ({}))) as {
      expectedRevision?: unknown;
      action?: unknown;
    };
    const expectedRevision =
      typeof raw.expectedRevision === "number" && Number.isInteger(raw.expectedRevision) ? raw.expectedRevision : undefined;
    const action =
      raw.action === "advance" || raw.action === "reveal" || raw.action === "finish"
        ? (raw.action as LiveRoomTransitionAction)
        : "advance";
    const result = await ExamLiveRoomStore.advanceRoom(user.sub, user.sessionId, code, {
      expectedRevision,
      action,
    });
    await requireActiveSession(request, user, true);
    return reply(result);
  } catch (error) {
    return handleError(error);
  }
}

export async function submitLiveAnswerEndpoint(request: Request, params: Promise<{ code: string }>) {
  try {
    requireCsrf(request);
    const user = await requireActiveSession(request);
    requireSessionOwner(request, user.sub);
    if (!hasPostgres({ allowMissing: true })) return reply({ error: "UNAVAILABLE" }, 503);
    const rate = await rateLimitStrict(`exam-studio:live-answer:${user.sub}`, 120, 60_000);
    if (!rate.allowed) return rateLimitRejection(rate, "Aguarde antes de enviar outra resposta.");
    const { code } = await params;
    const raw = object(await jsonBody(request, 32 * 1024), ["questionIndex", "answer", "requestId"]);
    if (typeof raw.questionIndex !== "number" || !Number.isInteger(raw.questionIndex) || raw.questionIndex < 0) {
      throw new LiveRoomError("INVALID_INPUT", 400, "questionIndex");
    }
    const requestId = identifier(raw.requestId, "requestId");
    const receipt = await ExamLiveRoomStore.submitAnswer(user.sub, user.sessionId, code, {
      questionIndex: raw.questionIndex,
      answer: raw.answer,
      requestId,
    });
    await requireActiveSession(request, user, true);
    return reply(receipt);
  } catch (error) {
    return handleError(error);
  }
}
