/**
 * StudyAI — Polimento final (POL-3)
 * Utilitários compartilhados pelas 5 skills pedagógicas da onda final.
 * Sem efeitos colaterais, sem rede e sem execução de código.
 */

import type { SkillSpec, SkillValidationResult } from "../types";

export type JsonRecord = Record<string, unknown>;

export const NO_SUPPORT_REF = "sem apoio no material";

export function parseJsonObject(outputStr: string, label: string): { parsed?: JsonRecord; error?: string } {
  const trimmed = outputStr.trim();
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch {
    try {
      const match = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (!match?.[1]) return { error: `A saída de ${label} não é um JSON válido.` };
      value = JSON.parse(match[1].trim());
    } catch {
      return { error: `A saída de ${label} não é um JSON válido.` };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: `A saída de ${label} deve ser um objeto JSON.` };
  return { parsed: value as JsonRecord };
}

export function text(value: unknown, min = 1): value is string {
  return typeof value === "string" && value.trim().length >= min;
}

export function textList(value: unknown, min: number, itemMin = 3): value is string[] {
  return Array.isArray(value) && value.length >= min && value.every((item) => text(item, itemMin));
}

export function normalizeName(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function result(errors: string[]): SkillValidationResult {
  return { valid: errors.length === 0, errors };
}

/** Garante que o fallback declarado passa no validador da própria skill. */
export function fallbackIsValid(spec: SkillSpec): boolean {
  const validator = spec.output.validator;
  return validator ? Boolean(validator(spec.fallback.content).valid) : false;
}

export const SOURCE_REFS_RULE =
  "Cada sourceRef deve citar um trecho efetivamente enviado ou o texto exato 'sem apoio no material'.";
