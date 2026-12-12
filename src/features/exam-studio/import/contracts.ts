/**
 * EX-1C: Contratos compartilhados para importação inteligente de provas.
 * Reutiliza integralmente os 10 formatos canônicos de EX-1A (`contracts.ts` e `authoring.ts`).
 * Não cria um segundo modelo de questão.
 */

import type { Difficulty, ExamStudioId, ExamStyle, QuestionKind } from "../contracts";
import type { QuestionInput } from "../authoring";

export const importSourceKinds = [
  "pdf",
  "docx",
  "image",
  "camera",
  "paste",
  "json",
  "csv",
] as const;

export type ImportSourceKind = (typeof importSourceKinds)[number];

export const IMPORT_LIMITS = {
  maxFileBytes: 20 * 1024 * 1024, // 20 MB
  maxPdfPages: 40,
  maxDocxUncompressedBytes: 25 * 1024 * 1024, // 25 MB
  maxDocxEntries: 400,
  maxDocxCompressionRatio: 100,
  maxPasteChars: 200_000,
  maxCandidatesPerBatch: 120,
  maxOcrConcurrency: 1,
  maxPersistConcurrency: 1,
  maxJobDurationMs: 5 * 60 * 1000, // 5 min
  minTextLettersPerPage: 40,
  lowOcrConfidenceThreshold: 70,
  similarTextThreshold: 0.72,
} as const;

export type ImportSource = {
  kind: ImportSourceKind;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  sha256?: string;
  exportedFrom?: "google_docs" | "generic";
};

export type ImportJobPhase =
  | "idle"
  | "validating"
  | "extracting"
  | "ocr"
  | "segmenting"
  | "deduplicating"
  | "reviewing"
  | "persisting"
  | "completed"
  | "cancelled"
  | "failed";

export type ImportProgress = {
  phase: ImportJobPhase;
  currentPage?: number;
  totalPages?: number;
  currentItem?: number;
  totalItems?: number;
  percent: number;
  message: string;
};

export type ImportWarningCode =
  | "OCR_LOW_CONFIDENCE"
  | "FORMULA_UNCERTAIN"
  | "IMAGE_NOT_EXTRACTED"
  | "TABLE_SIMPLIFIED"
  | "INCOMPLETE_QUESTION"
  | "AMBIGUOUS_KIND"
  | "AMBIGUOUS_ANSWER_KEY"
  | "ANSWER_KEY_UNVERIFIED"
  | "MISSING_CORRECTION"
  | "TRUNCATED_SOURCE"
  | "DUPLICATE_DETECTED"
  | "SIMILAR_TEXT_NOTICE";

export type ImportWarning = {
  code: ImportWarningCode;
  message: string;
  page?: number;
  line?: number;
};

export type ExtractedSourcePage = {
  page: number;
  method: "text" | "ocr" | "mixed" | "structured";
  text: string;
  confidence?: number;
  needsReview: boolean;
  uncertainLines: number[];
  warnings: ImportWarning[];
  imageCount: number;
  moneyRows?: import("./pdfChoiceLayout").MoneyRow[];
  tableCount: number;
  formulaCount: number;
  previewDataUrl?: string;
};

export type ExtractedDocument = {
  source: ImportSource;
  pages: ExtractedSourcePage[];
  warnings: ImportWarning[];
  truncated: boolean;
};

/**
 * Gabarito extraído de blocos ao final do material.
 * É SEMPRE uma sugestão não aprovada (`approved: false`).
 */
export type SuggestedAnswerKey = {
  questionNumber: string;
  rawValue: string;
  normalizedValue: string;
  sourcePage?: number;
  sourceReference?: string;
  ambiguous: boolean;
  approved: false;
  applied: boolean;
};

export type DuplicateResolution = "pending" | "skip" | "keep_separate" | "review";

export type DuplicateMatch = {
  scope: "batch" | "account";
  existingId: string;
  existingTitle: string;
  /**
   * `exact_fingerprint`: fingerprint canônico idêntico (duplicata forte).
   * `similar_text`: similaridade textual apenas informativa (NÃO prova duplicidade).
   */
  matchType: "exact_fingerprint" | "similar_text";
  similarity: number;
  resolution: DuplicateResolution;
};

export type ImportBatchDefaults = {
  discipline: string;
  topic: string;
  difficulty: Difficulty;
  style: ExamStyle;
  maxUnits: number;
};

export type CandidateQuestion = {
  tempId: string;
  index: number;
  questionNumber?: string;
  selected: boolean;
  /** Modelo canônico EX-1A — nenhum segundo modelo de questão é criado. */
  draft: QuestionInput;
  sourcePage?: number;
  sourceExcerpt: string;
  sourceLines?: { start: number; end: number };
  confidence?: number;
  warnings: ImportWarning[];
  incomplete: boolean;
  missingFields: string[];
  suggestedAnswerKey?: SuggestedAnswerKey;
  fingerprint: string;
  duplicates: DuplicateMatch[];
  reviewed: boolean;
};

export type ImportJob = {
  operationId: string;
  sessionUserId: string;
  sessionGeneration: number;
  source: ImportSource;
  phase: ImportJobPhase;
  progress: ImportProgress;
  pages: ExtractedSourcePage[];
  candidates: CandidateQuestion[];
  warnings: ImportWarning[];
  startedAt: string;
  finishedAt?: string;
  error?: string;
};

export type ImportPersistItemStatus =
  | "created"
  | "skipped_duplicate"
  | "skipped_unselected"
  | "skipped_incomplete"
  | "failed"
  | "cancelled";

export type ImportPersistItemResult = {
  tempId: string;
  title: string;
  kind: QuestionKind;
  idempotencyKey: string;
  status: ImportPersistItemStatus;
  questionId?: ExamStudioId;
  revision?: number;
  errorCode?: string;
  errorMessage?: string;
  retryable?: boolean;
};

export type ImportBatchReport = {
  operationId: string;
  sessionUserId: string;
  sessionGeneration: number;
  totalCandidates: number;
  totalSelected: number;
  created: number;
  skipped: number;
  failed: number;
  cancelled: number;
  /**
   * Verdadeiro quando ao menos 1 rascunho foi confirmado pelo servidor antes
   * de cancelamento ou falha parcial — nunca promete reversão do já gravado.
   */
  alreadyConfirmedNotice: boolean;
  items: ImportPersistItemResult[];
};

export type StructuredImportRow = {
  title?: string;
  prompt: string;
  kind?: QuestionKind;
  discipline?: string;
  topics?: string[];
  tags?: string[];
  difficulty?: Difficulty;
  style?: ExamStyle;
  maxUnits?: number;
  options?: string[];
  correct?: string | string[] | boolean | number;
  blanks?: string[];
  left?: string[];
  right?: string[];
  order?: string[];
  unit?: string;
  tolerance?: number;
  language?: string;
  hint?: string;
  reference?: string;
  explanation?: string;
};
