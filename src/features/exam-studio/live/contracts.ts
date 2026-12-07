import { isDeterministicFormat } from "../ai/deterministicGrader";
import type { AttemptAnswer } from "../attempts/contracts";
import type { ParticipantQuestion, QuestionKind } from "../contracts";

export const EX3A_CONTRACT_VERSION = "ex3a.v1" as const;

export const liveRoomStatuses = ["lobby", "question_open", "question_reveal", "finished"] as const;
export type LiveRoomStatus = (typeof liveRoomStatuses)[number];

export type LiveRoomTransitionAction = "advance" | "reveal" | "finish";

export const MIN_QUESTION_DURATION_SECONDS = 10;
export const MAX_QUESTION_DURATION_SECONDS = 120;

export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!/^[2-9A-HJ-NP-Z]{6,8}$/.test(cleaned)) return null;
  return cleaned;
}

export function validateLiveRoomConfig(input: {
  title: unknown;
  examVersionId: unknown;
  questionDurationSeconds: unknown;
}):
  | { ok: true; title: string; examVersionId: string; questionDurationSeconds: number }
  | { ok: false; field: string; error: string } {
  const title = typeof input.title === "string" ? input.title.trim().replace(/\s+/g, " ") : "";
  if (title.length < 3 || title.length > 140) {
    return { ok: false, field: "title", error: "O título da sala deve ter entre 3 e 140 caracteres." };
  }
  const examVersionId = typeof input.examVersionId === "string" ? input.examVersionId.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(examVersionId)) {
    return { ok: false, field: "examVersionId", error: "Selecione uma versão publicada válida da prova." };
  }
  const secs = input.questionDurationSeconds;
  if (
    typeof secs !== "number" ||
    !Number.isInteger(secs) ||
    secs < MIN_QUESTION_DURATION_SECONDS ||
    secs > MAX_QUESTION_DURATION_SECONDS
  ) {
    return {
      ok: false,
      field: "questionDurationSeconds",
      error: `O tempo por pergunta deve ser entre ${MIN_QUESTION_DURATION_SECONDS} e ${MAX_QUESTION_DURATION_SECONDS} segundos.`,
    };
  }
  return { ok: true, title, examVersionId, questionDurationSeconds: secs };
}

export function validateDeterministicExamCompatibility(
  items: ReadonlyArray<{ itemId: string; kind: QuestionKind }>,
): { ok: true } | { ok: false; error: string; unsupportedKinds: QuestionKind[] } {
  if (items.length === 0) {
    return {
      ok: false,
      error: "A prova publicada não possui questões para iniciar uma sala ao vivo.",
      unsupportedKinds: [],
    };
  }
  const unsupportedKinds = Array.from(
    new Set(items.filter((item) => !isDeterministicFormat(item.kind)).map((item) => item.kind)),
  );
  if (unsupportedKinds.length > 0) {
    return {
      ok: false,
      error:
        "Apenas provas 100% compatíveis com correção objetiva determinística podem iniciar uma sala ao vivo síncrona (discursivas e programação não são suportadas no modo ao vivo).",
      unsupportedKinds,
    };
  }
  return { ok: true };
}

