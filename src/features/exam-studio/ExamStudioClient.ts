import { ConnectivityService } from "@/features/platform/ConnectivityService";
import type { SessionOperation } from "@/features/account/SessionOperationManager";
import { CloudFileService } from "@/features/sync/CloudFileService";
import type {
  AssetRef, CreateRequest, DuplicateRequest, ExamDraft, ExamPreview, ExamStudioErrorBody,
  ExamStudioErrorCode, ExamSummary, ListInput, Page, QuestionApproval, RevisionInput, SaveExam,
} from "./contracts";
import type { QuestionDraft, QuestionInput, QuestionSummary, QuestionVersion, SaveQuestion } from "./authoring";
import type {
  ExamExportFormat, ExamExportMode, ExamPublicationReadiness, ExamVersionDiff,
  PublishedExamVersionDetail, PublishedExamVersionSummary, PublishExamRequest,
} from "./publish/contracts";

export class ExamStudioApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ExamStudioErrorCode | "JSON_INVALID" | "AUTH_REQUIRED" | "CSRF_INVALID" | "SESSION_CHANGED" | "PAYLOAD_TOO_LARGE" | "RATE_LIMITED" | "UNKNOWN",
    readonly field?: string,
    readonly currentRevision?: number,
  ) {
    super(code);
  }
}

function csrfToken() {
  return document.cookie
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("studyai_csrf="))
    ?.split("=")
    .slice(1)
    .join("=") ?? "";
}

async function apiRequest<T>(url: string, init: RequestInit & { operation?: SessionOperation } = {}): Promise<T> {
  const { operation, ...rest } = init;
  operation?.assertCurrent();
  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      cache: "no-store",
      signal: operation?.signal ?? rest.signal,
      headers: {
        ...(rest.body ? { "content-type": "application/json" } : {}),
        ...(rest.headers ?? {}),
        ...(operation ? { "x-studyai-session-user": operation.userId } : {}),
        ...(rest.method && rest.method !== "GET" ? { "x-csrf-token": csrfToken() } : {}),
      },
    });
  } catch (error) {
    if (!operation?.signal.aborted) ConnectivityService.reportNetworkFailure(error);
    throw error;
  }
  operation?.assertCurrent();
  ConnectivityService.reportNetworkSuccess();
  const data = (await response.json().catch(() => ({}))) as Partial<ExamStudioErrorBody> & { error?: string };
  operation?.assertCurrent();
  if (!response.ok) {
    const code = (response.status === 429 ? "RATE_LIMITED" : data.error ?? "UNKNOWN") as ExamStudioApiError["code"];
    throw new ExamStudioApiError(response.status, code, data.field, data.currentRevision);
  }
  return data as T;
}

/** Keep the same key until the server response confirms the intent. */
export async function runIdempotentIntent<T>(
  pending: Map<string, string>, intent: string, request: (key: string) => Promise<T>,
): Promise<T> {
  const key = pending.get(intent) ?? crypto.randomUUID();
  pending.set(intent, key);
  const result = await request(key);
  if (pending.get(intent) === key) pending.delete(intent);
  return result;
}

