import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

/**
 * Lote B2 — contextos reais de leitura e gravação do Tool Engine.
 *
 * Carrega os módulos reais de `AccountReadProvider`, `AccountTransformProvider` e
 * `SessionOperationManager` em VM, com dependências de armazenamento substituídas por
 * registros sintéticos. Verifica: dados reais marcados com o dono, recusa fora da sessão
 * ativa, recusa após suspensão, provas incluídas no planejamento e gravação do plano
 * recusada quando a geração de sessão muda durante o await.
 */

function loadModule(file: string, dependencies: Record<string, unknown>) {
  const source = readFileSync(path.join(process.cwd(), file), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const compiled = { exports: {} as Record<string, unknown> };
  const context = vm.createContext({
    module: compiled,
    exports: compiled.exports,
    window: {},
    console,
    Promise,
    AbortController,
    Date,
    Object,
    Array,
    Map,
    Set,
    Error,
    JSON,
    String,
    Number,
    Boolean,
    require: (id: string) => {
      if (id in dependencies) return dependencies[id];
      throw new Error(`Dependência inesperada em ${file}: ${id}`);
    },
  });
  vm.runInContext(js, context, { filename: file });
  return compiled.exports;
}

type Owned = { id: string; ownerId?: string; [field: string]: unknown };
type PerformanceDataset = { ownerId?: string; studies: Owned[]; profile: Owned | null; flashcards: Owned[]; quizzes: Owned[]; graphs: Owned[] };

function build() {
  const sessionModule = loadModule("src/features/account/SessionOperationManager.ts", {});
  const SOM = sessionModule as unknown as {
    SessionOperationManager: {
      activate(userId?: string): number;
      beginTransition(): number;
      current(): { userId?: string; suspended: boolean };
    };
  };

  const store = {
    studies: [{ id: "study-a", studyId: "study-a", title: "Estudo A" }] as Owned[],
    flashcards: [{ id: "card-a", studyId: "study-a" }] as Owned[],
    quizResults: [{ id: "quiz-a", studyId: "study-a" }] as Owned[],
    graphs: [{ id: "graph-a", studyId: "study-a", concepts: [] }] as Owned[],
    exams: [{ id: "exam-a", title: "Prova A" }] as Owned[],
  };
  const profile = { totalStudyMinutes: 42, activities: [], topics: {}, timeBySubject: {} };
  const planSaves: Array<{ id: string }> = [];
  const hooks: { beforeSave?: () => void; afterSave?: () => void } = {};

  const read = loadModule("src/features/ai/tools/read/AccountReadProvider.ts", {
    "@/features/account/SessionOperationManager": sessionModule,
    "@/features/learning/errors/ErrorNotebookStorage": { ErrorNotebookStorage: { load: async () => [] } },
    "@/features/learning/memory/LongTermMemoryStorage": { LongTermMemoryStorage: { load: async () => ({}) } },
    "@/features/retrieval/ChunkStorage": { ChunkStorage: { load: async () => ({ version: 1, chunks: [] }) } },
    "@/features/learning/LearningStorage": { LearningStorage: { load: async () => profile } },
    "@/features/flashcards/FlashcardService": { FlashcardService: { load: async () => store.flashcards } },
    "@/features/quiz/QuizService": { QuizService: { load: async () => ({ results: store.quizResults }) } },
    "@/features/semantic/KnowledgeStorage": { KnowledgeStorage: { load: async () => store.graphs } },
    "@/lib/storage/StorageManager": {
      StorageManager: { getAll: async (name: keyof typeof store) => (name === "studies" ? store.studies : []) },
    },
  }) as unknown as {
    getToolAccountReadProvider(): { loadPerformance(userId: string, signal: AbortSignal): Promise<PerformanceDataset>; loadErrorsAndMemory: unknown };
  };

  const transform = loadModule("src/features/ai/tools/transform/AccountTransformProvider.ts", {
    "@/features/account/SessionOperationManager": sessionModule,
    "@/features/exam/ExamService": { ExamService: { load: () => store.exams } },
    "@/features/extraction/ContentStorage": { ContentStorage: { load: async () => ({ records: [] }) } },
    "@/features/flashcards/FlashcardService": { FlashcardService: { load: async () => [] } },
    "@/features/learning/errors/ErrorNotebookStorage": { ErrorNotebookStorage: { load: async () => [] } },
    "@/features/learning/LearningStorage": { LearningStorage: { load: async () => profile } },
    "@/features/learning/TopicReviewStorage": { TopicReviewStorage: { load: async () => [] } },
    "@/features/planning/PlanningStorage": {
      PlanningStorage: {
        load: async () => null,
        save: async (plan: { id: string; items: unknown[]; updatedAt?: string }, onCommitted?: (planId: string) => void) => {
          const before = SOM.SessionOperationManager.current();
          hooks.beforeSave?.();
          // Espelha a transação real: se a sessão mudou antes do commit, nada é gravado.
          const after = SOM.SessionOperationManager.current();
          if (after.userId !== before.userId || after.suspended) {
            const changed = new Error("A sessão mudou durante a operação.");
            changed.name = "SessionChangedError";
            throw changed;
          }
          const id = plan.id.slice(0, 120);
          planSaves.push({ id });
          onCommitted?.(id);
          hooks.afterSave?.();
          // PlanningStorage também verifica a sessão depois que o IndexedDB confirma a gravação.
          if (SOM.SessionOperationManager.current().suspended) {
            const changed = new Error("A sessão mudou durante a operação.");
            changed.name = "SessionChangedError";
            throw changed;
          }
          return { ...plan, id, updatedAt: "2026-11-29T00:00:00.000Z" };
        },
      },
    },
    "@/features/quiz/QuizService": { QuizService: { load: async () => ({ results: [] }) } },
    "@/lib/storage/StorageManager": { StorageManager: { getAll: async () => [], get: async () => undefined } },
    "../read/AccountReadProvider": read,
  }) as unknown as {
    getToolAccountTransformProvider(): {
      loadPlanningContext(userId: string, signal: AbortSignal): Promise<{ exams: Owned[] }>;
      persistStudyPlan(userId: string, plan: unknown, signal?: AbortSignal): Promise<unknown>;
    };
  };

  return { SOM: SOM.SessionOperationManager, read, transform, store, planSaves, hooks };
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("esperava rejeição, mas a operação foi concluída");
}

async function expectSessionChanged(promise: Promise<unknown>) {
  const error = (await captureRejection(promise)) as Error;
  expect(error.name).toBe("SessionChangedError");
}

const signal = new AbortController().signal;
const plan = (id: string) => ({ id, items: [], version: 1, title: "Plano", createdAt: "", updatedAt: "", goal: "", dailyMinutes: 30, horizonDays: 7, includeExams: true, preferredFocus: "balanced", selectedStudyIds: [], manualStudyPriorities: {} });

test.describe("B2 — loadPerformance com dados reais da conta ativa", () => {
  test("devolve estudos, perfil, flashcards e quizzes marcados com o dono", async () => {
    const { SOM, read } = build();
    SOM.activate("conta-a");
    const dataset = await read.getToolAccountReadProvider().loadPerformance("conta-a", signal);
    expect(dataset.ownerId).toBe("conta-a");
    expect(dataset.studies).toEqual([{ id: "study-a", studyId: "study-a", title: "Estudo A", ownerId: "conta-a" }]);
    expect(dataset.flashcards.every((c: Owned) => c.ownerId === "conta-a")).toBe(true);
    expect(dataset.quizzes.every((q: Owned) => q.ownerId === "conta-a")).toBe(true);
    expect(dataset.profile).toMatchObject({ totalStudyMinutes: 42, ownerId: "conta-a" });
    // Grafos de conhecimento são entrada do AnalyticsEngine (retenção por conceito): não podem ficar de fora.
    expect(dataset.graphs).toEqual([{ id: "graph-a", studyId: "study-a", concepts: [], ownerId: "conta-a" }]);
  });

  test("recusa leitura de outra conta (conta B ativa, pedido para A)", async () => {
    const { SOM, read } = build();
    SOM.activate("conta-b");
    await expectSessionChanged(read.getToolAccountReadProvider().loadPerformance("conta-a", signal));
  });

  test("recusa leitura durante transição de sessão (suspensa)", async () => {
    const { SOM, read } = build();
    SOM.activate("conta-a");
    SOM.beginTransition();
    await expectSessionChanged(read.getToolAccountReadProvider().loadPerformance("conta-a", signal));
  });
});

test.describe("B2 — loadPlanningContext inclui provas reais", () => {
  test("as provas da conta ativa entram no contexto com o dono", async () => {
    const { SOM, transform } = build();
    SOM.activate("conta-a");
    const dataset = await transform.getToolAccountTransformProvider().loadPlanningContext("conta-a", signal);
    expect(dataset.exams).toEqual([{ id: "exam-a", title: "Prova A", ownerId: "conta-a" }]);
  });

  test("recusa contexto de planejamento para outra conta", async () => {
    const { SOM, transform } = build();
    SOM.activate("conta-b");
    await expectSessionChanged(transform.getToolAccountTransformProvider().loadPlanningContext("conta-a", signal));
  });
});

test.describe("B2 — persistStudyPlan na fronteira de armazenamento", () => {
  test("grava com sessão ativa do mesmo dono e devolve o identificador", async () => {
    const { SOM, transform, planSaves } = build();
    SOM.activate("conta-a");
    const result = await transform.getToolAccountTransformProvider().persistStudyPlan("conta-a", plan("plano-1"));
    expect(result).toMatchObject({ planId: "plano-1", itemCount: 0 });
    expect(planSaves).toEqual([{ id: "plano-1" }]);
  });

  test("recusa gravação para outra conta, sem chamar o armazenamento", async () => {
    const { SOM, transform, planSaves } = build();
    SOM.activate("conta-b");
    await expectSessionChanged(transform.getToolAccountTransformProvider().persistStudyPlan("conta-a", plan("plano-x")));
    expect(planSaves).toEqual([]);
  });

  test("recusa plano sem identificador ou sem itens", async () => {
    const { SOM, transform, planSaves } = build();
    SOM.activate("conta-a");
    const provider = transform.getToolAccountTransformProvider();
    expect(((await captureRejection(provider.persistStudyPlan("conta-a", { ...plan(""), id: "" }))) as Error).message).toContain("Plano de estudos inválido");
    expect(((await captureRejection(provider.persistStudyPlan("conta-a", { ...plan("p"), items: null }))) as Error).message).toContain("Plano de estudos inválido");
    expect(planSaves).toEqual([]);
  });

  test("não devolve sucesso quando a geração muda durante a gravação", async () => {
    const { SOM, transform, hooks } = build();
    SOM.activate("conta-a");
    hooks.beforeSave = () => SOM.beginTransition();
    await expectSessionChanged(transform.getToolAccountTransformProvider().persistStudyPlan("conta-a", plan("plano-race")));
    hooks.beforeSave = undefined;
  });

  test("gravação concluída antes da mudança de sessão: erro tipado com planId e nenhuma regravação", async () => {
    const { SOM, transform, planSaves, hooks } = build();
    SOM.activate("conta-a");
    const savedId = "plano-committed".padEnd(120, "a");
    hooks.afterSave = () => SOM.beginTransition();
    const error = (await captureRejection(
      transform.getToolAccountTransformProvider().persistStudyPlan("conta-a", plan(savedId + "-descartado")),
    )) as Error & { planId?: string };
    hooks.afterSave = undefined;
    expect(error.name).toBe("PlanCommittedSessionChangedError");
    expect(error.planId).toBe(savedId);
    expect(planSaves).toEqual([{ id: savedId }]);
  });
});
