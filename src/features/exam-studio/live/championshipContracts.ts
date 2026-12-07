import type { LiveMatchMode } from "./contracts";

export const EX3C_CONTRACT_VERSION = "ex3c.v1" as const;

export const championshipStatuses = ["active", "finished"] as const;
export type ChampionshipStatus = (typeof championshipStatuses)[number];

export const MIN_STAGE_WEIGHT = 0.1;
export const MAX_STAGE_WEIGHT = 10;
export const MAX_CHAMPIONSHIP_STAGES = 50;

export function validateChampionshipConfig(input: {
  title: unknown;
}): { ok: true; title: string } | { ok: false; field: string; error: string } {
  const title = typeof input.title === "string" ? input.title.trim().replace(/\s+/g, " ") : "";
  if (title.length < 3 || title.length > 140) {
    return { ok: false, field: "title", error: "O título do campeonato deve ter entre 3 e 140 caracteres." };
  }
  return { ok: true, title };
}

/** Peso da etapa em centésimos (inteiro) para somar sem erro de ponto flutuante. Padrão: 1,00. */
export function normalizeStageWeight(raw: unknown): { ok: true; weight: number } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true, weight: 1 };
  if (typeof raw !== "number" || !Number.isFinite(raw)) return { ok: false };
  if (raw < MIN_STAGE_WEIGHT || raw > MAX_STAGE_WEIGHT) return { ok: false };
  return { ok: true, weight: Math.round(raw * 100) / 100 };
}

export type ChampionshipStageResult = {
  participantId: string;
  userId: string;
  displayName: string;
  joinedAt: string;
  points: number;
  correctCount: number;
  /** Soma de response_time_ms apenas das respostas corretas da etapa. */
  correctTimeMs: number;
};

export type ChampionshipStageInput = {
  stageOrder: number;
  roomId: string;
  weight: number;
  finished: boolean;
  results: readonly ChampionshipStageResult[];
};

export type ChampionshipStanding = {
  rank: number;
  userId: string;
  displayName: string;
  /** Pontos ponderados (soma de points × peso das etapas finalizadas), com 2 casas. */
  weightedPoints: number;
  rawPoints: number;
  stageWins: number;
  correctCount: number;
  correctTimeMs: number;
  stagesPlayed: number;
  firstJoinedAt: string;
};

function stageWinner(results: readonly ChampionshipStageResult[]): ChampionshipStageResult | null {
  const sorted = [...results].sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points;
    if (a.correctTimeMs !== b.correctTimeMs) return a.correctTimeMs - b.correctTimeMs;
    const ja = Date.parse(a.joinedAt);
    const jb = Date.parse(b.joinedAt);
    if (ja !== jb) return ja - jb;
    return a.participantId < b.participantId ? -1 : a.participantId > b.participantId ? 1 : 0;
  });
  const top = sorted[0];
  return top && top.points > 0 ? top : null;
}

/**
 * Classificação geral. Somente etapas finalizadas contam (sigilo das etapas em andamento).
 * Ordem: pontos ponderados DESC, menor soma de tempo dos acertos, primeira participação
 * (joinedAt ASC) e userId ASC (estável entre etapas, pois o participantId muda por sala).
 */
export function aggregateChampionship(stages: readonly ChampionshipStageInput[]): ChampionshipStanding[] {
  const byUser = new Map<
    string,
    Omit<ChampionshipStanding, "rank" | "weightedPoints"> & { weightedCents: number }
  >();
  for (const stage of stages) {
    if (!stage.finished) continue;
    const weightCents = Math.round(stage.weight * 100);
    const winner = stageWinner(stage.results);
    for (const r of stage.results) {
      const current = byUser.get(r.userId) ?? {
        userId: r.userId,
        displayName: r.displayName,
        weightedCents: 0,
        rawPoints: 0,
        stageWins: 0,
        correctCount: 0,
        correctTimeMs: 0,
        stagesPlayed: 0,
        firstJoinedAt: r.joinedAt,
      };
      current.weightedCents += r.points * weightCents;
      current.rawPoints += r.points;
      current.correctCount += r.correctCount;
      current.correctTimeMs += r.correctTimeMs;
      current.stagesPlayed += 1;
      if (winner && winner.participantId === r.participantId) current.stageWins += 1;
      if (Date.parse(r.joinedAt) < Date.parse(current.firstJoinedAt)) current.firstJoinedAt = r.joinedAt;
      current.displayName = r.displayName;
      byUser.set(r.userId, current);
    }
  }
  return [...byUser.values()]
    .sort((a, b) => {
      if (a.weightedCents !== b.weightedCents) return b.weightedCents - a.weightedCents;
      if (a.correctTimeMs !== b.correctTimeMs) return a.correctTimeMs - b.correctTimeMs;
      const ja = Date.parse(a.firstJoinedAt);
      const jb = Date.parse(b.firstJoinedAt);
      if (ja !== jb) return ja - jb;
      return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
    })
    .map(({ weightedCents, ...rest }, i) => ({ ...rest, weightedPoints: weightedCents / 100, rank: i + 1 }));
}

export type ChampionshipSummary = {
  id: string;
  title: string;
  status: ChampionshipStatus;
  viewerRole: "host" | "participant";
  stageCount: number;
  createdAt: string;
};

/** Sem userId: participantes não veem identificadores de terceiros. */
export type ChampionshipStandingView = Omit<ChampionshipStanding, "userId"> & { isSelf: boolean };

export type ChampionshipStageView = {
  stageOrder: number;
  roomId: string;
  roomCode: string | null;
  roomTitle: string;
  roomStatus: string;
  matchMode: LiveMatchMode;
  weight: number;
};

export type ChampionshipDetail = {
  contractVersion: typeof EX3C_CONTRACT_VERSION;
  viewerRole: "host" | "participant";
  championship: {
    id: string;
    title: string;
    status: ChampionshipStatus;
    createdAt: string;
    finishedAt: string | null;
  };
  stages: ChampionshipStageView[];
  /** Apenas etapas finalizadas entram na classificação. */
  standings: ChampionshipStandingView[];
  podium: ChampionshipStandingView[] | null;
};

export type ChampionshipsDashboard = {
  contractVersion: typeof EX3C_CONTRACT_VERSION;
  championships: ChampionshipSummary[];
  /** Salas do host ainda não vinculadas a nenhum campeonato (para vincular etapas). */
  linkableRooms: Array<{ code: string; title: string; status: string }>;
};
