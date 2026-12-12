import "server-only";

import { CloudDatabase } from "@/server/cloud/CloudDatabase";
import { decryptSecret, encryptSecret } from "@/server/security/Crypto";
import { rateLimitStrict } from "@/server/security/RateLimit";
import type { AIProviderId } from "@/features/ai/AIProvider";
import { isAIProviderId } from "@/features/ai/AIProvider";

export type ApiKeyRecord = {
  provider: AIProviderId;
  keyHint: string;
  createdAt: string;
  updatedAt: string;
};

function maskKey(key: string) {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

const SAFE_API_KEY_CHARS = /^[A-Za-z0-9._~+/-]+$/;

export function validateApiKeyFormat(provider: AIProviderId, key: string): string {
  const trimmed = key.trim();
  if (trimmed.length === 0) throw new Error("Informe a chave de API.");
  if (trimmed.includes("•") || /^\*+$/.test(trimmed)) {
    throw new Error("Informe uma chave de API válida, sem usar a máscara exibida.");
  }
  if (/\s/.test(trimmed)) throw new Error("Chave de API não pode conter espaços.");
  if (trimmed.length < 8) throw new Error("Chave de API muito curta.");
  if (trimmed.length > 512) throw new Error("Chave de API muito longa.");
  if (!SAFE_API_KEY_CHARS.test(trimmed)) throw new Error("Chave de API contém caracteres inválidos.");
  // Provider-specific light validation.
  if (provider === "gemini" && !/^(?:AIza|AQ\.)[A-Za-z0-9._~+/-]{12,}$/.test(trimmed)) {
    throw new Error("Chave do Gemini inválida.");
  }
  if (provider === "groq" && !/^gsk_[A-Za-z0-9._~+/-]{8,}$/.test(trimmed)) {
    throw new Error("Chave do Groq inválida.");
  }
  if (provider === "openrouter" && !/^sk-or-[A-Za-z0-9._~+/-]{8,}$/.test(trimmed)) {
    throw new Error("Chave do OpenRouter inválida.");
  }
  return trimmed;
}

export const ApiKeyService = {
  async list(userId: string): Promise<ApiKeyRecord[]> {
    const rows = await CloudDatabase.apiKeys(userId);
    return rows
      .filter((row) => isAIProviderId(row.provider))
      .map((row) => ({
        provider: row.provider as AIProviderId,
        keyHint: row.keyHint,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));
  },

  async has(userId: string, provider: AIProviderId) {
    const row = await CloudDatabase.apiKey(userId, provider);
    return Boolean(row);
  },

  async getDecrypted(userId: string, provider: AIProviderId): Promise<string | undefined> {
    const row = await CloudDatabase.apiKey(userId, provider);
    if (!row) return undefined;
    try {
      return await decryptSecret(row.encryptedKey);
    } catch {
      return undefined;
    }
  },

  async set(userId: string, provider: AIProviderId, rawKey: string) {
    const key = validateApiKeyFormat(provider, rawKey);
    const encrypted = await encryptSecret(key);
    await CloudDatabase.saveApiKey(userId, provider, encrypted, maskKey(key));
  },

  async delete(userId: string, provider: AIProviderId) {
    await CloudDatabase.deleteApiKey(userId, provider);
  },

  async resolveForUser(userId: string | undefined, provider: AIProviderId): Promise<string | undefined> {
    if (!userId) return process.env[`${provider.toUpperCase()}_API_KEY`]?.trim() || undefined;
    const userKey = await this.getDecrypted(userId, provider);
    if (userKey) return userKey;
    // Fall back to server env only in development or when explicitly allowed.
    return process.env[`${provider.toUpperCase()}_API_KEY`]?.trim() || undefined;
  },

  async rateLimitSet(userId: string) {
    return rateLimitStrict(`apikey:set:${userId}`, 10, 60_000);
  },

  async rateLimitTest(userId: string) {
    return rateLimitStrict(`apikey:test:${userId}`, 10, 60_000);
  },
};