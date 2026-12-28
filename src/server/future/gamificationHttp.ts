import "server-only";

import { requireActiveSession } from "@/server/auth/http";
import { FutureError } from "./FutureError";
import { GamificationStore } from "./GamificationStore";
import { futureBody, futureError, futureGuard, futureReply } from "./futureHttp";

export async function dashboardEndpoint(request: Request) {
  try {
    const { user, rejection } = await futureGuard(request, false, "game-get", 240, "Muitas consultas de progresso.");
    if (rejection) return rejection;
    const data = await GamificationStore.dashboard(user.sub, user.sessionId);
    await requireActiveSession(request, user, true);
    return futureReply(data);
  } catch (error) {
    return futureError(error);
  }
}

export async function recordEventEndpoint(request: Request) {
  try {
    const { user, rejection } = await futureGuard(request, true, "game-event", 120, "Aguarde antes de registrar mais atividades.");
    if (rejection) return rejection;
    const raw = await futureBody(request, 2 * 1024, ["kind", "eventKey", "discipline", "sourceRef"]);
    if (typeof raw.kind !== "string") throw new FutureError("INVALID_INPUT", 400, { field: "kind" });
    if (typeof raw.eventKey !== "string") throw new FutureError("INVALID_INPUT", 400, { field: "eventKey" });
    const result = await GamificationStore.record(user.sub, user.sessionId, {
      kind: raw.kind,
      eventKey: raw.eventKey,
      discipline: raw.discipline as string | undefined,
      sourceRef: raw.sourceRef as string | undefined,
    });
    await requireActiveSession(request, user, true);
    return futureReply(result, result.created ? 201 : 200);
  } catch (error) {
    return futureError(error);
  }
}

export async function claimMissionEndpoint(request: Request) {
  try {
    const { user, rejection } = await futureGuard(request, true, "game-mission", 30, "Aguarde antes de resgatar outra missão.");
    if (rejection) return rejection;
    const raw = await futureBody(request, 1024, ["missionId"]);
    if (typeof raw.missionId !== "string") throw new FutureError("INVALID_INPUT", 400, { field: "missionId" });
    const result = await GamificationStore.claimMission(user.sub, user.sessionId, raw.missionId);
    await requireActiveSession(request, user, true);
    return futureReply(result, result.created ? 201 : 200);
  } catch (error) {
    return futureError(error);
  }
}

export async function saveProfileEndpoint(request: Request) {
  try {
    const { user, rejection } = await futureGuard(request, true, "game-profile", 60, "Aguarde antes de salvar o perfil.");
    if (rejection) return rejection;
    const raw = await futureBody(request, 16 * 1024, ["expectedVersion", "data"]);
    if (typeof raw.expectedVersion !== "number") throw new FutureError("INVALID_INPUT", 400, { field: "expectedVersion" });
    const result = await GamificationStore.saveProfile(user.sub, user.sessionId, raw.expectedVersion, raw.data);
    await requireActiveSession(request, user, true);
    return futureReply(result);
  } catch (error) {
    return futureError(error);
  }
}
