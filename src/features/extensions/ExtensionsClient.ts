import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type {
  ExtensionAuditEntryView,
  ExtensionExecutionResult,
  ExtensionsDashboard,
  InstalledExtensionView,
  ManifestIssue,
} from "./contracts";

export class ExtensionsApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly errors: readonly ManifestIssue[] = [],
  ) {
    super(code);
  }
}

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
    const data = (await response.json().catch(() => ({}))) as { error?: string; errors?: ManifestIssue[] };
    operation.assertCurrent();
    if (!response.ok) throw new ExtensionsApiError(data.error ?? "REQUEST_FAILED", response.status, data.errors ?? []);
    return data as T;
  } finally {
    operation.release();
  }
}

export const ExtensionsClient = {
  dashboard: (ownerId: string) => call<ExtensionsDashboard>(ownerId, "/api/extensions"),
  importManifest: (ownerId: string, manifest: unknown) =>
    call<{ extension: InstalledExtensionView; created: boolean }>(ownerId, "/api/extensions", { manifest }),
  get: (ownerId: string, id: string) =>
    call<{ extension: InstalledExtensionView; audit: ExtensionAuditEntryView[] }>(ownerId, `/api/extensions/${encodeURIComponent(id)}`),
  grant: (ownerId: string, id: string, scopes: readonly string[], acceptUnsignedRisk: boolean) =>
    call<{ extension: InstalledExtensionView }>(ownerId, `/api/extensions/${encodeURIComponent(id)}/permissions`, {
      action: "grant",
      scopes,
      acceptUnsignedRisk,
    }),
  revokeAll: (ownerId: string, id: string) =>
    call<{ extension: InstalledExtensionView }>(ownerId, `/api/extensions/${encodeURIComponent(id)}/permissions`, { action: "revoke" }),
  toggle: (ownerId: string, id: string, enabled: boolean) =>
    call<{ extension: InstalledExtensionView }>(ownerId, `/api/extensions/${encodeURIComponent(id)}/toggle`, { enabled }),
  execute: (ownerId: string, id: string, toolId: string, input: string, contextSource?: string) =>
    call<{ result: ExtensionExecutionResult }>(ownerId, `/api/extensions/${encodeURIComponent(id)}/execute`, {
      toolId,
      input,
      ...(contextSource ? { contextSource } : {}),
    }),
};
