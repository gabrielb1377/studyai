import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { AttemptItemGrade, OrganizerGradingOverview, ParticipantAttemptResult } from "./contracts";

const root = (applicationId: string) => `/api/exam-studio/applications/${encodeURIComponent(applicationId)}`;

function csrfToken() {
  return (
    document.cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("studyai_csrf="))
      ?.slice("studyai_csrf=".length) ?? ""
  );
}

async function call<T>(ownerId: string, path: string, body?: unknown): Promise<T> {
  const operation = SessionOperationManager.start(ownerId);
  try {
    operation.assertCurrent();
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      cache: "no-store",
      signal: operation.signal,
      headers: {
        "x-studyai-session-user": ownerId,
        ...(body === undefined ? {} : { "content-type": "application/json", "x-csrf-token": csrfToken() }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    operation.assertCurrent();
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    operation.assertCurrent();
    if (!response.ok) {
      throw new Error(data.error ?? `grading request ${response.status}`);
    }
    return data as T;
  } finally {
    operation.release();
  }
}

export const GradingClient = {
  overview: (ownerId: string, applicationId: string) =>
    call<OrganizerGradingOverview>(ownerId, `${root(applicationId)}/grading`),

  saveManualGrade: (
    ownerId: string,
    applicationId: string,
    attemptId: string,
    input: { itemId: string; finalScore: number; feedback: string },
  ) =>
    call<AttemptItemGrade>(
      ownerId,
      `${root(applicationId)}/attempts/${encodeURIComponent(attemptId)}/grade`,
      input,
    ),

  aiAssistItem: (
    ownerId: string,
    applicationId: string,
    attemptId: string,
    input: { itemId: string; requestId: string },
  ) =>
    call<{ grade: AttemptItemGrade }>(
      ownerId,
      `${root(applicationId)}/attempts/${encodeURIComponent(attemptId)}/grade-assist`,
      input,
    ),

  releaseResults: (ownerId: string, applicationId: string, attemptIds?: string[]) =>
    call<{ releasedCount: number }>(
      ownerId,
      `${root(applicationId)}/grading/release`,
      attemptIds ? { attemptIds } : {},
    ),

  participantResult: (ownerId: string, applicationId: string, attemptId: string) =>
    call<ParticipantAttemptResult>(
      ownerId,
      `${root(applicationId)}/attempts/${encodeURIComponent(attemptId)}/result`,
    ),
};
