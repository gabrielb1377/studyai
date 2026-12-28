import type { SessionOperation } from "@/features/account/SessionOperationManager";
import type { AttemptSnapshot, SaveAttemptAnswers, SubmitAttempt } from "./contracts";

export class AttemptApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

function csrfToken() {
  return document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("studyai_csrf="))
    ?.slice("studyai_csrf=".length) ?? "";
}

async function call<T>(url: string, operation: SessionOperation, body?: unknown): Promise<T> {
  operation.assertCurrent();
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    signal: operation.signal,
    headers: {
      "x-studyai-session-user": operation.userId,
      ...(body === undefined ? {} : { "content-type": "application/json", "x-csrf-token": csrfToken() }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  operation.assertCurrent();
  const result = await response.json();
  operation.assertCurrent();
  if (!response.ok) throw new AttemptApiError(response.status, result.error ?? "UNAVAILABLE");
  return result as T;
}

const root = (applicationId: string) => `/api/exam-studio/applications/${encodeURIComponent(applicationId)}/attempts`;
export const ExamAttemptClient = {
  latest: (applicationId: string, operation: SessionOperation) => call<AttemptSnapshot | null>(root(applicationId), operation),
  read: (applicationId: string, attemptId: string, operation: SessionOperation) =>
    call<AttemptSnapshot>(`${root(applicationId)}/${encodeURIComponent(attemptId)}`, operation),
  start: (applicationId: string, requestId: string, operation: SessionOperation) =>
    call<AttemptSnapshot>(root(applicationId), operation, { requestId }),
  save: (applicationId: string, attemptId: string, input: SaveAttemptAnswers, operation: SessionOperation) =>
    call<AttemptSnapshot>(`${root(applicationId)}/${encodeURIComponent(attemptId)}`, operation, { ...input, action: "save" }),
  submit: (applicationId: string, attemptId: string, input: SubmitAttempt, operation: SessionOperation) =>
    call<AttemptSnapshot>(`${root(applicationId)}/${encodeURIComponent(attemptId)}`, operation, { ...input, action: "submit" }),
};
