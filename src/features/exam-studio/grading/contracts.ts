import type { AnswerKeyVisibility, ExamApplicationStatus, ScoreVisibility } from "../applications/contracts";
import type { AttemptAnswer, AttemptStatus } from "../attempts/contracts";
import type { QuestionInput } from "../authoring";
import type { SyntheticAnswerPayload } from "../ai/contracts";
import type { QuestionKind } from "../contracts";

export const gradingStatuses = ["pending", "partial", "graded", "released"] as const;
export const gradingSources = ["pending", "deterministic", "ai_assisted", "manual"] as const;

export type AttemptGradingStatus = (typeof gradingStatuses)[number];
export type ItemGradingSource = (typeof gradingSources)[number];

export type AttemptItemGrade = {
  attemptId: string;
  itemId: string;
  questionVersionId: string;
  autoScore: number | null;
  aiSuggestedScore: number | null;
  finalScore: number | null;
  maxScore: number;
  gradingSource: ItemGradingSource;
  feedback: string;
  aiRationale: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  updatedAt: string;
};

export type OrganizerGradingItem = AttemptItemGrade & {
  prompt: string;
  kind: QuestionKind;
  answer: AttemptAnswer | null;
  needsManualOrAi: boolean;
};

export type OrganizerGradingAttempt = {
  attemptId: string;
  participantId: string;
  userId: string;
  displayName: string;
  email: string;
  attemptNumber: number;
  status: AttemptStatus;
  submittedAt: string | null;
  finalizedAt: string | null;
  gradingStatus: AttemptGradingStatus;
  totalScore: number | null;
  maxTotalScore: number;
  releasedAt: string | null;
  items: OrganizerGradingItem[];
};

export type OrganizerGradingOverview = {
  applicationId: string;
  applicationStatus: ExamApplicationStatus;
  scoreVisibility: ScoreVisibility;
  answerKeyVisibility: AnswerKeyVisibility;
  attempts: OrganizerGradingAttempt[];
};

export type ParticipantItemResult = {
  itemId: string;
  prompt: string;
  kind: QuestionKind;
  maxScore: number;
  finalScore: number | null;
  feedback: string;
  expectedAnswer?: string;
  explanation?: string;
};

export type ParticipantAttemptResult = {
  attemptId: string;
  status: AttemptStatus;
  submittedAt: string | null;
  finalizedAt: string | null;
  invalidated: boolean;
  released: boolean;
  answerKeyReleased: boolean;
  gradingStatus: AttemptGradingStatus;
  totalScore: number | null;
  maxTotalScore: number | null;
  releasedAt: string | null;
  rankPosition: number | null;
  rankTotal: number | null;
  message: string;
  items: ParticipantItemResult[];
};

/** Converte resposta EX-2B para o payload de avaliação EX-1D sem duplicar lógica. */
export function toSyntheticAnswer(answer: AttemptAnswer | undefined): SyntheticAnswerPayload {
  if (!answer) return {};
  const justificationText = answer.justification;
  switch (answer.kind) {
    case "single_choice":
      return { selectedOptionId: answer.optionId, justificationText };
    case "multiple_choice":
      return { selectedOptionIds: answer.optionIds, justificationText };
    case "true_false":
      return { booleanValue: answer.value, justificationText };
    case "matching":
      return { pairs: answer.pairs, justificationText };
    case "ordering":
      return { order: answer.entryIds, justificationText };
    case "fill_blank":
      return { blankAnswers: answer.values, justificationText };
    case "short_answer":
    case "essay":
      return { textAnswer: answer.text, justificationText };
    case "programming":
      return { codeText: answer.text, justificationText };
    case "calculation":
      return { numericValue: answer.value ?? undefined, unit: answer.unit, justificationText };
  }
}

