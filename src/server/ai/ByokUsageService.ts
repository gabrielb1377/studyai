import "server-only";
import { rateLimitStrict } from "@/server/security/RateLimit";
import { rateLimitRejection } from "@/server/security/RateLimitHttp";
import { isAIProviderId, type AIUsageSettlement } from "@/features/ai/AIProvider";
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
  async guard(userId: string, action: "read" | "request") {
    const limit = await rateLimitStrict(`byok:${action}:${userId}`, action === "read" ? 60 : 30, 60_000);
    if (!limit.allowed) throw rateLimitRejection(limit, "Muitas solicitações com chave própria. Aguarde um minuto.");
  },

  async record(userId: string, settlement: AIUsageSettlement) {
    if (!userId || !isAIProviderId(settlement.provider) || settlement.provider === "ollama") return;
    if (settlement.outcome === "cached" || settlement.providerContacted === false) return;
    const usage = settlement.usage;
    const validCount = (n?: number) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000;
    const tokens = validCount(usage?.totalTokens) ? usage!.totalTokens! :
      (validCount(usage?.inputTokens) ? usage!.inputTokens! : 0) + (validCount(usage?.outputTokens) ? usage!.outputTokens! : 0);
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
