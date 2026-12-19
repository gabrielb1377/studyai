import type { ExamApplicationStatus } from "../applications/contracts";
import type { AttemptStatus } from "../attempts/contracts";
import type { QuestionKind } from "../contracts";
import type { AttemptGradingStatus } from "../grading/contracts";

export const EXAM_ANALYTICS_CONTRACT_VERSION = "ex2ef.v1" as const;

export type ScoreBandId = "below_50" | "band_50_69" | "band_70_89" | "band_90_100";

export const scoreBandDefinitions: ReadonlyArray<{
  id: ScoreBandId;
  label: string;
  minPercent: number;
  maxPercentExclusive: number;
}> = [
  { id: "below_50", label: "Abaixo de 50%", minPercent: 0, maxPercentExclusive: 50 },
  { id: "band_50_69", label: "50% a 69%", minPercent: 50, maxPercentExclusive: 70 },
  { id: "band_70_89", label: "70% a 89%", minPercent: 70, maxPercentExclusive: 90 },
  { id: "band_90_100", label: "90% a 100%", minPercent: 90, maxPercentExclusive: 101 },
];

export type AnalyticsFunnel = {
  invitesTotal: number;
  activeInvites: number;
  authorizedParticipants: number;
  declinedParticipants: number;
  revokedParticipants: number;
  startedAttempts: number;
  inProgressAttempts: number;
  submittedAttempts: number;
  expiredAttempts: number;
  pendingGradingAttempts: number;
  gradedAttempts: number;
  releasedAttempts: number;
  invalidatedAttempts: number;
};

export type AnalyticsPerformance = {
  validGradedCount: number;
  meanScore: number | null;
  medianScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  maxPossibleScore: number | null;
  meanPercent: number | null;
  medianPercent: number | null;
  minPercent: number | null;
  maxPercent: number | null;
};

export type ScoreBandBucket = {
  id: ScoreBandId;
  label: string;
  count: number;
  percentOfGraded: number;
};

export type QuestionAnalyticsEntry = {
  itemId: string;
  position: number;
  prompt: string;
  kind: QuestionKind;
  maxScore: number;
  gradedCount: number;
  averageScore: number | null;
  accuracyRate: number | null;
  missRate: number | null;
  fullScoreCount: number;
  fullScoreRate: number | null;
};

export type RankableAttemptInput = {
  attemptId: string;
  participantId: string;
  userId: string;
  displayName: string;
  email: string;
  attemptNumber: number;
  status: AttemptStatus;
  gradingStatus: AttemptGradingStatus;
  totalScore: number | null;
  maxTotalScore: number | null;
  startedAt: string;
  submittedAt: string | null;
  finalizedAt: string | null;
  releasedAt: string | null;
};

export type RankingEntry = {
  rank: number;
  attemptId: string;
  participantId: string;
  userId: string;
  displayName: string;
  email: string;
  attemptNumber: number;
  status: Exclude<AttemptStatus, "in_progress" | "invalidated">;
  gradingStatus: AttemptGradingStatus;
  totalScore: number;
  maxTotalScore: number;
  percent: number;
  durationSeconds: number | null;
  startedAt: string;
  finishedAt: string | null;
  releasedAt: string | null;
};

export type InvalidatedAttemptEntry = {
  attemptId: string;
  participantId: string;
  userId: string;
  displayName: string;
  email: string;
  attemptNumber: number;
  startedAt: string;
  submittedAt: string | null;
  finalizedAt: string | null;
  reason: string;
};

export type ExamApplicationAnalytics = {
  contractVersion: typeof EXAM_ANALYTICS_CONTRACT_VERSION;
  applicationId: string;
  applicationName: string;
  applicationStatus: ExamApplicationStatus;
  generatedAt: string;
  funnel: AnalyticsFunnel;
  performance: AnalyticsPerformance;
  bands: ScoreBandBucket[];
  questions: QuestionAnalyticsEntry[];
  ranking: RankingEntry[];
  invalidatedAttempts: InvalidatedAttemptEntry[];
};

function parseMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function isValidGradedAttempt(attempt: {
  status: AttemptStatus;
  gradingStatus: AttemptGradingStatus;
  totalScore: number | null;
  maxTotalScore: number | null;
}): boolean {
  if (attempt.status === "invalidated" || attempt.status === "in_progress") {
    return false;
  }
  if (attempt.gradingStatus !== "graded" && attempt.gradingStatus !== "released") {
    return false;
  }
  return (
    typeof attempt.totalScore === "number" &&
    Number.isFinite(attempt.totalScore) &&
    typeof attempt.maxTotalScore === "number" &&
    Number.isFinite(attempt.maxTotalScore) &&
    attempt.maxTotalScore > 0
  );
}

