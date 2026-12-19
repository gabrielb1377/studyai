import type { ParticipantQuestion } from "../contracts";

export const ATTEMPT_CONTRACT_VERSION = "ex2b.v1" as const;
export const attemptStatuses = ["in_progress", "submitted", "expired", "invalidated"] as const;
export type AttemptStatus = (typeof attemptStatuses)[number];

export type AttemptAnswer = (
  | { kind: "single_choice"; optionId: string }
  | { kind: "multiple_choice"; optionIds: string[] }
  | { kind: "true_false"; value: boolean }
  | { kind: "matching"; pairs: Array<{ leftId: string; rightId: string }> }
  | { kind: "ordering"; entryIds: string[] }
  | { kind: "fill_blank"; values: Record<string, string> }
  | { kind: "short_answer" | "essay" | "programming"; text: string }
  | { kind: "calculation"; value: number | null; unit?: string }
) & { justification?: string };

export type AttemptSnapshot = {
  contractVersion: typeof ATTEMPT_CONTRACT_VERSION;
  attemptId: string;
  applicationId: string;
  examVersionId: string;
  participantId: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  deadlineAt: string | null;
  submittedAt: string | null;
  lastSavedAt: string | null;
  revision: number;
  serverNow: string;
  answers: Record<string, AttemptAnswer>;
  questions: Array<{ itemId: string; questionVersionId: string; maxUnits: number; question: ParticipantQuestion }>;
};

export type SaveAttemptAnswers = {
  requestId: string;
  expectedRevision: number;
  answers: Record<string, AttemptAnswer>;
};
export type SubmitAttempt = { requestId: string; expectedRevision: number };
export type AttemptReceipt = {
  attemptId: string;
  status: "submitted" | "expired";
  finalizedAt: string;
  revision: number;
};

/** Uma resposta parcial conta quando contém algum conteúdo efetivo. */
export function isAnswered(answer: AttemptAnswer): boolean {
  switch (answer.kind) {
    case "multiple_choice": return answer.optionIds.length > 0;
    case "matching": return answer.pairs.length > 0;
    case "ordering": return answer.entryIds.length > 0;
    case "fill_blank": return Object.values(answer.values).some(value => value.trim().length > 0);
    case "short_answer": case "essay": case "programming": return answer.text.trim().length > 0;
    case "calculation": return answer.value !== null;
    default: return true;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validIds(value: unknown, allowed: readonly string[]): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && allowed.includes(item)) &&
    new Set(value).size === value.length;
}
function text(value: unknown): value is string {
  return typeof value === "string" && value.length <= 8000;
}

/** Valida apenas a estrutura pública e as opções da questão, sem acessar dados de correção. */
export function validateAttemptAnswer(question: ParticipantQuestion, value: unknown): value is AttemptAnswer {
  if (!isRecord(value) || value.kind !== question.kind) return false;
  const allowedFields: Record<ParticipantQuestion["kind"], readonly string[]> = {
    single_choice: ["kind", "optionId"],
    multiple_choice: ["kind", "optionIds"],
    true_false: ["kind", "value"],
    matching: ["kind", "pairs"],
    ordering: ["kind", "entryIds"],
    fill_blank: ["kind", "values"],
    short_answer: ["kind", "text"],
    essay: ["kind", "text"],
    calculation: ["kind", "value", "unit"],
    programming: ["kind", "text"],
  };
  if (Object.keys(value).some((key) => key !== "justification" && !allowedFields[question.kind].includes(key))) return false;
  if (value.justification !== undefined && (question.justificationPrompt === null || !text(value.justification))) return false;
  switch (question.kind) {
    case "single_choice":
      return typeof value.optionId === "string" && question.fields.options.some(({ id }) => id === value.optionId);
    case "multiple_choice":
      return validIds(value.optionIds, question.fields.options.map(({ id }) => id));
    case "true_false":
      return typeof value.value === "boolean";
    case "matching": {
      if (!Array.isArray(value.pairs)) return false;
      const left = question.fields.left.map(({ id }) => id);
      const right = question.fields.right.map(({ id }) => id);
      const pairs = value.pairs;
      return pairs.every((pair) => isRecord(pair) && Object.keys(pair).every((key) => key === "leftId" || key === "rightId") && typeof pair.leftId === "string" && left.includes(pair.leftId) &&
        typeof pair.rightId === "string" && right.includes(pair.rightId)) &&
        new Set(pairs.map((pair) => pair.leftId)).size === pairs.length;
    }
    case "ordering":
      return validIds(value.entryIds, question.fields.entries.map(({ id }) => id));
    case "fill_blank":
      return isRecord(value.values) && Object.entries(value.values).every(([id, answer]) =>
        question.fields.blanks.some((blank) => blank.id === id) && text(answer));
    case "short_answer":
    case "essay":
    case "programming":
      return text(value.text);
    case "calculation":
      return (value.value === null || (typeof value.value === "number" && Number.isFinite(value.value))) &&
        (value.unit === undefined || (typeof value.unit === "string" && value.unit.length <= 80));
  }
}
