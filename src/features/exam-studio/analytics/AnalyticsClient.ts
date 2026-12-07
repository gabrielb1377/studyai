import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { ExamApplicationAnalytics } from "./contracts";

export const AnalyticsClient = {
  async load(ownerId: string, applicationId: string): Promise<ExamApplicationAnalytics> {
    const operation = SessionOperationManager.start(ownerId);
    try {
      operation.assertCurrent();
      const response = await fetch(`/api/exam-studio/applications/${encodeURIComponent(applicationId)}/analytics`, {
        method: "GET",
        cache: "no-store",
        signal: operation.signal,
        headers: {
          "x-studyai-session-user": ownerId,
        },
      });
      operation.assertCurrent();
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      operation.assertCurrent();
      if (!response.ok) {
        throw new Error(data.error ?? `analytics request ${response.status}`);
      }
      return data as ExamApplicationAnalytics;
    } finally {
      operation.release();
    }
  },
};
