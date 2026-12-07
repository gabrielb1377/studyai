import { isDeterministicFormat } from "../ai/deterministicGrader";
import type { AttemptAnswer } from "../attempts/contracts";
import type { ParticipantQuestion, QuestionKind } from "../contracts";

export const EX3A_CONTRACT_VERSION = "ex3a.v1" as const;
export const EX3B_CONTRACT_VERSION = "ex3b.v1" as const;

export const liveMatchModes = ["individual", "teams"] as const;
export type LiveMatchMode = (typeof liveMatchModes)[number];
export const MIN_TEAM_COUNT = 2;
export const MAX_TEAM_COUNT = 4;
export const LIVE_TEAM_DEFINITIONS = [
  { key: "team_1", label: "Equipe Azul" },
  { key: "team_2", label: "Equipe Verde" },
  { key: "team_3", label: "Equipe Laranja" },
  { key: "team_4", label: "Equipe Roxa" },
] as const;
export type LiveTeamKey = (typeof LIVE_TEAM_DEFINITIONS)[number]["key"];

/** Pontos base por unidade de peso (scoreUnits: 100 unidades = 1 ponto da prova => 100 pontos ao vivo). */
export const LIVE_POINTS_PER_UNIT = 1;
/** Bônus máximo de velocidade, como fração da base (resposta instantânea). */
export const LIVE_SPEED_BONUS_RATIO = 0.5;

export function liveTeamsFor(teamCount: number | null) {
  if (teamCount === null) return [];
  return LIVE_TEAM_DEFINITIONS.slice(0, Math.max(0, Math.min(MAX_TEAM_COUNT, teamCount)));
}

export function normalizeTeamKey(raw: unknown, teamCount: number | null): LiveTeamKey | null {
  if (typeof raw !== "string") return null;
  const found = liveTeamsFor(teamCount).find((t) => t.key === raw);
  return found ? found.key : null;
}

export type LivePointsBreakdown = { basePoints: number; speedBonus: number; total: number; elapsedMs: number };

/**
 * Pontuação determinística. `elapsedMs` deve vir do relógio do servidor
 * (clock_timestamp() da resposta menos question_started_at); nunca do cliente.
 * Errada => 0. Correta => base + bônus linear (até +50% da base em 0ms, 0% no limite).
 */
export function computeLivePoints(input: {
  isCorrect: boolean;
  scoreUnits: number;
  elapsedMs: number;
  durationMs: number;
}): LivePointsBreakdown {
  const durationMs = Number.isFinite(input.durationMs) ? Math.max(1, Math.floor(input.durationMs)) : 1;
  const rawElapsed = Number.isFinite(input.elapsedMs) ? input.elapsedMs : durationMs;
  const elapsedMs = Math.min(durationMs, Math.max(0, Math.floor(rawElapsed)));
  if (!input.isCorrect) return { basePoints: 0, speedBonus: 0, total: 0, elapsedMs };
  const units = Math.max(0, Math.floor(input.scoreUnits));
  const basePoints = units * LIVE_POINTS_PER_UNIT;
  const speedBonus = Math.floor((basePoints * LIVE_SPEED_BONUS_RATIO * (durationMs - elapsedMs)) / durationMs);
  return { basePoints, speedBonus, total: basePoints + speedBonus, elapsedMs };
}

export type LiveRankInput = {
  participantId: string;
  displayName: string;
  joinedAt: string;
  teamKey: string | null;
  points: number;
  /** Soma de response_time_ms apenas das questões acertadas (desempate). */
  correctTimeMs: number;
};

export type LiveLeaderboardEntry = LiveRankInput & {
  rank: number;
  isSelf: boolean;
  teamLabel: string | null;
  roundPoints: number | null;
  roundBasePoints: number | null;
  roundSpeedBonus: number | null;
  roundResponseTimeMs: number | null;
};

/** Ordem: pontos DESC, menor soma de tempo dos acertos, joinedAt ASC, participantId ASC. */
export function compareLiveRank(a: LiveRankInput, b: LiveRankInput): number {
  if (a.points !== b.points) return b.points - a.points;
  if (a.correctTimeMs !== b.correctTimeMs) return a.correctTimeMs - b.correctTimeMs;
  const ja = Date.parse(a.joinedAt);
  const jb = Date.parse(b.joinedAt);
  if (ja !== jb) return ja - jb;
  return a.participantId < b.participantId ? -1 : a.participantId > b.participantId ? 1 : 0;
}

export function rankLiveParticipants<T extends LiveRankInput>(rows: readonly T[]): Array<T & { rank: number }> {
  return [...rows].sort(compareLiveRank).map((row, i) => ({ ...row, rank: i + 1 }));
}

