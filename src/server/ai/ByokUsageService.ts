import "server-only";
import type { AIUsageSettlement } from "@/features/ai/AIProvider";
import { hasPostgres, query } from "@/server/database/Postgres";

export type ByokMonthlyUsage = { provider: string; requests: number; tokens: number };

const globalState = globalThis as typeof globalThis & { __studyAiByokUsage?: Map<string, ByokMonthlyUsage> };
const memory = (globalState.__studyAiByokUsage ??= new Map());
const currentMonth = () => new Date().toISOString().slice(0, 7);

/**
 * Contagem informativa do uso com chave própria. Fica fora da cota compartilhada
 * e nunca pode interromper uma resposta: falhas de gravação são ignoradas.
 */
export const ByokUsageService = {
  async record(userId: string, settlement: AIUsageSettlement) {
    if (settlement.outcome === "cached" || settlement.providerContacted === false) return;
    const usage = settlement.usage;
    const tokens = Math.max(0, Math.trunc(usage?.totalTokens ?? (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0)) || 0);
    const month = currentMonth();
    try {
      if (!hasPostgres()) {
        const key = `${userId}:${month}:${settlement.provider}`;
        const current = memory.get(key) ?? { provider: settlement.provider, requests: 0, tokens: 0 };
        memory.set(key, { ...current, requests: current.requests + 1, tokens: current.tokens + tokens });
        return;
      }
      await query(
        `INSERT INTO byok_usage (user_id,month,provider,requests,tokens) VALUES ($1,$2,$3,1,$4)
         ON CONFLICT (user_id,month,provider) DO UPDATE SET requests=byok_usage.requests+1, tokens=byok_usage.tokens+$4`,
        [userId, month, settlement.provider, tokens],
      );
    } catch {
      // Estatística opcional.
    }
  },

  async monthly(userId: string): Promise<{ month: string; providers: ByokMonthlyUsage[] }> {
    const month = currentMonth();
    if (!hasPostgres()) {
      const providers = [...memory.entries()].filter(([key]) => key.startsWith(`${userId}:${month}:`)).map(([, value]) => value);
      return { month, providers };
    }
    const result = await query<Record<string, unknown>>("SELECT provider,requests,tokens FROM byok_usage WHERE user_id=$1 AND month=$2 ORDER BY provider", [userId, month]);
    return { month, providers: result.rows.map((row) => ({ provider: String(row.provider), requests: Number(row.requests), tokens: Number(row.tokens) })) };
  },
};
