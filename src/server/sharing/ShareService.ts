import "server-only";
import { randomBytes } from "node:crypto";
import { hasPostgres, query } from "@/server/database/Postgres";
import { parseSharePayload, type SharedContent } from "@/features/sharing/share-content";

type StoredShare = SharedContent & { code: string; ownerId: string; expiresAt: string };

const TTL_MS = 30 * 86_400_000;
const MAX_ACTIVE_PER_USER = 50;
const globalState = globalThis as typeof globalThis & { __studyAiShares?: Map<string, StoredShare> };
const memory = (globalState.__studyAiShares ??= new Map());

export const ShareService = {
  /** O código é a credencial de leitura: 72 bits aleatórios, expira em 30 dias. */
  async create(ownerId: string, input: unknown) {
    const content = parseSharePayload(input);
    if (!content) throw new Error("Conteúdo para compartilhar inválido.");
    const code = randomBytes(9).toString("base64url");
    const expiresAt = new Date(Date.now() + TTL_MS).toISOString();
    const limit = "Limite de links ativos atingido. Aguarde os mais antigos expirarem.";
    if (!hasPostgres()) {
      if ([...memory.values()].filter((item) => item.ownerId === ownerId).length >= MAX_ACTIVE_PER_USER) throw new Error(limit);
      memory.set(code, { ...content, code, ownerId, expiresAt });
      return { code, expiresAt };
    }
    await query("DELETE FROM share_links WHERE expires_at < NOW()");
    const count = await query<{ total: string }>("SELECT COUNT(*)::text AS total FROM share_links WHERE owner_id=$1", [ownerId]);
    if (Number(count.rows[0]?.total ?? 0) >= MAX_ACTIVE_PER_USER) throw new Error(limit);
    await query("INSERT INTO share_links (code,owner_id,kind,title,items,expires_at) VALUES ($1,$2,$3,$4,$5,$6)", [code, ownerId, content.kind, content.title, JSON.stringify(content.items), expiresAt]);
    return { code, expiresAt };
  },

  async read(code: string): Promise<SharedContent | undefined> {
    if (!/^[A-Za-z0-9_-]{12}$/.test(code)) return undefined;
    if (!hasPostgres()) {
      const found = memory.get(code);
      return found && Date.parse(found.expiresAt) > Date.now() ? parseSharePayload(found) : undefined;
    }
    const result = await query<Record<string, unknown>>("SELECT kind,title,items FROM share_links WHERE code=$1 AND expires_at > NOW()", [code]);
    return result.rows[0] ? parseSharePayload(result.rows[0]) : undefined;
  },
};