export type LiveTeamStanding = {
  teamKey: string;
  teamLabel: string;
  rank: number;
  memberCount: number;
  totalPoints: number;
  averagePoints: number;
  correctTimeMs: number;
};

/**
 * Ranking de equipes: maior média por integrante (justo com tamanhos diferentes),
 * depois maior total, menor soma de tempo dos acertos e, por fim, a chave da equipe.
 * Equipes sem integrantes têm média 0.
 */
export function rankLiveTeams(
  teams: ReadonlyArray<{ key: string; label: string }>,
  participants: ReadonlyArray<Pick<LiveRankInput, "teamKey" | "points" | "correctTimeMs">>,
): LiveTeamStanding[] {
  const rows = teams.map((team) => {
    const members = participants.filter((p) => p.teamKey === team.key);
    const totalPoints = members.reduce((sum, m) => sum + m.points, 0);
    const correctTimeMs = members.reduce((sum, m) => sum + m.correctTimeMs, 0);
    const averagePoints = members.length > 0 ? Math.round((totalPoints / members.length) * 10) / 10 : 0;
    return {
      teamKey: team.key,
      teamLabel: team.label,
      memberCount: members.length,
      totalPoints,
      averagePoints,
      correctTimeMs,
    };
  });
  rows.sort((a, b) => {
    if (a.averagePoints !== b.averagePoints) return b.averagePoints - a.averagePoints;
    if (a.totalPoints !== b.totalPoints) return b.totalPoints - a.totalPoints;
    if (a.correctTimeMs !== b.correctTimeMs) return a.correctTimeMs - b.correctTimeMs;
    return a.teamKey < b.teamKey ? -1 : a.teamKey > b.teamKey ? 1 : 0;
  });
  return rows.map((row, i) => ({ ...row, rank: i + 1 }));
}

/** Time com menos integrantes (empate: menor chave), usado na atribuição automática. */
export function pickBalancedTeam(teamCount: number | null, memberCounts: Readonly<Record<string, number>>): LiveTeamKey | null {
  const teams = liveTeamsFor(teamCount);
  if (teams.length === 0) return null;
  let best: LiveTeamKey = teams[0].key;
  for (const t of teams) {
    if ((memberCounts[t.key] ?? 0) < (memberCounts[best] ?? 0)) best = t.key;
  }
  return best;
}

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
  matchMode?: unknown;
  teamCount?: unknown;
}):
  | {
      ok: true;
      title: string;
      examVersionId: string;
      questionDurationSeconds: number;
      matchMode: LiveMatchMode;
      teamCount: number | null;
    }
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
  const matchMode = input.matchMode === undefined || input.matchMode === null ? "individual" : input.matchMode;
  if (matchMode !== "individual" && matchMode !== "teams") {
    return { ok: false, field: "matchMode", error: "Modo de disputa inválido." };
  }
  let teamCount: number | null = null;
  if (matchMode === "teams") {
    const raw = input.teamCount;
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < MIN_TEAM_COUNT || raw > MAX_TEAM_COUNT) {
      return {
        ok: false,
        field: "teamCount",
        error: `Escolha entre ${MIN_TEAM_COUNT} e ${MAX_TEAM_COUNT} equipes.`,
      };
    }
    teamCount = raw;
  } else if (input.teamCount !== undefined && input.teamCount !== null) {
    return { ok: false, field: "teamCount", error: "Equipes só se aplicam ao modo de batalha." };
  }
  return { ok: true, title, examVersionId, questionDurationSeconds: secs, matchMode, teamCount };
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
  matchMode: LiveMatchMode;
  teamCount: number | null;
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
  teamKey: string | null;
  teamLabel: string | null;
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
    matchMode: LiveMatchMode;
    teamCount: number | null;
  };
  teams: Array<{ key: string; label: string }>;
  /** Placar consolidado: rodadas anteriores durante question_open; completo em reveal/finished; null no lobby. */
  leaderboard: LiveLeaderboardEntry[] | null;
  teamStandings: LiveTeamStanding[] | null;
  participants: LiveRoomParticipantView[];
  /** Erros do próprio participante; somente em sala encerrada (ponte com o estudo). */
  myErrorCount: number | null;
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
    pointsAwarded?: number;
    basePoints?: number;
    speedBonus?: number;
    responseTimeMs?: number;
  } | null;
  reveal: {
    questionIndex: number;
    expectedAnswer: string;
    explanation: string;
    totalResponses: number;
    correctCount: number;
  } | null;
};