export function computeDurationMs(startedAt: string, endAt: string | null): number | null {
  const startMs = parseMs(startedAt);
  const endMs = parseMs(endAt);
  if (startMs === null || endMs === null) return null;
  return Math.max(0, endMs - startMs);
}

export function formatDurationCompact(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const rounded = Math.round(seconds);
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

export function computePerformanceStats(
  validAttempts: ReadonlyArray<{ totalScore: number; maxTotalScore: number }>,
): { performance: AnalyticsPerformance; bands: ScoreBandBucket[] } {
  const n = validAttempts.length;
  if (n === 0) {
    return {
      performance: {
        validGradedCount: 0,
        meanScore: null,
        medianScore: null,
        minScore: null,
        maxScore: null,
        maxPossibleScore: null,
        meanPercent: null,
        medianPercent: null,
        minPercent: null,
        maxPercent: null,
      },
      bands: scoreBandDefinitions.map((band) => ({
        id: band.id,
        label: band.label,
        count: 0,
        percentOfGraded: 0,
      })),
    };
  }

  const normalized = validAttempts
    .filter((item) => item.maxTotalScore > 0 && Number.isFinite(item.totalScore))
    .map((item) => ({
      totalScore: item.totalScore,
      maxTotalScore: item.maxTotalScore,
      percent: Math.min(100, Math.max(0, (item.totalScore / item.maxTotalScore) * 100)),
    }));

  if (normalized.length === 0) {
    return computePerformanceStats([]);
  }

  const sortedScores = normalized.map((item) => item.totalScore).sort((a, b) => a - b);
  const sortedPercents = normalized.map((item) => item.percent).sort((a, b) => a - b);
  const count = normalized.length;
  const sumScores = sortedScores.reduce((acc, value) => acc + value, 0);
  const sumPercents = sortedPercents.reduce((acc, value) => acc + value, 0);

  const mid = Math.floor(count / 2);
  const medianScoreRaw =
    count % 2 === 1 ? sortedScores[mid] : (sortedScores[mid - 1] + sortedScores[mid]) / 2;
  const medianPercentRaw =
    count % 2 === 1 ? sortedPercents[mid] : (sortedPercents[mid - 1] + sortedPercents[mid]) / 2;

  const bandCounts = new Map<ScoreBandId, number>(scoreBandDefinitions.map((band) => [band.id, 0]));
  for (const entry of normalized) {
    const bucket =
      scoreBandDefinitions.find(
        (def) => entry.percent >= def.minPercent && entry.percent < def.maxPercentExclusive,
      ) ?? scoreBandDefinitions[scoreBandDefinitions.length - 1];
    bandCounts.set(bucket.id, (bandCounts.get(bucket.id) ?? 0) + 1);
  }

  return {
    performance: {
      validGradedCount: count,
      meanScore: Math.round((sumScores / count) * 100) / 100,
      medianScore: Math.round(medianScoreRaw * 100) / 100,
      minScore: sortedScores[0],
      maxScore: sortedScores[count - 1],
      maxPossibleScore: Math.max(...normalized.map((item) => item.maxTotalScore)),
      meanPercent: roundOneDecimal(sumPercents / count),
      medianPercent: roundOneDecimal(medianPercentRaw),
      minPercent: roundOneDecimal(sortedPercents[0]),
      maxPercent: roundOneDecimal(sortedPercents[count - 1]),
    },
    bands: scoreBandDefinitions.map((band) => {
      const bucketCount = bandCounts.get(band.id) ?? 0;
      return {
        id: band.id,
        label: band.label,
        count: bucketCount,
        percentOfGraded: roundOneDecimal((bucketCount / count) * 100),
      };
    }),
  };
}

export function rankValidAttempts(attempts: ReadonlyArray<RankableAttemptInput>): {
  ranking: RankingEntry[];
  invalidated: RankableAttemptInput[];
} {
  const invalidated = attempts.filter((attempt) => attempt.status === "invalidated");
  const validWithSortKeys = attempts
    .filter((attempt) => isValidGradedAttempt(attempt))
    .map((attempt) => {
      const finishedAt = attempt.submittedAt ?? attempt.finalizedAt;
      const durationMs = computeDurationMs(attempt.startedAt, finishedAt);
      const finishedMs = parseMs(finishedAt);
      return {
        attempt,
        finishedAt,
        durationMs: durationMs ?? Number.MAX_SAFE_INTEGER,
        durationSeconds: durationMs === null ? null : Math.round(durationMs / 1000),
        finishedMs: finishedMs ?? Number.MAX_SAFE_INTEGER,
        wasSubmitted: attempt.submittedAt !== null ? 0 : 1,
      };
    });

  validWithSortKeys.sort((a, b) => {
    const scoreDiff = (b.attempt.totalScore ?? 0) - (a.attempt.totalScore ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    if (a.durationMs !== b.durationMs) return a.durationMs - b.durationMs;
    if (a.finishedMs !== b.finishedMs) return a.finishedMs - b.finishedMs;
    if (a.wasSubmitted !== b.wasSubmitted) return a.wasSubmitted - b.wasSubmitted;
    if (a.attempt.attemptNumber !== b.attempt.attemptNumber) {
      return a.attempt.attemptNumber - b.attempt.attemptNumber;
    }
    return a.attempt.attemptId.localeCompare(b.attempt.attemptId);
  });

  const ranking: RankingEntry[] = validWithSortKeys.map((entry, idx) => {
    const totalScore = entry.attempt.totalScore ?? 0;
    const maxTotalScore = entry.attempt.maxTotalScore ?? 1;
    const percent = roundOneDecimal(Math.min(100, Math.max(0, (totalScore / maxTotalScore) * 100)));
    return {
      rank: idx + 1,
      attemptId: entry.attempt.attemptId,
      participantId: entry.attempt.participantId,
      userId: entry.attempt.userId,
      displayName: entry.attempt.displayName,
      email: entry.attempt.email,
      attemptNumber: entry.attempt.attemptNumber,
      status: entry.attempt.status === "expired" ? "expired" : "submitted",
      gradingStatus: entry.attempt.gradingStatus,
      totalScore,
      maxTotalScore,
      percent,
      durationSeconds: entry.durationSeconds,
      startedAt: entry.attempt.startedAt,
      finishedAt: entry.finishedAt,
      releasedAt: entry.attempt.releasedAt,
    };
  });

  return { ranking, invalidated };
}

export function computeQuestionAnalytics(
  items: ReadonlyArray<{
    itemId: string;
    position: number;
    prompt: string;
    kind: QuestionKind;
    maxScore: number;
  }>,
  grades: ReadonlyArray<{
    itemId: string;
    finalScore: number | null;
    maxScore: number;
  }>,
): QuestionAnalyticsEntry[] {
  const statsByItem = new Map<
    string,
    { sumScore: number; sumMaxScore: number; count: number; fullCount: number }
  >();

  for (const grade of grades) {
    if (grade.finalScore === null || !Number.isFinite(grade.finalScore) || grade.maxScore <= 0) continue;
    const current = statsByItem.get(grade.itemId) ?? { sumScore: 0, sumMaxScore: 0, count: 0, fullCount: 0 };
    current.sumScore += grade.finalScore;
    current.sumMaxScore += grade.maxScore;
    current.count += 1;
    if (grade.finalScore >= grade.maxScore) {
      current.fullCount += 1;
    }
    statsByItem.set(grade.itemId, current);
  }

  return items.map((item) => {
    const bucket = statsByItem.get(item.itemId);
    if (!bucket || bucket.count === 0 || bucket.sumMaxScore <= 0) {
      return {
        itemId: item.itemId,
        position: item.position,
        prompt: item.prompt,
        kind: item.kind,
        maxScore: item.maxScore,
        gradedCount: 0,
        averageScore: null,
        accuracyRate: null,
        missRate: null,
        fullScoreCount: 0,
        fullScoreRate: null,
      };
    }

    const accuracyRate = roundOneDecimal(Math.min(100, Math.max(0, (bucket.sumScore / bucket.sumMaxScore) * 100)));
    const fullScoreRate = roundOneDecimal((bucket.fullCount / bucket.count) * 100);
    return {
      itemId: item.itemId,
      position: item.position,
      prompt: item.prompt,
      kind: item.kind,
      maxScore: item.maxScore,
      gradedCount: bucket.count,
      averageScore: Math.round((bucket.sumScore / bucket.count) * 100) / 100,
      accuracyRate,
      missRate: roundOneDecimal(100 - accuracyRate),
      fullScoreCount: bucket.fullCount,
      fullScoreRate,
    };
  });
}
