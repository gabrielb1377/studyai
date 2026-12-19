import type {
  ExamStudioId, ExamStyle, ParticipantQuestion, Provenance, QuestionKind, ResourceState, RevisionInput,
} from "./contracts";

export type RubricCriterion = { id: string; description: string; maxUnits: number };
type Allocated<K extends string> = { [P in K]: string } & { units: number };

type Corrections = {
  single_choice: { correctId: string };
  multiple_choice: { correct: Allocated<"optionId">[]; partial: boolean };
  true_false: { correct: boolean };
  matching: { pairs: (Allocated<"leftId"> & { rightId: string })[]; partial: boolean };
  ordering: { order: Allocated<"entryId">[]; partial: boolean };
  fill_blank: { answers: (Allocated<"blankId"> & { accepted: string[] })[]; partial: boolean };
  short_answer: { accepted: string[] };
  essay: { reference: string; rubric: RubricCriterion[] };
  calculation: { value: number; tolerance: number; rubric?: RubricCriterion[] };
  programming: { reference: string; rubric: RubricCriterion[] };
};

/** Private author-only answer data. Participant serializers use their own allowlist. */
export type PrivateCorrection<K extends QuestionKind> = Corrections[K] & {
  explanation?: string;
  justification?: { prompt: string; rubric: RubricCriterion[] };
};

export type QuestionInput = {
  [K in QuestionKind]: Omit<Extract<ParticipantQuestion, { kind: K }>, "justificationPrompt"> & {
    title: string;
    discipline: string;
    topics: string[];
    tags: string[];
    style: ExamStyle;
    maxUnits: number;
    provenance: Provenance;
    correction: PrivateCorrection<K>;
  };
}[QuestionKind];

export type SaveQuestion = QuestionInput & RevisionInput;
export type QuestionDraft = ResourceState & { draft: QuestionInput; latestVersionId: ExamStudioId | null };
export type QuestionSummary = ResourceState &
  Pick<QuestionInput, "title" | "discipline" | "topics" | "tags" | "kind" | "difficulty" | "style" | "maxUnits"> &
  { latestVersionId: ExamStudioId | null };
export type QuestionVersion = {
  id: ExamStudioId;
  questionId: ExamStudioId;
  sourceRevision: number;
  createdAt: string;
  question: QuestionInput;
};
