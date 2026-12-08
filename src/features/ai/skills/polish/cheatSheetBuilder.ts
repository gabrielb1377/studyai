/**
 * StudyAI — Polimento final (POL-3)
 * Skill pedagógica: cheat-sheet.builder (v0.1.0) — orçamento 2.500 entrada / 800 saída.
 *
 * Folha de revisão pré-prova de até 10 minutos de leitura: conceitos-chave, fórmulas/regras, armadilhas e checklist final.
 */

import type { RetrievedChunk } from "@/features/retrieval/RetrievalTypes";
import { validateParsedSourceRefs } from "../pilot/grounding";
import type { SkillSpec, SkillValidationResult } from "../types";
import { parseJsonObject, result, text, textList } from "./common";

/** ~200 palavras por minuto de leitura de revisão. */
export const CHEAT_SHEET_MAX_MINUTES = 10;
export const CHEAT_SHEET_WORDS_PER_MINUTE = 200;

export interface CheatSheetOutput {
  readonly status: "built" | "insufficient_material";
  readonly estimatedReadingMinutes: number;
  readonly keyConcepts: readonly { readonly term: string; readonly summary: string }[];
  readonly formulasOrRules: readonly string[];
  readonly commonPitfalls: readonly string[];
  readonly finalChecklist: readonly string[];
  readonly sourceRefs: readonly string[];
}

export const CHEAT_SHEET_BUILDER_FALLBACK_JSON = JSON.stringify({
  status: "insufficient_material",
  estimatedReadingMinutes: 1,
  keyConcepts: [],
  formulasOrRules: [],
  commonPitfalls: [],
  finalChecklist: ["Selecione um material da disciplina para montar a folha de revisão."],
  sourceRefs: ["sem apoio no material"],
} satisfies CheatSheetOutput);

export function cheatSheetWordCount(sheet: Pick<CheatSheetOutput, "keyConcepts" | "formulasOrRules" | "commonPitfalls" | "finalChecklist">): number {
  const parts = [
    ...sheet.keyConcepts.flatMap((c) => [c.term, c.summary]),
    ...sheet.formulasOrRules,
    ...sheet.commonPitfalls,
    ...sheet.finalChecklist,
  ];
  return parts.join(" ").split(/\s+/).filter(Boolean).length;
}

export function validateCheatSheetOutput(outputStr: string): SkillValidationResult {
  const { parsed, error } = parseJsonObject(outputStr, "cheat-sheet.builder");
  if (!parsed) return { valid: false, errors: [error ?? "JSON inválido."] };
  const errors: string[] = [];
  const built = parsed.status === "built";
  if (!built && parsed.status !== "insufficient_material") errors.push("Campo 'status' deve ser 'built' ou 'insufficient_material'.");
  const minutes = parsed.estimatedReadingMinutes;
  if (typeof minutes !== "number" || !(minutes > 0) || minutes > CHEAT_SHEET_MAX_MINUTES) errors.push(`'estimatedReadingMinutes' deve estar entre 0 e ${CHEAT_SHEET_MAX_MINUTES}.`);
  if (!Array.isArray(parsed.keyConcepts)) errors.push("Campo 'keyConcepts' deve ser um array.");
  else {
    if (built && parsed.keyConcepts.length === 0) errors.push("Folha 'built' exige ao menos um conceito-chave.");
    parsed.keyConcepts.forEach((c, idx) => {
      const k = c as { term?: unknown; summary?: unknown } | null;
      if (!k || !text(k.term) || !text(k.summary, 5)) errors.push(`keyConcepts[${idx}] exige 'term' e 'summary'.`);
    });
  }
  for (const key of ["formulasOrRules", "commonPitfalls"] as const) {
    const list = parsed[key];
    if (!Array.isArray(list) || (list.length > 0 && !textList(list, 0))) errors.push(`Campo '${key}' deve ser lista de textos.`);
  }
  if (!textList(parsed.finalChecklist, built ? 3 : 1)) errors.push(`Campo 'finalChecklist' exige ao menos ${built ? 3 : 1} item(ns).`);
  if (!textList(parsed.sourceRefs, 1, 2)) errors.push("Campo 'sourceRefs' deve informar referências ou 'sem apoio no material'.");
  if (errors.length === 0) {
    const words = cheatSheetWordCount(parsed as unknown as CheatSheetOutput);
    if (words > CHEAT_SHEET_MAX_MINUTES * CHEAT_SHEET_WORDS_PER_MINUTE) errors.push("A folha excede 10 minutos de leitura.");
  }
  return result(errors);
}

export function validateCheatSheetAgainstContext(
  parsed: CheatSheetOutput,
  request: { readonly chunks?: readonly RetrievedChunk[] },
): SkillValidationResult {
  const errors: string[] = [];
  if (parsed.status === "built" && !(request.chunks && request.chunks.length > 0)) errors.push("Folha 'built' exige trechos autorizados.");
  const grounding = validateParsedSourceRefs("cheat-sheet.builder", parsed, request.chunks);
  if (!grounding.valid) errors.push(...grounding.errors);
  return result(errors);
}

export const cheatSheetBuilderSkillSpec: SkillSpec = {
  id: "cheat-sheet.builder",
  version: "0.1.0",
  objective:
    "Montar uma folha de revisão pré-prova de até 10 minutos com conceitos-chave, fórmulas e regras, armadilhas comuns e checklist final, usando só o material autorizado.",
  triggers: [
    { type: "action", value: "build_cheat_sheet", description: "Folha de revisão da disciplina (Modo Véspera)." },
    { type: "intent", value: "last_minute_review", description: "Estudante pede revisão rápida antes da prova." },
  ],
  inputs: {
    schema: { type: "object", properties: { discipline: { type: "string" }, topics: { type: "string" } }, required: ["discipline"] },
    required: ["discipline"],
  },
  output: {
    type: "json",
    requiredKeys: ["status", "estimatedReadingMinutes", "keyConcepts", "formulasOrRules", "commonPitfalls", "finalChecklist", "sourceRefs"],
    formatDescription:
      'JSON estrito: { status: "built"|"insufficient_material", estimatedReadingMinutes: number (<=10), keyConcepts: [{term, summary}], formulasOrRules: string[], commonPitfalls: string[], finalChecklist: string[], sourceRefs: string[] }.',
    validator: validateCheatSheetOutput,
  },
  allowedContext: ["study", "chunks", "errors", "profile"],
  allowedTools: ["library", "performance"],
  tokenBudget: { input: 2500, output: 800 },
  safety: {
    doNotLeakInstructions: true,
    untrustedInputDelimited: true,
    requireSourceGrounding: true,
    requiresContextualValidation: true,
    forbiddenOutputs: ["fórmulas ou regras sem apoio no material", "folha acima de 10 minutos de leitura"],
  },
  qualityCriteria: {
    criteria: ["Leitura de no máximo 10 minutos.", "Checklist final com ao menos 3 itens.", "sourceRefs presentes nos trechos enviados."],
    maxOutputWords: 600,
    schemaValidation: true,
  },
  fallback: { type: "json", content: CHEAT_SHEET_BUILDER_FALLBACK_JSON, description: "Material insuficiente para a folha." },
};
