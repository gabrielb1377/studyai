import type { SessionOperation } from "@/features/account/SessionOperationManager";
import type {
  ExamGenerationRequest,
  ExamGenerationResponse,
  GradeAssistRequest,
  GradeAssistResult,
} from "./contracts";

export class ExamAIApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly suggestion?: string,
  ) {
    super(message);
    this.name = "ExamAIApiError";
  }
}

function csrfToken() {
  if (typeof document === "undefined") return "";
  return (
    document.cookie
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith("studyai_csrf="))
      ?.split("=")
      .slice(1)
      .join("=") ?? ""
  );
}

async function postJson<T>(
  url: string,
  body: unknown,
  operation: SessionOperation,
  cancelSignal?: AbortSignal,
): Promise<T> {
  operation.assertCurrent();
  const linked = new AbortController();
  const abort = () => linked.abort(new DOMException("Operação cancelada.", "AbortError"));
  operation.signal.addEventListener("abort", abort, { once: true });
  cancelSignal?.addEventListener("abort", abort, { once: true });
  if (cancelSignal?.aborted || operation.signal.aborted) abort();

  try {
    const res = await fetch(url, {
      method: "POST",
      cache: "no-store",
      signal: linked.signal,
      headers: {
        "content-type": "application/json",
        "x-studyai-session-user": operation.userId,
        "x-csrf-token": csrfToken(),
      },
      body: JSON.stringify(body),
    });
    operation.assertCurrent();
    const data = (await res.json().catch(() => ({}))) as {
      code?: string;
      error?: string;
      suggestion?: string;
    };
    operation.assertCurrent();
    if (!res.ok) {
      throw new ExamAIApiError(
        res.status,
        data.code ?? data.error ?? "AI_REQUEST_FAILED",
        data.error ?? "Não foi possível concluir a operação de IA.",
        data.suggestion,
      );
    }
    return data as T;
  } finally {
    operation.signal.removeEventListener("abort", abort);
    cancelSignal?.removeEventListener("abort", abort);
  }
}

export const ExamAIClient = {
  generate: (payload: ExamGenerationRequest, operation: SessionOperation, cancelSignal?: AbortSignal) =>
    postJson<ExamGenerationResponse>("/api/exam-studio/ai/generate", payload, operation, cancelSignal),

  gradeAssist: (payload: GradeAssistRequest, operation: SessionOperation, cancelSignal?: AbortSignal) =>
    postJson<GradeAssistResult>("/api/exam-studio/ai/grade-assist", payload, operation, cancelSignal),
};
