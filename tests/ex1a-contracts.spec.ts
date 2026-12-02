import { expect, test } from "@playwright/test";
import { parseQuestion, projectQuestion } from "../src/server/exam-studio/validation";

const base = {
  title: "Questão", discipline: "Matemática", topics: ["Matrizes"], tags: ["base"],
  difficulty: "easy", style: "college", maxUnits: 5, prompt: "Selecione a resposta.",
  assets: [], provenance: { kind: "manual" },
};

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
