/**
 * Utilitários de validação estrita compartilhados pelos módulos futuros (cliente e servidor).
 * Texto livre passa pela fronteira canônica de dados não confiáveis (UntrustedDataBoundary).
 */

import { sanitizeUntrustedBoundaries } from "@/features/ai/UntrustedDataBoundary";

export class ModuleValidationError extends Error {
  constructor(
    readonly field: string,
    readonly detail: string,
  ) {
    super(detail);
  }
}

export function fail(field: string, detail: string): never {
  throw new ModuleValidationError(field, detail);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function exactKeys(value: Record<string, unknown>, allowed: readonly string[], field: string) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`${field}.${key}`, "Campo desconhecido.");
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function text(value: unknown, field: string, min: number, max: number, options: { multiline?: boolean } = {}): string {
  if (typeof value !== "string") return fail(field, "Texto obrigatório.");
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) return fail(field, `Use de ${min} a ${max} caracteres.`);
  if (CONTROL.test(trimmed) || (!options.multiline && /[\r\n]/.test(trimmed))) return fail(field, "Caracteres não permitidos.");
  return sanitizeUntrustedBoundaries(trimmed);
}

export function optionalText(value: unknown, field: string, max: number, options: { multiline?: boolean } = {}): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return text(value, field, 1, max, options);
}

export function array(value: unknown, field: string, min: number, max: number): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) return fail(field, `Use de ${min} a ${max} itens.`);
  return value;
}

export function integer(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return fail(field, `Inteiro entre ${min} e ${max}.`);
  return value;
}

export function oneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) return fail(field, "Valor não permitido.");
  return value as T;
}

export function bool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") return fail(field, "Valor booleano obrigatório.");
  return value;
}

export function slugId(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[a-z][a-z0-9-]{1,39}$/.test(value)) return fail(field, "Identificador inválido.");
  return value;
}
