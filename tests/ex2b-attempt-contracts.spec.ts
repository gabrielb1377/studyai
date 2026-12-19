import { expect, test } from "@playwright/test";
import { isAnswered, validateAttemptAnswer, type AttemptAnswer } from "../src/features/exam-studio/attempts/contracts";
import type { ParticipantQuestion } from "../src/features/exam-studio/contracts";

const common = { prompt: "Questão", difficulty: "easy" as const, assets: [], justificationPrompt: null };
test("respostas vazias não contam como respondidas e cálculo pode ser apagado", () => {
  expect(isAnswered({kind: "multiple_choice", optionIds: []})).toBe(false);
  expect(isAnswered({kind: "matching", pairs: []})).toBe(false);
  expect(isAnswered({kind: "fill_blank", values: {a: "  "}})).toBe(false);
  expect(isAnswered({kind: "essay", text: " "})).toBe(false);
  expect(isAnswered({kind: "calculation", value: null})).toBe(false);
  expect(isAnswered({kind: "calculation", value: 0})).toBe(true);
  expect(validateAttemptAnswer({...common, kind: "calculation", fields: {unit: "m"}}, {kind: "calculation", value: null})).toBe(true);
});
test("valida respostas pelos IDs da questão e rejeita alternativas desconhecidas", () => {
  const question: ParticipantQuestion = { ...common, kind: "single_choice", fields: { options: [{ id: "a", text: "A" }, { id: "b", text: "B" }] } };
  expect(validateAttemptAnswer(question, { kind: "single_choice", optionId: "a" })).toBe(true);
  expect(validateAttemptAnswer(question, { kind: "single_choice", optionId: "foreign" })).toBe(false);
  expect(validateAttemptAnswer(question, { kind: "single_choice", optionId: "a", extra: "inválido" })).toBe(false);
  expect(validateAttemptAnswer(question, { kind: "multiple_choice", optionIds: ["a"] })).toBe(false);
});
test("valida ordenação, associação e lacunas sem aceitar IDs estranhos", () => {
  const order: ParticipantQuestion = { ...common, kind: "ordering", fields: { entries: [{ id: "a", text: "A" }, { id: "b", text: "B" }] } };
  expect(validateAttemptAnswer(order, { kind: "ordering", entryIds: ["a", "b"] })).toBe(true);
  expect(validateAttemptAnswer(order, { kind: "ordering", entryIds: ["a", "a"] })).toBe(false);
  const matching: ParticipantQuestion = { ...common, kind: "matching", fields: { left: [{ id: "l", text: "L" }], right: [{ id: "r", text: "R" }] } };
  expect(validateAttemptAnswer(matching, { kind: "matching", pairs: [{ leftId: "l", rightId: "r" }] })).toBe(true);
  expect(validateAttemptAnswer(matching, { kind: "matching", pairs: [{ leftId: "l", rightId: "x" }] })).toBe(false);
  const blank: ParticipantQuestion = { ...common, kind: "fill_blank", fields: { blanks: [{ id: "b", text: "B" }] } };
  expect(validateAttemptAnswer(blank, { kind: "fill_blank", values: { b: "texto" } })).toBe(true);
  expect(validateAttemptAnswer(blank, { kind: "fill_blank", values: { x: "texto" } })).toBe(false);
});
test("limita respostas textuais e mantém programação como texto", () => {
  const question: ParticipantQuestion = { ...common, kind: "programming", fields: { language: "python" } };
  const answer: AttemptAnswer = { kind: "programming", text: "print(1)" };
  expect(validateAttemptAnswer(question, answer)).toBe(true);
  expect(validateAttemptAnswer(question, { kind: "programming", text: "a".repeat(8001) })).toBe(false);
});
test("valida os demais formatos e valores malformados", () => {
  const many: ParticipantQuestion = { ...common, kind: "multiple_choice", fields: { options: [{ id: "a", text: "A" }] } };
  expect(validateAttemptAnswer(many, { kind: "multiple_choice", optionIds: ["a"] })).toBe(true);
  expect(validateAttemptAnswer(many, { kind: "multiple_choice", optionIds: ["a", "a"] })).toBe(false);
  const boolean: ParticipantQuestion = { ...common, kind: "true_false", fields: {} };
  expect(validateAttemptAnswer(boolean, { kind: "true_false", value: false })).toBe(true);
  const short: ParticipantQuestion = { ...common, kind: "short_answer", fields: {} };
  const essay: ParticipantQuestion = { ...common, kind: "essay", fields: {} };
  expect(validateAttemptAnswer(short, { kind: "short_answer", text: "Olá" })).toBe(true);
  expect(validateAttemptAnswer(essay, { kind: "essay", text: "Explicação" })).toBe(true);
  const calculation: ParticipantQuestion = { ...common, kind: "calculation", fields: { unit: "m" } };
  expect(validateAttemptAnswer(calculation, { kind: "calculation", value: 12, unit: "m" })).toBe(true);
  expect(validateAttemptAnswer(calculation, { kind: "calculation", value: Number.NaN })).toBe(false);
});

test("justificativa é aceita somente quando solicitada e respeita o limite", () => {
  const base: ParticipantQuestion = {...common, kind: "true_false", fields: {}};
  const withPrompt: ParticipantQuestion = {...base, justificationPrompt: "Explique"};
  expect(validateAttemptAnswer(withPrompt, {kind: "true_false", value: true, justification: "porque"})).toBe(true);
  expect(validateAttemptAnswer(base, {kind: "true_false", value: true, justification: "porque"})).toBe(false);
  expect(validateAttemptAnswer(withPrompt, {kind: "true_false", value: true, justification: "x".repeat(8001)})).toBe(false);
});
