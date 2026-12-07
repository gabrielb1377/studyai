/** Sinais do navegador são indícios, não provas de irregularidade. */
export const integrityEventTypes = ["fullscreen_enter", "fullscreen_exit", "focus_lost", "visibility_hidden"] as const;
export type IntegrityEventType = (typeof integrityEventTypes)[number];
export const integrityReviewStatuses = ["cleared", "flagged", "invalidated"] as const;
export type IntegrityReviewStatus = (typeof integrityReviewStatuses)[number];

export function isIntegrityEventType(value: unknown): value is IntegrityEventType {
  return typeof value === "string" && (integrityEventTypes as readonly string[]).includes(value);
}

export function isIntegrityReviewStatus(value: unknown): value is IntegrityReviewStatus {
  return typeof value === "string" && (integrityReviewStatuses as readonly string[]).includes(value);
}

/** Não aceita metadados arbitrários, texto privado nem timestamps inválidos. */
export function validateIntegrityEvent(value: unknown): value is { eventType: IntegrityEventType; clientTimestamp: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => key !== "eventType" && key !== "clientTimestamp")) return false;
  return isIntegrityEventType(input.eventType) && typeof input.clientTimestamp === "string" &&
    input.clientTimestamp.length <= 32 && Number.isFinite(Date.parse(input.clientTimestamp));
}

export function validateIntegrityReview(value: unknown): value is { status: IntegrityReviewStatus; rationale: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  return Object.keys(input).every(key => key === "status" || key === "rationale") &&
    isIntegrityReviewStatus(input.status) && typeof input.rationale === "string" &&
    input.rationale.trim().length > 0 && input.rationale.length <= 2000;
}
