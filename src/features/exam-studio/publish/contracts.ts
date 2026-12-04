import type { AssetRef, ExamStudioId, ParticipantQuestion, QuestionKind } from "../contracts";
import type { QuestionInput } from "../authoring";

export type PublicationCheckStatus = "pass" | "warn" | "fail";

export type PublicationChecklistItem = {
  id: string;
  label: string;
  status: PublicationCheckStatus;
  detail: string;
  blocking: boolean;
};

export type RetainedAssetStatus = AssetRef & {
  questionVersionId: ExamStudioId;
  questionTitle: string;
  available: boolean;
  retainedByPublishedVersion: boolean;
  mimeType?: string;
  issue?: string;
};

export type ExportLimitationWarning = {
  code: "MEDIA_NOT_EMBEDDABLE_IN_PDF" | "MEDIA_UNAVAILABLE" | "UNSUPPORTED_PDF_GLYPHS";
  message: string;
  fileId?: string;
  kind?: AssetRef["kind"];
};

export type ExamChangeSummary = {
  titleChanged: boolean;
  instructionsChanged: boolean;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  reorderedCount: number;
  totalUnitsBefore: number;
  totalUnitsAfter: number;
};

export type ExamDiffItemStatus = "added" | "removed" | "modified" | "reordered" | "unchanged";

export type ExamDiffItem = {
  status: ExamDiffItemStatus;
  itemId: ExamStudioId;
  questionVersionId: ExamStudioId;
  title: string;
  kind: QuestionKind;
  positionBefore: number | null;
  positionAfter: number | null;
  maxUnitsBefore: number | null;
  maxUnitsAfter: number | null;
  questionVersionBefore: ExamStudioId | null;
  questionVersionAfter: ExamStudioId | null;
};

export type ExamVersionDiff = {
  baseLabel: string;
  targetLabel: string;
  hasChanges: boolean;
  titleChanged: { before: string; after: string } | null;
  instructionsChanged: { before: string; after: string } | null;
  totalUnitsBefore: number;
  totalUnitsAfter: number;
  items: ExamDiffItem[];
  mediaAdded: AssetRef[];
  mediaRemoved: AssetRef[];
  mediaRetained: AssetRef[];
  summary: ExamChangeSummary;
};

export type PublishedExamVersionSummary = {
  id: ExamStudioId;
  examId: ExamStudioId;
  versionNumber: number;
  sourceRevision: number;
  createdAt: string;
  title: string;
  releaseNotes: string;
  contentHash: string;
  totalUnits: number;
  questionCount: number;
  mediaCount: number;
  previousVersionId: ExamStudioId | null;
  changeSummary: ExamChangeSummary | null;
};

export type PublishedExamItemSnapshot = {
  id: ExamStudioId;
  questionVersionId: ExamStudioId;
  maxUnits: number;
  question: ParticipantQuestion;
  authorQuestion?: QuestionInput;
};

export type PublishedExamVersionDetail = PublishedExamVersionSummary & {
  instructions: string;
  items: PublishedExamItemSnapshot[];
  mediaAssets: RetainedAssetStatus[];
  exportWarnings?: ExportLimitationWarning[];
};

export type ExamPublicationReadiness = {
  examId: ExamStudioId;
  revision: number;
  archived: boolean;
  ready: boolean;
  blockingCount: number;
  warningCount: number;
  checks: PublicationChecklistItem[];
  totalUnits: number;
  questionCount: number;
  mediaAssets: RetainedAssetStatus[];
  exportWarnings?: ExportLimitationWarning[];
  latestVersionId: ExamStudioId | null;
  latestVersionNumber: number;
  alreadyPublishedCurrentRevision: boolean;
  diffFromLatest: ExamVersionDiff;
  versions: PublishedExamVersionSummary[];
};

export type PublishExamRequest = {
  expectedRevision: number;
  idempotencyKey: string;
  approved: true;
  releaseNotes?: string;
};

export type ExamExportMode = "student" | "answer_key";
export type ExamExportFormat = "pdf" | "html" | "json";
