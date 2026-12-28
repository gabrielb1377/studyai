import { SessionOperationManager } from "@/features/account/SessionOperationManager";

export class FutureApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly field?: string,
    readonly detail?: string,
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

/** Chamada autenticada ao servidor, presa à sessão atual (descarta resposta se a conta mudar). */
export async function futureCall<T>(ownerId: string, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const operation = SessionOperationManager.start(ownerId);
  try {
    operation.assertCurrent();
    const write = method !== "GET";
    const response = await fetch(path, {
      method,
      cache: "no-store",
      signal: operation.signal,
      headers: {
        "x-studyai-session-user": ownerId,
        ...(write ? { "x-csrf-token": csrfToken() } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    operation.assertCurrent();
    const data = (await response.json().catch(() => ({}))) as { error?: string; field?: string; message?: string };
    operation.assertCurrent();
    if (!response.ok) throw new FutureApiError(data.error ?? "REQUEST_FAILED", response.status, data.field, data.message);
    return data as T;
  } finally {
    operation.release();
  }
}
