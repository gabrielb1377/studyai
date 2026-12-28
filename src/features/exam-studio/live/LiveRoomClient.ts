import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { AttemptAnswer } from "../attempts/contracts";
import type {
  ChampionshipDetail,
  ChampionshipsDashboard,
  ChampionshipStatus,
} from "./championshipContracts";
import type { LiveRoomState, LiveRoomStatus, LiveRoomsDashboard, LiveRoomTransitionAction } from "./contracts";
import type { LiveStudyActionResult, StudyActionType } from "./studyBridgeContracts";

export class LiveRoomApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

function csrfToken() {
  return (
    document.cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("studyai_csrf="))
      ?.slice("studyai_csrf=".length) ?? ""
  );
}

async function call<T>(ownerId: string, path: string, body?: unknown): Promise<T> {
  const operation = SessionOperationManager.start(ownerId);
  try {
    operation.assertCurrent();
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      signal: operation.signal,
      headers: {
        "x-studyai-session-user": ownerId,
        ...(body === undefined ? {} : { "content-type": "application/json", "x-csrf-token": csrfToken() }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    operation.assertCurrent();
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    operation.assertCurrent();
    if (!response.ok) {
      throw new LiveRoomApiError(data.error ?? "REQUEST_FAILED", response.status);
    }
    return data as T;
  } finally {
    operation.release();
  }
}

export const LiveRoomClient = {
  dashboard: (ownerId: string) => call<LiveRoomsDashboard>(ownerId, "/api/exam-studio/live-rooms"),

  createRoom: (
    ownerId: string,
    input: {
      examVersionId: string;
      title: string;
      questionDurationSeconds: number;
      matchMode?: "individual" | "teams";
      teamCount?: number;
      requestId: string;
    },
  ) => call<{ id: string; code: string; status: LiveRoomStatus }>(ownerId, "/api/exam-studio/live-rooms", input),

  getState: (ownerId: string, code: string) =>
    call<LiveRoomState>(ownerId, `/api/exam-studio/live-rooms/${encodeURIComponent(code)}`),

  joinRoom: (ownerId: string, code: string, requestId: string) =>
    call<{ roomId: string; code: string; status: LiveRoomStatus; participantId: string }>(
      ownerId,
      `/api/exam-studio/live-rooms/${encodeURIComponent(code)}/join`,
      { requestId },
    ),

  setTeam: (ownerId: string, code: string, teamKey: string) =>
    call<{ code: string; teamKey: string; teamLabel: string }>(
      ownerId,
      `/api/exam-studio/live-rooms/${encodeURIComponent(code)}/team`,
      { teamKey },
    ),

  studyAction: (ownerId: string, code: string, action: StudyActionType) =>
    call<LiveStudyActionResult>(ownerId, `/api/exam-studio/live-rooms/${encodeURIComponent(code)}/study-actions`, {
      action,
    }),

  championships: (ownerId: string) => call<ChampionshipsDashboard>(ownerId, "/api/exam-studio/championships"),

  createChampionship: (ownerId: string, input: { title: string; requestId: string; roomCodes?: string[] }) =>
    call<{ id: string; status: ChampionshipStatus }>(ownerId, "/api/exam-studio/championships", input),

  championship: (ownerId: string, id: string) =>
    call<ChampionshipDetail>(ownerId, `/api/exam-studio/championships/${encodeURIComponent(id)}`),

  addChampionshipStage: (
    ownerId: string,
    id: string,
    input: {
      roomCode?: string;
      weightMultiplier?: number;
      newRoom?: { examVersionId: string; title: string; questionDurationSeconds: number; requestId: string };
    },
  ) =>
    call<{ championshipId: string; roomId: string; roomCode: string; stageOrder: number }>(
      ownerId,
      `/api/exam-studio/championships/${encodeURIComponent(id)}/rooms`,
      input,
    ),

  finishChampionship: (ownerId: string, id: string) =>
    call<{ id: string; status: ChampionshipStatus; finishedAt: string }>(
      ownerId,
      `/api/exam-studio/championships/${encodeURIComponent(id)}/finish`,
      {},
    ),

  advanceRoom: (
    ownerId: string,
    code: string,
    input?: { expectedRevision?: number; action?: LiveRoomTransitionAction },
  ) =>
    call<{ code: string; status: LiveRoomStatus; currentQuestionIndex: number; revision: number }>(
      ownerId,
      `/api/exam-studio/live-rooms/${encodeURIComponent(code)}/advance`,
      input ?? {},
    ),

  submitAnswer: (
    ownerId: string,
    code: string,
    input: { questionIndex: number; answer: AttemptAnswer; requestId: string },
  ) =>
    call<{ accepted: true; questionIndex: number; submittedAt: string }>(
      ownerId,
      `/api/exam-studio/live-rooms/${encodeURIComponent(code)}/answer`,
      input,
    ),
};
