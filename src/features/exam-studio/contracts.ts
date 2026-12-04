/** EX-1A authoring API. The participant projection never contains a correction. */
export const questionKinds = [
  "single_choice", "multiple_choice", "true_false", "matching", "ordering",
  "fill_blank", "short_answer", "essay", "calculation", "programming",
] as const;
export const difficulties = ["easy", "medium", "hard"] as const;
export const examStyles = ["enem", "college", "competition", "custom"] as const;

export type QuestionKind = (typeof questionKinds)[number];
export type Difficulty = (typeof difficulties)[number];
export type ExamStyle = (typeof examStyles)[number];
export type ExamStudioId = string;
export type AssetRef = {
  fileId: string;
  hash: string;
  kind: "image" | "audio" | "video";
  alternative: string;
};

export type Provenance = {
  kind: "manual" | "ai" | "import";
  fileId?: string;
  page?: number;
  reference?: string;
};

type Entry = { id: string; text: string };
type QuestionFields = {
  single_choice: { options: Entry[] };
  multiple_choice: { options: Entry[] };
  true_false: Record<string, never>;
  matching: { left: Entry[]; right: Entry[] };
  ordering: { entries: Entry[] };
  fill_blank: { blanks: Entry[] };
  short_answer: { hint?: string };
  essay: { hint?: string };
  calculation: { unit?: string };
  programming: { language?: string };
};

type QuestionContent = {
  prompt: string;
  difficulty: Difficulty;
  assets: AssetRef[];
  justificationPrompt: string | null;
};

export type ParticipantQuestion = {
  [K in QuestionKind]: QuestionContent & { kind: K; fields: QuestionFields[K] }
}[QuestionKind];

export type ExamItem = { id: ExamStudioId; questionVersionId: ExamStudioId; maxUnits: number };
export type ExamInput = { title: string; instructions: string; items: ExamItem[] };
export type ExamPreview = {
  title: string;
  instructions: string;
  items: { id: ExamStudioId; maxUnits: number; question: ParticipantQuestion }[];
};

export type ResourceState = {
  id: ExamStudioId;
  revision: number;
  archived: boolean;
  updatedAt: string;
};

export type ExamDraft = ResourceState & { draft: ExamInput };
export type ExamSummary = ResourceState & { title: string; itemCount: number };
export type RevisionInput = { expectedRevision: number };
export type SaveExam = ExamInput & RevisionInput;
export type IdempotentRequest = { idempotencyKey: string };
export type CreateRequest<T> = IdempotentRequest & { draft: T };
export type DuplicateRequest = RevisionInput & IdempotentRequest;
export type QuestionApproval = DuplicateRequest;
export type ListInput = {
  page?: number;
  limit?: number;
  archived?: boolean;
  search?: string;
  discipline?: string;
  topic?: string;
  tag?: string;
  kind?: QuestionKind;
  difficulty?: Difficulty;
  style?: ExamStyle;
};
export type Page<T> = { items: T[]; page: number; limit: number; hasMore: boolean };
export type ExamStudioErrorCode =
  | "INVALID_INPUT" | "NOT_FOUND" | "REVISION_CONFLICT" | "IDEMPOTENCY_CONFLICT"
  | "INVALID_REFERENCE" | "ARCHIVED" | "EXAM_STUDIO_UNAVAILABLE" | "PUBLISH_BLOCKED";
export type ExamStudioErrorBody = {
  error: ExamStudioErrorCode;
  field?: string;
  currentRevision?: number;
};
