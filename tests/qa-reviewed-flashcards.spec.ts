import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { contentNeedsTutorReview } from "../src/features/ocr/exercise-review";

function loadModule(file: string, dependencies: Record<string, unknown>) {
  const output = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const compiledModule = { exports: {} as Record<string, unknown> };
  vm.runInNewContext(output, { module: compiledModule, exports: compiledModule.exports, require: (id: string) => {
    if (!(id in dependencies)) throw new Error(`Dependência inesperada: ${id}`);
    return dependencies[id];
  }, Promise });
  return compiledModule.exports;
}

test("flashcards bloqueiam PDF pendente e usam texto revisado", async () => {
  let reviewed = false;
  let calls = 0;
  const chunk = { fileId: "pdf-a", text: "Texto extraído do PDF revisado" };
  const pipeline = loadModule("src/features/ai/RetrievalPipeline.ts", {
    "@/features/retrieval/RetrievalService": { RetrievalService: { forStudy: async () => ({ chunks: [chunk], hasContext: true }) } },
    "@/features/extraction/ContentStorage": { ContentStorage: { load: async () => ({ records: [{ fileId: "pdf-a", pages: [{ edited: reviewed, method: "ocr", status: "ready", needsOcr: false, text: chunk.text }] }] }) } },
    "@/features/ocr/exercise-review": { contentNeedsTutorReview },
  }).RetrievalPipeline;
  const service = loadModule("src/features/flashcards/FlashcardService.ts", {
    "@/lib/storage/StorageManager": { StorageManager: {} },
    "@/features/ai/AIClient": { AIClient: { request: async (_url: string, payload: { chunks: unknown[] }) => { calls++; expect(payload.chunks).toEqual([chunk]); return { cards: [{ question: "Pergunta", answer: "Resposta", difficulty: "easy" }] }; } } },
    "@/features/ai/RetrievalPipeline": { RetrievalPipeline: pipeline },
    "@/features/learning/ReviewScheduler": { ReviewScheduler: {} },
  }).FlashcardService as { requestGeneration(input: { studyId: string; title: string; subject: string }): Promise<unknown[]> };
  const study = { studyId: "study-a", title: "PDF", subject: "Teste" };
  let failure = "";
  try { await service.requestGeneration(study); } catch (error) { failure = String(error); }
  expect(failure).toMatch(/aguardando revisão/i);
  expect(calls).toBe(0);
  reviewed = true;
  expect(await service.requestGeneration(study)).toHaveLength(1);
  expect(calls).toBe(1);
});
