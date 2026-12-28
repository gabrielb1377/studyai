/**
 * Resultado de um modo de IA salvo na conta (módulo `ai_mode`, tipo `result`).
 * A saída salva é revalidada no servidor contra a forma do modo: o cliente não grava JSON arbitrário.
 * Importa o catálogo (usa node:crypto): carregado apenas no servidor via `moduleSchemas`.
 */

import type { ValidatedDocument } from "@/features/future-modules/moduleSchemas";
import { bool, exactKeys, fail, integer, isRecord, text } from "@/features/future-modules/validation";
import { AI_MODE_LIMITS, aiModeById, validateModeOutput } from "./AIModeCatalog";

export function validateModeResult(kind: string, title: unknown, content: unknown): ValidatedDocument {
  if (kind !== "result") return fail("kind", "Tipo não permitido.");
  if (!isRecord(content)) return fail("content", "Conteúdo inválido.");
  exactKeys(content, ["modeId", "input", "sourceCount", "output", "fallbackUsed"], "content");
  const modeId = text(content.modeId, "content.modeId", 5, 60);
  const definition = aiModeById(modeId);
  if (!definition) return fail("content.modeId", "Modo desconhecido.");
  const input = text(content.input, "content.input", 10, AI_MODE_LIMITS.input, { multiline: true });
  const sourceCount = integer(content.sourceCount ?? 0, "content.sourceCount", 0, AI_MODE_LIMITS.sources);
  const fallbackUsed = bool(content.fallbackUsed, "content.fallbackUsed");
  const validation = validateModeOutput(definition, JSON.stringify(content.output ?? null), sourceCount);
  if (!validation.valid) return fail("content.output", validation.errors[0] ?? "Saída fora do formato do modo.");
  const cleanTitle = text(title, "title", 3, 120);
  return {
    title: cleanTitle,
    content: { modeId, input, sourceCount, fallbackUsed, output: validation.parsed as Record<string, unknown> },
    promptText: input,
  };
}
