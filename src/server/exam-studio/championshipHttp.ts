import "server-only";

import { NextResponse } from "next/server";
import { apiError, jsonBody, requireActiveSession, requireCsrf, requireSessionOwner } from "@/server/auth/http";
import { hasPostgres } from "@/server/database/Postgres";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { ExamLiveChampionshipStore } from "./ExamLiveChampionshipStore";
import { LiveRoomError } from "./ExamLiveRoomStore";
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

type Params = Promise<{ id: string }>;

async function guard(request: Request, write: boolean, bucket: string, limit: number, message: string) {
  if (write) requireCsrf(request);
  const user = await requireActiveSession(request);
  requireSessionOwner(request, user.sub);
  if (!hasPostgres({ allowMissing: true })) throw new LiveRoomError("UNAVAILABLE", 503);
  const rate = await rateLimitStrict(`exam-studio:${bucket}:${user.sub}`, limit, 60_000);
  if (!rate.allowed) return { user, rejection: rateLimitRejection(rate, message) };
  return { user, rejection: null };
}

export async function listChampionshipsEndpoint(request: Request) {
  try {
    const { user, rejection } = await guard(request, false, "champ-list", 120, "Aguarde antes de listar campeonatos.");
    if (rejection) return rejection;
    const data = await ExamLiveChampionshipStore.dashboard(user.sub, user.sessionId);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function createChampionshipEndpoint(request: Request) {
  try {
    const { user, rejection } = await guard(request, true, "champ-create", 30, "Aguarde antes de criar outro campeonato.");
    if (rejection) return rejection;
    const raw = object(await jsonBody(request, 16 * 1024), ["title", "requestId", "roomCodes"]);
    const requestId = identifier(raw.requestId, "requestId");
    let roomCodes: string[] | undefined;
    if (raw.roomCodes !== undefined) {
      if (!Array.isArray(raw.roomCodes) || raw.roomCodes.some((c) => typeof c !== "string")) {
        throw new LiveRoomError("INVALID_INPUT", 400, "roomCodes");
      }
      roomCodes = raw.roomCodes as string[];
    }
    const created = await ExamLiveChampionshipStore.create(user.sub, user.sessionId, {
      title: raw.title,
      requestId,
      roomCodes,
    });
    await requireActiveSession(request, user, true);
    return reply(created, 201);
  } catch (error) {
    return handleError(error);
  }
}

export async function getChampionshipEndpoint(request: Request, params: Params) {
  try {
    const { user, rejection } = await guard(request, false, "champ-get", 300, "Muitas consultas ao campeonato.");
    if (rejection) return rejection;
    const { id } = await params;
    const data = await ExamLiveChampionshipStore.get(user.sub, user.sessionId, id);
    await requireActiveSession(request, user, true);
    return reply(data);
  } catch (error) {
    return handleError(error);
  }
}

export async function addChampionshipStageEndpoint(request: Request, params: Params) {
  try {
    const { user, rejection } = await guard(request, true, "champ-stage", 60, "Aguarde antes de adicionar outra etapa.");
    if (rejection) return rejection;
    const { id } = await params;
    const raw = object(await jsonBody(request, 16 * 1024), ["roomCode", "weightMultiplier", "newRoom"]);
    let newRoom:
      | {
          examVersionId: string;
          title: string;
          questionDurationSeconds: number;
          matchMode?: unknown;
          teamCount?: unknown;
          requestId: string;
        }
      | undefined;
    if (raw.newRoom !== undefined) {
      const n = object(raw.newRoom, ["examVersionId", "title", "questionDurationSeconds", "matchMode", "teamCount", "requestId"], "newRoom");
      newRoom = {
        examVersionId: resourceId(n.examVersionId, "examVersionId"),
        title: typeof n.title === "string" ? n.title : "",
        questionDurationSeconds:
          typeof n.questionDurationSeconds === "number" ? n.questionDurationSeconds : Number(n.questionDurationSeconds),
        matchMode: n.matchMode,
        teamCount: n.teamCount,
        requestId: identifier(n.requestId, "requestId"),
      };
    }
    if (raw.roomCode !== undefined && typeof raw.roomCode !== "string") {
      throw new LiveRoomError("INVALID_INPUT", 400, "roomCode");
    }
    const result = await ExamLiveChampionshipStore.addStage(user.sub, user.sessionId, id, {
      roomCode: raw.roomCode as string | undefined,
      weight: raw.weightMultiplier,
      newRoom,
    });
    await requireActiveSession(request, user, true);
    return reply(result, 201);
  } catch (error) {
    return handleError(error);
  }
}

export async function finishChampionshipEndpoint(request: Request, params: Params) {
  try {
    const { user, rejection } = await guard(request, true, "champ-finish", 30, "Aguarde antes de encerrar o campeonato.");
    if (rejection) return rejection;
    const { id } = await params;
    const result = await ExamLiveChampionshipStore.finish(user.sub, user.sessionId, id);
    await requireActiveSession(request, user, true);
    return reply(result);
  } catch (error) {
    return handleError(error);
  }
}
