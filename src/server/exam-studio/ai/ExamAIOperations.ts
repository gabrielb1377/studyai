import "server-only";

import { createHash } from "node:crypto";
import { AIFallbackConsentError, AIError } from "@/features/ai/AIErrors";
import type { AIFallbackConsent } from "@/features/ai/AIProvider";
import { EX1D_LIMITS } from "@/features/exam-studio/ai/contracts";
import { hasPostgres, query, transaction } from "@/server/database/Postgres";
import { QuotaService } from "@/server/ai/QuotaService";
import type { SkillQuotaAdapter } from "@/features/ai/skills/SkillBudgetExecutor";

function digest(...fields: string[]) {
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

export function examAIRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,96}$/.test(value);
}

export async function runExamAIOperation<T>(
  owner: string, kind: "generate" | "grade", requestId: string, fallback: AIFallbackConsent | undefined, requestSignal: AbortSignal,
  execute: (signal: AbortSignal, quota: SkillQuotaAdapter) => Promise<T>,
): Promise<T> {
  if (!examAIRequestId(requestId)) throw new AIError("Identificador de requisição inválido.", "PROVIDER_ERROR", 400);
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(90_000)]);
  signal.throwIfAborted();
  if (!hasPostgres({ allowMissing: true })) {
    throw new AIError("O controle de operações de IA está indisponível.", "PROVIDER_ERROR", 503);
  }
  const key = digest(kind, requestId, fallback ? "fallback" : "primary");
  await transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('exam-studio:ai'), hashtext($1))", [owner]);
    await client.query(
      `DELETE FROM exam_studio_ai_operations WHERE ctid IN (
         SELECT ctid FROM exam_studio_ai_operations WHERE retain_until <= now() LIMIT 100 FOR UPDATE SKIP LOCKED
       )`,
    );
    const replay = await client.query(
      "SELECT 1 FROM exam_studio_ai_operations WHERE owner_id = $1 AND operation_key = $2", [owner, key],
    );
    if (replay.rowCount) throw new AIError("Esta operação já foi recebida.", "PROVIDER_ERROR", 409);
    if (fallback) {
      if (fallback.requestId !== requestId || typeof fallback.model !== "string") {
        throw new AIError("Consentimento de provedor inválido.", "PROVIDER_ERROR", 400);
      }
      const original = await client.query(
        `SELECT 1 FROM exam_studio_ai_operations
         WHERE owner_id = $1 AND operation_key = $2 AND $3 = ANY(fallback_keys) AND retain_until > now()`,
        [owner, digest(kind, requestId, "primary"), digest(fallback.originalProvider, fallback.provider, fallback.model)],
      );
      if (!original.rowCount) throw new AIError("A operação original não foi localizada.", "PROVIDER_ERROR", 409);
    }
    const active = await client.query<{ used: number }>(
      "SELECT count(*)::int AS used FROM exam_studio_ai_operations WHERE owner_id = $1 AND active_until > now()", [owner],
    );
    if (active.rows[0].used >= EX1D_LIMITS.maxConcurrentOpsPerUser) {
      throw new AIError("Você já possui operações de IA em andamento.", "RATE_LIMIT", 429);
    }
    signal.throwIfAborted();
    await client.query(
      `INSERT INTO exam_studio_ai_operations (owner_id, operation_key, active_until, retain_until)
       VALUES ($1, $2, now() + interval '3 minutes', now() + interval '1 day')`, [owner, key],
    );
  });
  const quota: SkillQuotaAdapter = {
    reserveSharedBudget: (userId, input) => QuotaService.reserveSharedBudget(userId, {
      ...input,
      requestId: `ex1d:${digest(key, input.requestId ?? "")}`,
    }),
    reconcileReservation: (id, settlement, input) => QuotaService.reconcileReservation(id, settlement, input),
  };
  try {
    signal.throwIfAborted();
    return await execute(signal, quota);
  } catch (error) {
    if (!fallback && error instanceof AIFallbackConsentError && error.fallback.requestId === requestId) {
      const { primaryProvider, alternatives } = error.fallback;
      await query(
        "UPDATE exam_studio_ai_operations SET fallback_keys = $3 WHERE owner_id = $1 AND operation_key = $2",
        [owner, key, alternatives.map(({ provider, model }) => digest(primaryProvider, provider, model))],
      );
    }
    throw error;
  } finally {
    // If the database disconnects, the bounded lease expires without erasing the retry marker.
    await query(
      "UPDATE exam_studio_ai_operations SET active_until = LEAST(now(), retain_until) WHERE owner_id = $1 AND operation_key = $2", [owner, key],
    ).catch(() => undefined);
  }
}
