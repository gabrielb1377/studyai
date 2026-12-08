/**
 * StudyAI — Polimento final (POL-3)
 * Skill pedagógica: concept.compare (v0.1.0) — orçamento 2.000 entrada / 600 saída.
 *
 * Compara dois conceitos: definição curta, eixos de comparação, quando usar cada um e erros comuns.
 */

import type { RetrievedChunk } from "@/features/retrieval/RetrievalTypes";
import { validateParsedSourceRefs } from "../pilot/grounding";
import type { SkillSpec, SkillValidationResult } from "../types";
import { normalizeName, parseJsonObject, result, text, textList } from "./common";

export interface ConceptCompareOutput {
  readonly status: "compared" | "insufficient_material";
  readonly conceptA: { readonly name: string; readonly definition: string };
  readonly conceptB: { readonly name: string; readonly definition: string };
  readonly axes: readonly { readonly axis: string; readonly a: string; readonly b: string }[];
  readonly whenToUseA: string;
  readonly whenToUseB: string;
  readonly commonMistakes: readonly string[];
  readonly sourceRefs: readonly string[];
}

export const CONCEPT_COMPARE_FALLBACK_JSON = JSON.stringify({
  status: "insufficient_material",
  conceptA: { name: "Conceito A", definition: "Sem apoio no material para definir." },
  conceptB: { name: "Conceito B", definition: "Sem apoio no material para definir." },
  axes: [],
  whenToUseA: "Sem apoio no material.",
  whenToUseB: "Sem apoio no material.",
  commonMistakes: ["Não há material autorizado suficiente para apontar erros comuns."],
  sourceRefs: ["sem apoio no material"],
} satisfies ConceptCompareOutput);

export function validateConceptCompareOutput(outputStr: string): SkillValidationResult {
  const { parsed, error } = parseJsonObject(outputStr, "concept.compare");
  if (!parsed) return { valid: false, errors: [error ?? "JSON inválido."] };
  const errors: string[] = [];
  if (parsed.status !== "compared" && parsed.status !== "insufficient_material") errors.push("Campo 'status' deve ser 'compared' ou 'insufficient_material'.");
  for (const key of ["conceptA", "conceptB"] as const) {
    const concept = parsed[key] as { name?: unknown; definition?: unknown } | undefined;
    if (!concept || !text(concept.name, 1) || !text(concept.definition, 5)) errors.push(`Campo '${key}' exige 'name' e 'definition'.`);
  }
  if (!Array.isArray(parsed.axes)) errors.push("Campo 'axes' deve ser um array.");
  else {
    if (parsed.status === "compared" && parsed.axes.length < 2) errors.push("Comparação exige ao menos 2 eixos.");
    parsed.axes.forEach((axis, idx) => {
      const a = axis as { axis?: unknown; a?: unknown; b?: unknown } | null;
      if (!a || !text(a.axis) || !text(a.a) || !text(a.b)) errors.push(`axes[${idx}] exige 'axis', 'a' e 'b'.`);
    });
  }
  if (!text(parsed.whenToUseA, 5)) errors.push("Campo 'whenToUseA' deve ser preenchido.");
  if (!text(parsed.whenToUseB, 5)) errors.push("Campo 'whenToUseB' deve ser preenchido.");
  if (!textList(parsed.commonMistakes, 1)) errors.push("Campo 'commonMistakes' exige ao menos um erro comum.");
  if (!textList(parsed.sourceRefs, 1, 2)) errors.push("Campo 'sourceRefs' deve informar referências ou 'sem apoio no material'.");
  return result(errors);
}

export function validateConceptCompareAgainstRequest(
  parsed: ConceptCompareOutput,
  request: { readonly conceptA: string; readonly conceptB: string; readonly chunks?: readonly RetrievedChunk[] },
): SkillValidationResult {
  const errors: string[] = [];
  if (normalizeName(parsed.conceptA.name) !== normalizeName(request.conceptA)) errors.push(`conceptA deve ser "${request.conceptA}".`);
  if (normalizeName(parsed.conceptB.name) !== normalizeName(request.conceptB)) errors.push(`conceptB deve ser "${request.conceptB}".`);
  if (normalizeName(request.conceptA) === normalizeName(request.conceptB)) errors.push("Os dois conceitos pedidos são iguais.");
  if (parsed.status === "compared" && !(request.chunks && request.chunks.length > 0)) errors.push("Comparação 'compared' exige trechos autorizados.");
  const grounding = validateParsedSourceRefs("concept.compare", parsed, request.chunks);
  if (!grounding.valid) errors.push(...grounding.errors);
  return result(errors);
}

export const conceptCompareSkillSpec: SkillSpec = {
  id: "concept.compare",
  version: "0.1.0",
  objective:
    "Comparar dois conceitos com definição curta, eixos de comparação, quando usar cada um e erros ou pegadinhas comuns, fundamentado no material autorizado.",
  triggers: [
    { type: "action", value: "compare_concepts", description: "Comparação lado a lado de dois conceitos." },
    { type: "intent", value: "difference_between", description: "Estudante pergunta a diferença entre dois conceitos." },
  ],
  inputs: {
    schema: { type: "object", properties: { conceptA: { type: "string" }, conceptB: { type: "string" } }, required: ["conceptA", "conceptB"] },
    required: ["conceptA", "conceptB"],
  },
  output: {
    type: "json",
    requiredKeys: ["status", "conceptA", "conceptB", "axes", "whenToUseA", "whenToUseB", "commonMistakes", "sourceRefs"],
    formatDescription:
      'JSON estrito: { status: "compared"|"insufficient_material", conceptA: {name, definition}, conceptB: {name, definition}, axes: [{axis, a, b}], whenToUseA, whenToUseB, commonMistakes: string[], sourceRefs: string[] }.',
    validator: validateConceptCompareOutput,
  },
  allowedContext: ["study", "chunks"],
  allowedTools: ["library"],
  tokenBudget: { input: 2000, output: 600 },
  safety: {
    doNotLeakInstructions: true,
    untrustedInputDelimited: true,
    requireSourceGrounding: true,
    requiresContextualValidation: true,
    forbiddenOutputs: ["definições sem apoio no material", "troca de conceitos pedidos"],
  },
  qualityCriteria: {
    criteria: ["Ao menos 2 eixos de comparação.", "Nomes dos conceitos iguais aos pedidos.", "sourceRefs presentes nos trechos enviados."],
    maxOutputWords: 450,
    schemaValidation: true,
  },
  fallback: { type: "json", content: CONCEPT_COMPARE_FALLBACK_JSON, description: "Material insuficiente para comparar." },
};
