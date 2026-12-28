import "server-only";

import type { PoolClient } from "pg";

export class FutureError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly details?: { field?: string; message?: string; errors?: readonly string[] },
  ) {
    super(code);
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A sessão precisa continuar ativa dentro da mesma transação que grava. */
export async function assertActiveSession(client: PoolClient, sessionId: string, userId: string) {
  const res = await client.query(
    "SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE",
    [sessionId, userId],
  );
  if (!res.rowCount) throw new FutureError("AUTH_REQUIRED", 401);
}