export function validateManualGradeInput(
  value: unknown,
  maxScore: number,
): { ok: true; finalScore: number; feedback: string } | { ok: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Dados de correção inválidos." };
  }
  const raw = value as { itemId?: unknown; finalScore?: unknown; feedback?: unknown };
  if (typeof raw.finalScore !== "number" || !Number.isInteger(raw.finalScore) || raw.finalScore < 0 || raw.finalScore > maxScore) {
    return { ok: false, error: `A nota deve ser um inteiro entre 0 e ${maxScore}.` };
  }
  if (raw.feedback !== undefined && typeof raw.feedback !== "string") {
    return { ok: false, error: "Feedback deve ser texto." };
  }
  const feedback = typeof raw.feedback === "string" ? raw.feedback.trim().slice(0, 2000) : "";
  return { ok: true, finalScore: raw.finalScore, feedback };
}

export function computeGradingRollup(
  grades: ReadonlyArray<{ finalScore: number | null; maxScore: number }>,
  alreadyReleased: boolean,
): { totalScore: number | null; maxTotalScore: number; allGraded: boolean; gradingStatus: AttemptGradingStatus } {
  const maxTotalScore = grades.reduce((sum, g) => sum + g.maxScore, 0);
  if (grades.length === 0) {
    return { totalScore: 0, maxTotalScore: 0, allGraded: false, gradingStatus: "pending" };
  }
  const gradedCount = grades.filter((g) => g.finalScore !== null).length;
  const allGraded = gradedCount === grades.length;
  const totalScore = gradedCount > 0 ? grades.reduce((sum, g) => sum + (g.finalScore ?? 0), 0) : null;
  const gradingStatus: AttemptGradingStatus = alreadyReleased && allGraded
    ? "released"
    : allGraded
      ? "graded"
      : gradedCount > 0
        ? "partial"
        : "pending";
  return { totalScore, maxTotalScore, allGraded, gradingStatus };
}

export function isWindowClosed(
  status: ExamApplicationStatus,
  closesAt: string | null,
  serverNowMs: number,
): boolean {
  if (status === "closed" || status === "archived") return true;
  if (closesAt && Number.isFinite(Date.parse(closesAt)) && serverNowMs >= Date.parse(closesAt)) return true;
  return false;
}

export function resolveParticipantRelease(input: {
  attemptStatus: AttemptStatus;
  gradingStatus: AttemptGradingStatus;
  releasedAt: string | null;
  allGraded: boolean;
  appStatus: ExamApplicationStatus;
  closesAt: string | null;
  scoreVisibility: ScoreVisibility;
  answerKeyVisibility: AnswerKeyVisibility;
  serverNowMs: number;
}): { invalidated: boolean; scoreReleased: boolean; answerKeyReleased: boolean } {
  if (input.attemptStatus === "in_progress") {
    return { invalidated: false, scoreReleased: false, answerKeyReleased: false };
  }
  if (input.attemptStatus === "invalidated") {
    return { invalidated: true, scoreReleased: false, answerKeyReleased: false };
  }
  const closed = isWindowClosed(input.appStatus, input.closesAt, input.serverNowMs);
  const scoreReleased =
    input.releasedAt !== null ||
    input.gradingStatus === "released" ||
    (input.scoreVisibility === "after_close" && closed && input.allGraded);

  if (!scoreReleased) {
    return { invalidated: false, scoreReleased: false, answerKeyReleased: false };
  }

  const answerKeyReleased =
    input.answerKeyVisibility === "after_close"
      ? closed
      : input.answerKeyVisibility === "manual"
        ? input.releasedAt !== null
        : false;

  return { invalidated: false, scoreReleased: true, answerKeyReleased };
}

export function formatExpectedAnswer(question: QuestionInput): string {
  switch (question.kind) {
    case "single_choice": {
      const opt = question.fields.options.find((o) => o.id === question.correction.correctId);
      return opt ? opt.text : question.correction.correctId;
    }
    case "multiple_choice": {
      const ids = new Set(question.correction.correct.map((c) => c.optionId));
      return question.fields.options
        .filter((o) => ids.has(o.id))
        .map((o) => o.text)
        .join("; ");
    }
    case "true_false":
      return question.correction.correct ? "Verdadeiro" : "Falso";
    case "matching":
      return question.correction.pairs
        .map((p) => {
          const left = question.fields.left.find((l) => l.id === p.leftId)?.text ?? p.leftId;
          const right = question.fields.right.find((r) => r.id === p.rightId)?.text ?? p.rightId;
          return `${left} → ${right}`;
        })
        .join("; ");
    case "ordering":
      return question.correction.order
        .map((item) => question.fields.entries.find((e) => e.id === item.entryId)?.text ?? item.entryId)
        .join(" → ");
    case "fill_blank":
      return question.correction.answers
        .map((b) => `${b.blankId}: ${b.accepted.join(" / ")}`)
        .join("; ");
    case "short_answer":
      return question.correction.accepted.join(" / ");
    case "calculation":
      return `${question.correction.value}${question.fields.unit ? ` ${question.fields.unit}` : ""}`;
    case "essay":
    case "programming":
      return question.correction.reference;
  }
}

