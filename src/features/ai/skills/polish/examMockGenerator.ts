/**
 * StudyAI — Polimento final (POL-3)
 * Skill pedagógica: exam.mock-generator (v0.1.0) — orçamento 2.500 entrada / 900 saída.
 *
 * Gera um simulado rápido de 5 ou 10 questões objetivas fundamentadas somente no material autorizado,
 * com gabarito e justificativa por questão. Sem material autorizado, devolve `insufficient_material`.
 * Não persiste nada e não substitui o Exam Studio.
 */

import type { RetrievedChunk } from "@/features/retrieval/RetrievalTypes";
import { validateParsedSourceRefs } from "../pilot/grounding";
import type { SkillSpec, SkillValidationResult } from "../types";
import { parseJsonObject, result, text } from "./common";

export const MOCK_EXAM_OPTION_KEYS = ["A", "B", "C", "D"] as const;
export type MockExamOptionKey = (typeof MOCK_EXAM_OPTION_KEYS)[number];

export interface MockExamQuestion {
  readonly id: string;
  readonly statement: string;
  readonly options: readonly { readonly key: MockExamOptionKey; readonly text: string }[];
  readonly correctKey: MockExamOptionKey;
  readonly justification: string;
  readonly sourceRef: string;
}

export interface MockExamOutput {
  readonly status: "generated" | "insufficient_material";
  readonly questionCount: number;
  readonly questions: readonly MockExamQuestion[];
  readonly notes: string;
}

export const EXAM_MOCK_GENERATOR_FALLBACK_JSON = JSON.stringify({
  status: "insufficient_material",
  questionCount: 0,
  questions: [],
  notes: "Sem material autorizado suficiente para montar um simulado fundamentado. Selecione um material e tente de novo.",
} satisfies MockExamOutput);

export function validateExamMockOutput(outputStr: string): SkillValidationResult {
  const { parsed, error } = parseJsonObject(outputStr, "exam.mock-generator");
  if (!parsed) return { valid: false, errors: [error ?? "JSON inválido."] };
  const errors: string[] = [];
  if (parsed.status !== "generated" && parsed.status !== "insufficient_material") errors.push("Campo 'status' deve ser 'generated' ou 'insufficient_material'.");
  if (!text(parsed.notes, 5)) errors.push("Campo 'notes' deve ser preenchido.");
  const questions = parsed.questions;
  if (!Array.isArray(questions)) errors.push("Campo 'questions' deve ser um array.");
  if (typeof parsed.questionCount !== "number" || !Number.isInteger(parsed.questionCount)) errors.push("Campo 'questionCount' deve ser inteiro.");
  if (Array.isArray(questions)) {
    if (parsed.questionCount !== questions.length) errors.push("'questionCount' deve ser igual ao tamanho de 'questions'.");
    if (parsed.status === "generated" && questions.length !== 5 && questions.length !== 10) errors.push("Um simulado gerado deve ter exatamente 5 ou 10 questões.");
    if (parsed.status === "insufficient_material" && questions.length !== 0) errors.push("Sem material suficiente, 'questions' deve ser vazio.");
    const ids = new Set<string>();
    questions.forEach((raw, idx) => {
      const q = raw as Partial<MockExamQuestion> | null;
      const at = `questions[${idx}]`;
      if (!q || typeof q !== "object") { errors.push(`${at} inválida.`); return; }
      if (!text(q.id, 1) || ids.has(q.id)) errors.push(`${at} exige 'id' único.`);
      else ids.add(q.id);
      if (!text(q.statement, 10)) errors.push(`${at} exige 'statement'.`);
      const keys = Array.isArray(q.options) ? q.options.map((o) => o?.key) : [];
      if (keys.join("") !== MOCK_EXAM_OPTION_KEYS.join("")) errors.push(`${at} exige exatamente as alternativas A, B, C e D, nessa ordem.`);
      else if (q.options!.some((o) => !text(o.text, 1))) errors.push(`${at} tem alternativa vazia.`);
      else if (new Set(q.options!.map((o) => o.text.trim().toLowerCase())).size !== 4) errors.push(`${at} tem alternativas repetidas.`);
      if (!MOCK_EXAM_OPTION_KEYS.includes(q.correctKey as MockExamOptionKey)) errors.push(`${at} exige 'correctKey' entre A e D.`);
      if (!text(q.justification, 10)) errors.push(`${at} exige 'justification'.`);
      if (!text(q.sourceRef, 2)) errors.push(`${at} exige 'sourceRef'.`);
    });
  }
  return result(errors);
}

/**
 * Validação contextual: quantidade pedida, material autorizado e fundamentação de cada questão nos trechos enviados.
 */
export function validateExamMockAgainstRequest(
  parsed: MockExamOutput,
  request: { readonly requestedCount: 5 | 10; readonly chunks?: readonly RetrievedChunk[] },
): SkillValidationResult {
  const errors: string[] = [];
  const hasChunks = Boolean(request.chunks && request.chunks.length > 0);
  if (parsed.status === "generated") {
    if (!hasChunks) errors.push("Simulado 'generated' exige trechos autorizados no contexto.");
    if (parsed.questionCount !== request.requestedCount) errors.push(`Esperado simulado de ${request.requestedCount} questões, recebido ${parsed.questionCount}.`);
    const grounding = validateParsedSourceRefs("exam.mock-generator", parsed, request.chunks);
    if (!grounding.valid) errors.push(...grounding.errors);
  }
  return result(errors);
}

export const examMockGeneratorSkillSpec: SkillSpec = {
  id: "exam.mock-generator",
  version: "0.1.0",
  objective:
    "Gerar um simulado rápido de 5 ou 10 questões objetivas (A–D) fundamentadas somente no material autorizado, com gabarito e justificativa por questão.",
  triggers: [
    { type: "action", value: "generate_mock_exam", description: "Simulado rápido a partir do material do estudo." },
    { type: "intent", value: "quick_mock_exam", description: "Estudante pede um simulado curto." },
  ],
  inputs: {
    schema: {
      type: "object",
      properties: { discipline: { type: "string" }, topic: { type: "string" }, questionCount: { type: "number", enum: [5, 10] } },
      required: ["discipline", "questionCount"],
    },
    required: ["discipline", "questionCount"],
  },
  output: {
    type: "json",
    requiredKeys: ["status", "questionCount", "questions", "notes"],
    formatDescription:
      'JSON estrito: { status: "generated"|"insufficient_material", questionCount: 5|10|0, questions: [{ id, statement, options: [{key:"A"|"B"|"C"|"D", text}], correctKey, justification, sourceRef }], notes }.',
    validator: validateExamMockOutput,
  },
  allowedContext: ["study", "chunks", "profile"],
  allowedTools: ["library"],
  tokenBudget: { input: 2500, output: 900 },
  safety: {
    doNotLeakInstructions: true,
    untrustedInputDelimited: true,
    requireSourceGrounding: true,
    requiresContextualValidation: true,
    forbiddenOutputs: ["questões sem apoio no material autorizado", "gabarito sem justificativa", "alternativas repetidas"],
  },
  qualityCriteria: {
    criteria: [
      "Exatamente 5 ou 10 questões, conforme pedido.",
      "Cada questão tem alternativas A–D, gabarito, justificativa e sourceRef presente nos trechos enviados.",
      "Sem material autorizado, responder insufficient_material.",
    ],
    maxOutputWords: 700,
    schemaValidation: true,
  },
  fallback: {
    type: "json",
    content: EXAM_MOCK_GENERATOR_FALLBACK_JSON,
    description: "Resposta conservadora: material insuficiente para simulado fundamentado.",
  },
};
