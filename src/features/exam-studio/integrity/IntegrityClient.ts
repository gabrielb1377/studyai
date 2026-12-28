import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { IntegrityEventType, IntegrityReviewStatus } from "./contracts";

const root = (applicationId: string) => `/api/exam-studio/applications/${encodeURIComponent(applicationId)}`;
async function call<T>(ownerId: string, path: string, body?: unknown): Promise<T> {
  const operation = SessionOperationManager.start(ownerId);
  try {
    operation.assertCurrent();
    const csrf = document.cookie.split(";").map(part => part.trim()).find(part => part.startsWith("studyai_csrf="))?.slice("studyai_csrf=".length) ?? "";
    const response = await fetch(path, {method: body === undefined ? "GET" : "POST", cache: "no-store", signal: operation.signal,
      headers: {"x-studyai-session-user": ownerId, ...(body === undefined ? {} : {"content-type": "application/json", "x-csrf-token": csrf})},
      ...(body === undefined ? {} : {body: JSON.stringify(body)})});
    operation.assertCurrent();
    if (!response.ok) throw new Error(`integrity request ${response.status}`);
    const result = await response.json() as T;
    operation.assertCurrent();
    return result;
  } finally { operation.release(); }
}
export type IntegrityTimeline = {
  attempts: Array<{id: string; user_id: string; attempt_number: number; status: string}>;
  events: Array<{id: string; attempt_id: string; event_type: IntegrityEventType; server_recorded_at: string}>;
  reviews: Array<{id: string; attempt_id: string; status: IntegrityReviewStatus; rationale: string; created_at: string}>;
};
export const IntegrityClient = {
  event: (ownerId: string, app: string, attempt: string, eventType: IntegrityEventType) =>
    call(ownerId, `${root(app)}/attempts/${encodeURIComponent(attempt)}/integrity`, {eventType, clientTimestamp: new Date().toISOString()}),
  timeline: (ownerId: string, app: string) => call<IntegrityTimeline>(ownerId, `${root(app)}/integrity`),
  review: (ownerId: string, app: string, attempt: string, status: IntegrityReviewStatus, rationale: string) =>
    call(ownerId, `${root(app)}/attempts/${encodeURIComponent(attempt)}/review`, {status, rationale}),
};