export function resolveLiveRoomTransition(
  current: {
    status: LiveRoomStatus;
    currentQuestionIndex: number;
    questionCount: number;
  },
  action: LiveRoomTransitionAction = "advance",
):
  | {
      ok: true;
      nextStatus: Exclude<LiveRoomStatus, "lobby">;
      nextQuestionIndex: number;
      startsQuestionTimer: boolean;
    }
  | { ok: false; error: string } {
  if (current.status === "finished") {
    return { ok: false, error: "A sala ao vivo já foi encerrada." };
  }

  if (action === "finish") {
    return {
      ok: true,
      nextStatus: "finished",
      nextQuestionIndex: Math.max(-1, current.currentQuestionIndex),
      startsQuestionTimer: false,
    };
  }

  if (current.status === "lobby") {
    if (action !== "advance") {
      return { ok: false, error: "Inicie a primeira pergunta antes de revelar." };
    }
    if (current.questionCount < 1) {
      return { ok: false, error: "A prova não possui questões válidas." };
    }
    return {
      ok: true,
      nextStatus: "question_open",
      nextQuestionIndex: 0,
      startsQuestionTimer: true,
    };
  }

  if (current.status === "question_open") {
    if (action !== "advance" && action !== "reveal") {
      return { ok: false, error: "Aguardando revelação da pergunta atual." };
    }
    return {
      ok: true,
      nextStatus: "question_reveal",
      nextQuestionIndex: current.currentQuestionIndex,
      startsQuestionTimer: false,
    };
  }

  // current.status === "question_reveal"
  if (action !== "advance") {
    return { ok: false, error: "A rodada atual já está revelada." };
  }
  const nextIdx = current.currentQuestionIndex + 1;
  if (nextIdx < current.questionCount) {
    return {
      ok: true,
      nextStatus: "question_open",
      nextQuestionIndex: nextIdx,
      startsQuestionTimer: true,
    };
  }
  return {
    ok: true,
    nextStatus: "finished",
    nextQuestionIndex: current.currentQuestionIndex,
    startsQuestionTimer: false,
  };
}

export function isLiveAnswerWithinDeadline(serverNowMs: number, questionEndsAtMs: number | null): boolean {
  if (questionEndsAtMs === null || !Number.isFinite(questionEndsAtMs) || !Number.isFinite(serverNowMs)) {
    return false;
  }
  return serverNowMs <= questionEndsAtMs;
}

export function computeRemainingSeconds(
  serverNowIso: string,
  questionEndsAtIso: string | null,
  clientNowMs: number = Date.now(),
  serverClockOffsetMs = 0,
): number {
  if (!questionEndsAtIso) return 0;
  const endsMs = Date.parse(questionEndsAtIso);
  const serverMs = Date.parse(serverNowIso);
  if (!Number.isFinite(endsMs)) return 0;
  const referenceNow =
    serverClockOffsetMs !== 0 || clientNowMs !== 0
      ? Math.max(Number.isFinite(serverMs) ? serverMs : 0, clientNowMs + serverClockOffsetMs)
      : Number.isFinite(serverMs)
        ? serverMs
        : clientNowMs;
  const remainingMs = Math.max(0, endsMs - referenceNow);
  return Math.ceil(remainingMs / 1000);
}

export type EligibleLiveExamVersion = {
  examId: string;
  examVersionId: string;
  title: string;
  versionNumber: number;
  questionCount: number;
  compatible: boolean;
  incompatibilityReason: string | null;
};

export type LiveRoomSummary = {
  id: string;
  code: string;
  title: string;
  status: LiveRoomStatus;
  viewerRole: "host" | "participant";
  questionDurationSeconds: number;
  questionCount: number;
  currentQuestionIndex: number;
  participantCount: number;
  createdAt: string;
};

export type LiveRoomsDashboard = {
  contractVersion: typeof EX3A_CONTRACT_VERSION;
  eligibleExams: EligibleLiveExamVersion[];
  rooms: LiveRoomSummary[];
};

export type LiveRoomParticipantView = {
  participantId: string;
  displayName: string;
  joinedAt: string;
  isSelf: boolean;
};

export type LiveRoomState = {
  contractVersion: typeof EX3A_CONTRACT_VERSION;
  viewerRole: "host" | "participant";
  room: {
    id: string;
    code: string;
    title: string;
    status: LiveRoomStatus;
    questionDurationSeconds: number;
    questionCount: number;
    currentQuestionIndex: number;
    serverNow: string;
    questionStartedAt: string | null;
    questionEndsAt: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    revision: number;
  };
  participants: LiveRoomParticipantView[];
  currentQuestion: {
    questionIndex: number;
    itemId: string;
    maxUnits: number;
    question: ParticipantQuestion;
  } | null;
  responseCountForRound: number;
  myAnswer: {
    questionIndex: number;
    submittedAt: string;
    answer: AttemptAnswer;
    isCorrect?: boolean;
    scoreUnits?: number;
  } | null;
  reveal: {
    questionIndex: number;
    expectedAnswer: string;
    explanation: string;
    totalResponses: number;
    correctCount: number;
  } | null;
};
