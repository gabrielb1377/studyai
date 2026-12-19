import { expect, test } from "@playwright/test";
import { parseQuestion, projectQuestion } from "../src/server/exam-studio/validation";

const base = {
  title: "Questão", discipline: "Matemática", topics: ["Matrizes"], tags: ["base"],
  difficulty: "easy", style: "college", maxUnits: 5, prompt: "Selecione a resposta.",
  assets: [], provenance: { kind: "manual" },
};

const rubric = [{ id: "r1", description: "Critério privado", maxUnits: 5 }];
const options = [{ id: "a", text: "A" }, { id: "b", text: "B" }];

for (const [kind, fields, correction] of [
  ["single_choice", { options }, { correctId: "a" }],
  ["multiple_choice", { options }, { correct: [{ optionId: "a", units: 2 }, { optionId: "b", units: 3 }], partial: true }],
  ["true_false", {}, { correct: false }],
  ["matching", { left: options, right: options }, { pairs: [{ leftId: "a", rightId: "b", units: 1 }, { leftId: "b", rightId: "a", units: 4 }], partial: false }],
  ["ordering", { entries: options }, { order: [{ entryId: "b", units: 1 }, { entryId: "a", units: 4 }], partial: true }],
  ["fill_blank", { blanks: [{ id: "x", text: "Lacuna" }] }, { answers: [{ blankId: "x", accepted: ["privado"], units: 5 }], partial: true }],
  ["short_answer", { hint: "Dica pública" }, { accepted: ["privado"] }],
  ["essay", {}, { reference: "privado", rubric }],
  ["calculation", { unit: "m" }, { value: 2.7, tolerance: 0.01 }],
  ["programming", { language: "TypeScript" }, { reference: "privado", rubric }],
] as const) {
  test(`contrato e projeção para ${kind}`, () => {
    const input = { ...base, kind, fields, correction: { ...correction, explanation: "Explicação privada" } };
    const parsed = parseQuestion(input);
    expect(projectQuestion(parsed)).toEqual({
      kind, fields, prompt: base.prompt, difficulty: "easy", assets: [], justificationPrompt: null,
    });
    expect(() => parseQuestion({ ...input, maxUnits: 0 })).toThrow("INVALID_INPUT");
    expect(() => parseQuestion({ ...input, correction: { arbitrary: "outro contrato" } })).toThrow("INVALID_INPUT");
  });
}

test("justificativa projeta o enunciado e reserva pontos para a rubrica privada", () => {
  const input = {
    ...base, kind: "essay", fields: {}, maxUnits: 6,
    correction: { reference: "privado", rubric, justification: {
      prompt: "Justifique a escolha.", rubric: [{ id: "j1", description: "Critério extra", maxUnits: 1 }],
    } },
  };
  expect(projectQuestion(parseQuestion(input))).toEqual({
    kind: "essay", fields: {}, prompt: base.prompt, difficulty: "easy", assets: [], justificationPrompt: "Justifique a escolha.",
  });
  expect(() => parseQuestion({ ...input, maxUnits: 5 })).toThrow("INVALID_INPUT");
});

test("valida pontuação parcial e projeta apenas campos do participante", () => {
  const options = [{ id: "a", text: "A" }, { id: "b", text: "B" }, { id: "c", text: "C" }];
  const input = {
    ...base, kind: "multiple_choice", fields: { options },
    correction: { correct: [{ optionId: "a", units: 2 }, { optionId: "b", units: 3 }], partial: true },
  };
  const question = parseQuestion(input);
  expect(projectQuestion(question)).toEqual({
    kind: "multiple_choice", prompt: base.prompt, difficulty: "easy", assets: [],
    fields: { options }, justificationPrompt: null,
  });
  expect(() => parseQuestion({ ...input, maxUnits: 4 })).toThrow();
  expect(() => parseQuestion({ ...input, fields: { options, correct: "a" } })).toThrow();
});
