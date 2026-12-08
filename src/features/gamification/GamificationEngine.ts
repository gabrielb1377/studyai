/**
 * GAME-1 — Motor determinístico de gamificação.
 *
 * Código puro e isomórfico: o servidor é a única fonte de XP/moedas (tabela fixa por tipo de atividade) e
 * o cliente apenas exibe o resumo derivado dos eventos auditáveis. Nada aqui usa relógio, aleatoriedade ou rede.
 * Moedas são pontos virtuais não-monetários; nada é vendido nem concede vantagem de progresso (zero pay-to-win).
 */

export const GAMIFICATION_TIME_ZONE = "America/Sao_Paulo";

export const GAMIFICATION_KINDS = [
  "flashcard_review",
  "quiz_completed",
  "error_resolved",
  "study_session",
  "exam_attempt",
  "live_room_finished",
  "minigame_round",
  "lab_activity",
  "module_activity",
  "mission_bonus",
] as const;
export type GamificationKind = (typeof GAMIFICATION_KINDS)[number];

export interface KindRule {
  readonly xp: number;
  readonly coins: number;
  /** Máximo de eventos que pontuam por dia (anti-farm). */
  readonly dailyCap: number;
  readonly label: string;
}

export const KIND_RULES: Readonly<Record<GamificationKind, KindRule>> = {
  flashcard_review: { xp: 2, coins: 0, dailyCap: 50, label: "Flashcard revisado" },
  quiz_completed: { xp: 15, coins: 1, dailyCap: 10, label: "Quiz concluído" },
  error_resolved: { xp: 10, coins: 1, dailyCap: 20, label: "Erro resolvido" },
  study_session: { xp: 20, coins: 2, dailyCap: 6, label: "Sessão de estudo" },
  exam_attempt: { xp: 25, coins: 2, dailyCap: 10, label: "Tentativa de prova" },
  live_room_finished: { xp: 30, coins: 3, dailyCap: 5, label: "Sala ao vivo concluída" },
  minigame_round: { xp: 10, coins: 1, dailyCap: 20, label: "Rodada de minijogo" },
  lab_activity: { xp: 8, coins: 1, dailyCap: 15, label: "Atividade de laboratório" },
  module_activity: { xp: 6, coins: 0, dailyCap: 20, label: "Atividade de módulo" },
  mission_bonus: { xp: 0, coins: 5, dailyCap: 10, label: "Bônus de missão" },
};

export function isGamificationKind(value: unknown): value is GamificationKind {
  return typeof value === "string" && (GAMIFICATION_KINDS as readonly string[]).includes(value);
}

export interface GamificationEventRecord {
  readonly eventKey: string;
  readonly kind: GamificationKind;
  readonly xp: number;
  readonly coins: number;
  readonly discipline: string | null;
  /** Dia civil (YYYY-MM-DD) no fuso GAMIFICATION_TIME_ZONE. */
  readonly day: string;
}

export const EVENT_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9:_.\-/]{2,119}$/;
export const DISCIPLINE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Nível n começa em 50·n·(n−1) XP total (nível 1 = 0, nível 2 = 100, nível 3 = 300 …). */
export function xpForLevel(level: number): number {
  const n = Math.max(1, Math.floor(level));
  return 50 * n * (n - 1);
}

export function levelFromXp(xp: number): number {
  const safe = Math.max(0, Math.floor(xp));
  let level = 1;
  while (xpForLevel(level + 1) <= safe) level += 1;
  return level;
}

export function levelProgress(xp: number) {
  const level = levelFromXp(xp);
  const floor = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return { level, floor, next, into: Math.max(0, xp) - floor, needed: next - floor };
}

export function dayNumber(day: string): number {
  if (!DAY_RE.test(day)) throw new Error("Dia inválido.");
  const [year, month, date] = day.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, date) / 86_400_000);
}

export function dayFromNumber(value: number): string {
  return new Date(value * 86_400_000).toISOString().slice(0, 10);
}