export function projectParticipantAttemptResult(input: {
  attemptId: string;
  attemptStatus: AttemptStatus;
  submittedAt: string | null;
  finalizedAt: string | null;
  gradingStatus: AttemptGradingStatus;
  totalScore: number | null;
  maxTotalScore: number | null;
  releasedAt: string | null;
  appStatus: ExamApplicationStatus;
  closesAt: string | null;
  scoreVisibility: ScoreVisibility;
  answerKeyVisibility: AnswerKeyVisibility;
  serverNowMs: number;
  rankPosition?: number | null;
  rankTotal?: number | null;
  items: Array<{
    itemId: string;
    prompt: string;
    kind: QuestionKind;
    maxScore: number;
    finalScore: number | null;
    feedback: string;
    question: QuestionInput;
  }>;
}): ParticipantAttemptResult {
  const allGraded = input.items.length > 0 && input.items.every((i) => i.finalScore !== null);
  const { invalidated, scoreReleased, answerKeyReleased } = resolveParticipantRelease({
    attemptStatus: input.attemptStatus,
    gradingStatus: input.gradingStatus,
    releasedAt: input.releasedAt,
    allGraded,
    appStatus: input.appStatus,
    closesAt: input.closesAt,
    scoreVisibility: input.scoreVisibility,
    answerKeyVisibility: input.answerKeyVisibility,
    serverNowMs: input.serverNowMs,
  });

  if (invalidated) {
    return {
      attemptId: input.attemptId,
      status: input.attemptStatus,
      submittedAt: input.submittedAt,
      finalizedAt: input.finalizedAt,
      invalidated: true,
      released: false,
      answerKeyReleased: false,
      gradingStatus: input.gradingStatus,
      totalScore: null,
      maxTotalScore: null,
      releasedAt: null,
      rankPosition: null,
      rankTotal: null,
      message: "Tentativa invalidada após revisão humana. A nota não é contabilizada.",
      items: [],
    };
  }

  if (!scoreReleased) {
    return {
      attemptId: input.attemptId,
      status: input.attemptStatus,
      submittedAt: input.submittedAt,
      finalizedAt: input.finalizedAt,
      invalidated: false,
      released: false,
      answerKeyReleased: false,
      gradingStatus: input.gradingStatus,
      totalScore: null,
      maxTotalScore: null,
      releasedAt: null,
      rankPosition: null,
      rankTotal: null,
      message: "Aguardando liberação de resultados pelo organizador.",
      items: [],
    };
  }

  return {
    attemptId: input.attemptId,
    status: input.attemptStatus,
    submittedAt: input.submittedAt,
    finalizedAt: input.finalizedAt,
    invalidated: false,
    released: true,
    answerKeyReleased,
    gradingStatus: "released",
    totalScore: input.totalScore,
    maxTotalScore: input.maxTotalScore,
    releasedAt: input.releasedAt,
    rankPosition: input.rankPosition ?? null,
    rankTotal: input.rankTotal ?? null,
    message: answerKeyReleased
      ? "Resultado e gabarito liberados."
      : "Resultado liberado. Gabarito não disponibilizado para esta aplicação.",
    items: input.items.map((item) => ({
      itemId: item.itemId,
      prompt: item.prompt,
      kind: item.kind,
      maxScore: item.maxScore,
      finalScore: item.finalScore,
      feedback: item.feedback,
      ...(answerKeyReleased
        ? {
            expectedAnswer: formatExpectedAnswer(item.question),
            explanation: item.question.correction.explanation,
          }
        : {}),
    })),
  };
}