function listQuery(input: ListInput = {}) {
  const params = new URLSearchParams();
  if (input.page) params.set("page", String(input.page));
  if (input.limit) params.set("limit", String(input.limit));
  if (input.archived !== undefined) params.set("archived", String(input.archived));
  if (input.search?.trim()) params.set("search", input.search.trim());
  if (input.discipline?.trim()) params.set("discipline", input.discipline.trim());
  if (input.topic?.trim()) params.set("topic", input.topic.trim());
  if (input.tag?.trim()) params.set("tag", input.tag.trim());
  if (input.kind) params.set("kind", input.kind);
  if (input.difficulty) params.set("difficulty", input.difficulty);
  if (input.style) params.set("style", input.style);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const ExamStudioClient = {
  listExams: (input: ListInput, operation: SessionOperation) =>
    apiRequest<Page<ExamSummary>>(`/api/exam-studio/exams${listQuery(input)}`, { operation }),

  createExam: (payload: CreateRequest<{ title: string; instructions: string; items: [] }>, operation: SessionOperation) =>
    apiRequest<ExamDraft>("/api/exam-studio/exams", {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    }),

  getExam: (id: string, operation: SessionOperation) =>
    apiRequest<ExamDraft>(`/api/exam-studio/exams/${encodeURIComponent(id)}`, { operation }),

  saveExam: (id: string, payload: SaveExam, operation: SessionOperation) =>
    apiRequest<ExamDraft>(`/api/exam-studio/exams/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
      operation,
    }),

  duplicateExam: (id: string, payload: DuplicateRequest, operation: SessionOperation) =>
    apiRequest<ExamDraft>(`/api/exam-studio/exams/${encodeURIComponent(id)}/duplicate`, {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    }),

  archiveExam: (id: string, payload: RevisionInput, operation: SessionOperation) =>
    apiRequest<ExamDraft>(`/api/exam-studio/exams/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify(payload),
      operation,
    }),

  getExamPreview: (id: string, operation: SessionOperation) =>
    apiRequest<ExamPreview>(`/api/exam-studio/exams/${encodeURIComponent(id)}/preview`, { operation }),

  getPublishReadiness: (id: string, operation: SessionOperation) =>
    apiRequest<ExamPublicationReadiness>(`/api/exam-studio/exams/${encodeURIComponent(id)}/publish`, { operation }),

  publishExam: (id: string, payload: PublishExamRequest, operation: SessionOperation) =>
    apiRequest<PublishedExamVersionDetail>(`/api/exam-studio/exams/${encodeURIComponent(id)}/publish`, {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    }),

  listExamVersions: (id: string, operation: SessionOperation) =>
    apiRequest<{ items: PublishedExamVersionSummary[] }>(`/api/exam-studio/exams/${encodeURIComponent(id)}/versions`, { operation }),

  getExamVersion: (id: string, versionId: string, operation: SessionOperation, compareTo?: string) => {
    const qs = compareTo ? `?compareTo=${encodeURIComponent(compareTo)}` : "";
    return apiRequest<{ version: PublishedExamVersionDetail; diff?: ExamVersionDiff }>(
      `/api/exam-studio/exams/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}${qs}`,
      { operation },
    );
  },

  async downloadExamVersionExport(
    id: string,
    versionId: string,
    format: ExamExportFormat,
    mode: ExamExportMode,
    operation: SessionOperation,
  ): Promise<{ blob: Blob; fileName: string; contentType: string }> {
    operation.assertCurrent();
    const response = await fetch(
      `/api/exam-studio/exams/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/export?format=${encodeURIComponent(format)}&mode=${encodeURIComponent(mode)}`,
      {
        cache: "no-store",
        signal: operation.signal,
        headers: { "x-studyai-session-user": operation.userId },
      },
    );
    operation.assertCurrent();
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as Partial<ExamStudioErrorBody> & { error?: string };
      const code = (response.status === 429 ? "RATE_LIMITED" : data.error ?? "UNKNOWN") as ExamStudioApiError["code"];
      throw new ExamStudioApiError(response.status, code, data.field, data.currentRevision);
    }
    const blob = await response.blob();
    operation.assertCurrent();
    const disposition = response.headers.get("content-disposition") ?? "";
    const match = /filename="([^"]+)"/.exec(disposition);
    const fileName = match?.[1] ?? `prova-v${versionId.slice(0, 8)}.${format}`;
    return {
      blob,
      fileName,
      contentType: response.headers.get("content-type") ?? "application/octet-stream",
    };
  },

  listQuestions: (input: ListInput, operation: SessionOperation) =>
    apiRequest<Page<QuestionSummary>>(`/api/exam-studio/questions${listQuery(input)}`, { operation }),

  createQuestion: (payload: CreateRequest<QuestionInput>, operation: SessionOperation) =>
    apiRequest<QuestionDraft>("/api/exam-studio/questions", {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    }),

  getQuestion: (id: string, operation: SessionOperation) =>
    apiRequest<QuestionDraft>(`/api/exam-studio/questions/${encodeURIComponent(id)}`, { operation }),

  saveQuestion: (id: string, payload: SaveQuestion, operation: SessionOperation) =>
    apiRequest<QuestionDraft>(`/api/exam-studio/questions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
      operation,
    }),

  duplicateQuestion: (id: string, payload: DuplicateRequest, operation: SessionOperation) =>
    apiRequest<QuestionDraft>(`/api/exam-studio/questions/${encodeURIComponent(id)}/duplicate`, {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    }),

  archiveQuestion: (id: string, payload: RevisionInput, operation: SessionOperation) =>
    apiRequest<QuestionDraft>(`/api/exam-studio/questions/${encodeURIComponent(id)}`, {
      method: "DELETE",
      body: JSON.stringify(payload),
      operation,
    }),

  approveQuestionVersion: (id: string, payload: QuestionApproval, operation: SessionOperation) =>
    apiRequest<QuestionVersion>(`/api/exam-studio/questions/${encodeURIComponent(id)}/versions`, {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    }),

  getQuestionVersion: (id: string, versionId: string, operation: SessionOperation) =>
    apiRequest<QuestionVersion>(
      `/api/exam-studio/questions/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,
      { operation },
    ),

  async uploadAsset(file: File, kind: AssetRef["kind"], alternative: string, operation: SessionOperation): Promise<AssetRef> {
    operation.assertCurrent();
    const id = crypto.randomUUID();
    const response = await fetch(`/api/files/${encodeURIComponent(id)}`, {
      method: "PUT",
      signal: operation.signal,
      headers: {
        "content-type": file.type || "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name),
        "x-studyai-session-user": operation.userId,
        "x-csrf-token": csrfToken(),
      },
      body: file,
    });
    operation.assertCurrent();
    const data = (await response.json().catch(() => ({}))) as { id?: string; hash?: string; error?: string };
    operation.assertCurrent();
    if (!response.ok || !data.id || !data.hash) {
      throw new Error(data.error || "Não foi possível enviar o anexo.");
    }
    return { fileId: data.id, hash: data.hash, kind, alternative: alternative.trim() };
  },

  async fetchVerifiedAssetUrl(asset: AssetRef, operation: SessionOperation): Promise<{ url: string } | { unavailable: string }> {
    operation.assertCurrent();
    const response = await fetch(`/api/files/${encodeURIComponent(asset.fileId)}`, {
      cache: "no-store",
      signal: operation.signal,
      headers: { "x-studyai-session-user": operation.userId },
    });
    operation.assertCurrent();
    if (!response.ok) return { unavailable: "Anexo indisponível ou removido da conta." };
    if (response.headers.get("etag") !== `"${asset.hash}"`) {
      return { unavailable: "Versão do anexo alterada (hash divergente)." };
    }
    const blob = await response.blob();
    operation.assertCurrent();
    const digest = await CloudFileService.hash(blob);
    operation.assertCurrent();
    if (digest !== asset.hash || !blob.type.startsWith(`${asset.kind}/`)) {
      return { unavailable: "Conteúdo do anexo não corresponde à versão autorizada." };
    }
    return { url: URL.createObjectURL(blob) };
  },
};