/** Dia civil no fuso do produto para um instante; determinístico para o mesmo instante. */
export function civilDay(instant: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: GAMIFICATION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Segunda-feira (início) da semana do dia informado. */
export function weekStart(day: string): string {
  const number = dayNumber(day);
  const weekday = (number + 3) % 7; // 1970-01-01 foi quinta-feira → segunda = 0
  return dayFromNumber(number - weekday);
}

export interface MissionDefinition {
  readonly id: string;
  readonly period: "daily" | "weekly";
  readonly title: string;
  readonly kind: GamificationKind | "any";
  readonly target: number;
  readonly bonusCoins: number;
}

const DAILY_POOL: readonly MissionDefinition[] = [
  { id: "daily-flashcards", period: "daily", title: "Revisar 10 flashcards", kind: "flashcard_review", target: 10, bonusCoins: 2 },
  { id: "daily-quiz", period: "daily", title: "Concluir 1 quiz", kind: "quiz_completed", target: 1, bonusCoins: 2 },
  { id: "daily-errors", period: "daily", title: "Resolver 3 erros do caderno", kind: "error_resolved", target: 3, bonusCoins: 2 },
  { id: "daily-session", period: "daily", title: "Fazer 1 sessão de estudo", kind: "study_session", target: 1, bonusCoins: 2 },
  { id: "daily-minigame", period: "daily", title: "Jogar 2 rodadas de revisão", kind: "minigame_round", target: 2, bonusCoins: 2 },
  { id: "daily-any", period: "daily", title: "Registrar 3 atividades", kind: "any", target: 3, bonusCoins: 1 },
];

const WEEKLY_POOL: readonly MissionDefinition[] = [
  { id: "weekly-sessions", period: "weekly", title: "Concluir 5 sessões de estudo", kind: "study_session", target: 5, bonusCoins: 5 },
  { id: "weekly-quizzes", period: "weekly", title: "Concluir 4 quizzes", kind: "quiz_completed", target: 4, bonusCoins: 5 },
  { id: "weekly-any", period: "weekly", title: "Registrar 25 atividades", kind: "any", target: 25, bonusCoins: 5 },
];

/** Três missões diárias e uma semanal, escolhidas por rotação determinística do calendário. */
export function missionsForDay(day: string): MissionDefinition[] {
  const number = dayNumber(day);
  const daily = [0, 1, 2].map((offset) => DAILY_POOL[(number + offset * 2) % DAILY_POOL.length]);
  const week = Math.floor((dayNumber(weekStart(day)) + 3) / 7);
  return [...new Map(daily.map((mission) => [mission.id, mission])).values(), WEEKLY_POOL[week % WEEKLY_POOL.length]];
}

export function missionBonusKey(mission: MissionDefinition, day: string): string {
  return `mission:${mission.id}:${mission.period === "daily" ? day : weekStart(day)}`;
}

export function missionById(id: string, day: string): MissionDefinition | undefined {
  return missionsForDay(day).find((mission) => mission.id === id);
}

export interface MissionStatus extends MissionDefinition {
  readonly progress: number;
  readonly completed: boolean;
  readonly claimed: boolean;
  readonly bonusKey: string;
}

function activityCount(events: readonly GamificationEventRecord[], mission: MissionDefinition, from: string, to: string) {
  return events.filter(
    (event) =>
      event.kind !== "mission_bonus" &&
      event.day >= from &&
      event.day <= to &&
      (mission.kind === "any" || event.kind === mission.kind),
  ).length;
}

export function missionStatuses(events: readonly GamificationEventRecord[], today: string): MissionStatus[] {
  const claimed = new Set(events.filter((event) => event.kind === "mission_bonus").map((event) => event.eventKey));
  return missionsForDay(today).map((mission) => {
    const from = mission.period === "daily" ? today : weekStart(today);
    const progress = activityCount(events, mission, from, today);
    const bonusKey = missionBonusKey(mission, today);
    return { ...mission, progress: Math.min(progress, mission.target), completed: progress >= mission.target, claimed: claimed.has(bonusKey), bonusKey };
  });
}

export interface StreakSummary {
  readonly current: number;
  readonly best: number;
  readonly activeToday: boolean;
}

export function computeStreak(events: readonly GamificationEventRecord[], today: string): StreakSummary {
  const days = [...new Set(events.filter((event) => event.kind !== "mission_bonus").map((event) => dayNumber(event.day)))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let previous = Number.NEGATIVE_INFINITY;
  for (const day of days) {
    run = day === previous + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  const todayNumber = dayNumber(today);
  const set = new Set(days);
  const activeToday = set.has(todayNumber);
  let cursor = activeToday ? todayNumber : todayNumber - 1;
  let current = 0;
  while (set.has(cursor)) {
    current += 1;
    cursor -= 1;
  }
  return { current, best, activeToday };
}

export interface AchievementDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly target: number;
  readonly metric: "events" | "streak" | "xp" | "flashcards" | "quizzes" | "minigames" | "disciplines";
}

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  { id: "first-step", title: "Primeiro passo", description: "Registre sua primeira atividade de estudo.", target: 1, metric: "events" },
  { id: "streak-3", title: "Ritmo de 3 dias", description: "Estude em 3 dias seguidos.", target: 3, metric: "streak" },
  { id: "streak-7", title: "Semana constante", description: "Estude em 7 dias seguidos.", target: 7, metric: "streak" },
  { id: "xp-500", title: "500 XP", description: "Acumule 500 XP.", target: 500, metric: "xp" },
  { id: "xp-2000", title: "2.000 XP", description: "Acumule 2.000 XP.", target: 2000, metric: "xp" },
  { id: "flashcards-100", title: "Memória em dia", description: "Revise 100 flashcards.", target: 100, metric: "flashcards" },
  { id: "quizzes-10", title: "Treino de questões", description: "Conclua 10 quizzes.", target: 10, metric: "quizzes" },
  { id: "minigames-25", title: "Revisão ativa", description: "Jogue 25 rodadas de revisão.", target: 25, metric: "minigames" },
  { id: "disciplines-3", title: "Visão ampla", description: "Estude 3 disciplinas diferentes.", target: 3, metric: "disciplines" },
];

export interface AchievementStatus extends AchievementDefinition {
  readonly value: number;
  readonly unlocked: boolean;
}

export interface GamificationSummary {
  readonly today: string;
  readonly xp: number;
  readonly coins: number;
  readonly level: number;
  readonly levelFloor: number;
  readonly levelNext: number;
  readonly streak: StreakSummary;
  readonly missions: readonly MissionStatus[];
  readonly achievements: readonly AchievementStatus[];
  readonly todayCounts: Readonly<Record<string, number>>;
  readonly disciplineXp: Readonly<Record<string, number>>;
}

export function computeSummary(events: readonly GamificationEventRecord[], today: string): GamificationSummary {
  const xp = events.reduce((total, event) => total + event.xp, 0);
  const coins = events.reduce((total, event) => total + event.coins, 0);
  const progress = levelProgress(xp);
  const streak = computeStreak(events, today);
  const count = (kind: GamificationKind) => events.filter((event) => event.kind === kind).length;
  const disciplineXp: Record<string, number> = {};
  for (const event of events) {
    if (event.discipline) disciplineXp[event.discipline] = (disciplineXp[event.discipline] ?? 0) + event.xp;
  }
  const metrics: Record<AchievementDefinition["metric"], number> = {
    events: events.filter((event) => event.kind !== "mission_bonus").length,
    streak: streak.best,
    xp,
    flashcards: count("flashcard_review"),
    quizzes: count("quiz_completed"),
    minigames: count("minigame_round"),
    disciplines: Object.keys(disciplineXp).length,
  };
  const todayCounts: Record<string, number> = {};
  for (const event of events) if (event.day === today) todayCounts[event.kind] = (todayCounts[event.kind] ?? 0) + 1;
  return {
    today,
    xp,
    coins,
    level: progress.level,
    levelFloor: progress.floor,
    levelNext: progress.next,
    streak,
    missions: missionStatuses(events, today),
    achievements: ACHIEVEMENTS.map((achievement) => ({
      ...achievement,
      value: Math.min(metrics[achievement.metric], achievement.target),
      unlocked: metrics[achievement.metric] >= achievement.target,
    })),
    todayCounts,
    disciplineXp,
  };
}

export interface ScoringDecision {
  readonly xp: number;
  readonly coins: number;
  readonly capped: boolean;
}

/** Decide a pontuação: tabela fixa + teto diário por tipo. Eventos acima do teto são registrados com 0 XP. */
export function decideScore(kind: GamificationKind, countedToday: number): ScoringDecision {
  const rule = KIND_RULES[kind];
  if (countedToday >= rule.dailyCap) return { xp: 0, coins: 0, capped: true };
  return { xp: rule.xp, coins: rule.coins, capped: false };
}
