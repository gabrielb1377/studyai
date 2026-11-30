/**
 * Harness B3 — exclusivo de teste. Não é importado por `src/` nem por rotas do app.
 *
 * Empacotado por `build.mjs` em um único arquivo servido apenas pela interceptação do
 * Playwright, em uma origem fictícia. Usa os módulos reais do Tool Gateway, dos serviços
 * de persistência e do StorageManager/IndexedDB do navegador. O ciclo de sessão replica a
 * sequência de `AuthProvider.runTransition` com os mesmos módulos. As flags de ferramentas
 * são ligadas só dentro deste bundle, por `setToolsEnabledForTesting`.
 */
// Importa o módulo de skills para registrar as skills reais no SkillRegistry (ordem de dependência).
import { SkillRegistry } from "../../src/features/ai/skills";
import { SessionLocalData } from "../../src/features/account/SessionLocalData";
import { SessionOperationManager } from "../../src/features/account/SessionOperationManager";
import { ExamService } from "../../src/features/exam/ExamService";
import { ContentStorage } from "../../src/features/extraction/ContentStorage";
import { ChunkService } from "../../src/features/retrieval/ChunkService";
import { ChunkStorage } from "../../src/features/retrieval/ChunkStorage";
import { FlashcardService } from "../../src/features/flashcards/FlashcardService";
import { ErrorNotebookStorage } from "../../src/features/learning/errors/ErrorNotebookStorage";
import { LearningStorage, createEmptyLearningProfile } from "../../src/features/learning/LearningStorage";
import { QuizService } from "../../src/features/quiz/QuizService";
import { StorageManager } from "../../src/lib/storage/StorageManager";
import {
  ToolConfirmationService,
  ToolGateway,
  ToolRegistry,
  setToolsEnabledForTesting,
} from "../../src/features/ai/tools";
import type { ToolAuditEvent, ToolTrustedContext } from "../../src/features/ai/tools";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GatewayOutcome = { ok: boolean; status: string; toolId: string; denialReason?: string; sanitizedError?: string; output?: any; wrappedOutput?: string };

type Harness = {
  enableTools(): void;
  ctx(userId: string, overrides?: Partial<ToolTrustedContext>): ToolTrustedContext;
  // Resultado do Gateway. `output` é heterogêneo por ferramenta; os testes fazem a verificação.
  execute(intent: unknown, context: ToolTrustedContext): Promise<GatewayOutcome>;
  confirmationService: ToolConfirmationService;
  gateway: ToolGateway;
  auditLog(): readonly ToolAuditEvent[];
  switchAccount(userId: string): Promise<void>;
  currentUser(): string | null;
  putStudy(study: Record<string, unknown>): Promise<void>;
  getStudies(): Promise<Record<string, unknown>[]>;
  saveFlashcards(cards: unknown[]): Promise<void>;
  loadFlashcards(): Promise<Array<{ id: string; question: string; [field: string]: unknown }>>;
  saveQuizzes(store: unknown): Promise<void>;
  loadQuizzes(): Promise<unknown>;
  saveProfile(profile: unknown): Promise<void>;
  addErrorEntry(input: Record<string, unknown>): Promise<unknown>;
  loadErrors(): Promise<unknown[]>;
  saveExams(exams: unknown[]): boolean;
  loadExams(): unknown[];
  readStore(store: string): Promise<unknown[]>;
  skillIds(): string[];
  skillFor(tool: string): string | null;
  upsertContent(record: unknown): Promise<void>;
  upsertChunks(record: unknown): Promise<void>;
  newFlow(startMs: number): { execute(intent: unknown, ctx: ToolTrustedContext): Promise<GatewayOutcome>; confirmation: ToolConfirmationService; setNow(ms: number): void };
  logout(): Promise<void>;
  suspendSession(): void;
  seedProfile(profile?: Record<string, unknown>): Promise<void>;
  loadProfile(): Promise<unknown>;
};

const confirmationService = new ToolConfirmationService();
const auditEvents: ToolAuditEvent[] = [];
const gateway = new ToolGateway({
  registry: ToolRegistry,
  confirmationService,
  auditSink: (event: ToolAuditEvent) => { auditEvents.push(event); },
});

function ctx(userId: string, overrides: Partial<ToolTrustedContext> = {}): ToolTrustedContext {
  return {
    userId,
    sessionId: `sess-${userId}`,
    turnId: `turn-${userId}`,
    skillId: "technique.active-recall",
    grantedScopes: ["account", "study", "library", "performance", "errors", "plan"],
    grantedPermissions: ["read", "transform", "write"],
    ...overrides,
  };
}

/** Mesma sequência de `AuthProvider.runTransition`, com os mesmos módulos. */
async function switchAccount(nextUserId: string) {
  const previous = SessionOperationManager.current().userId;
  await SessionLocalData.suspend(previous ?? SessionLocalData.offlineOwnerHint());
  SessionOperationManager.beginTransition();
  await StorageManager.setUserScope(nextUserId);
  await SessionLocalData.resume(nextUserId);
  SessionOperationManager.activate(nextUserId);
}

/** Gateway com relógio controlável (expiração) e serviço de confirmação próprio. */
function newFlow(startMs: number) {
  let now = startMs;
  const confirmation = new ToolConfirmationService({ nowMs: () => now });
  const flowGateway = new ToolGateway({
    registry: ToolRegistry,
    confirmationService: confirmation,
    auditSink: (event: ToolAuditEvent) => { auditEvents.push(event); },
    nowMs: () => now,
  });
  return {
    execute: (intent: unknown, context: ToolTrustedContext) => flowGateway.execute(JSON.stringify(intent), context),
    confirmation,
    setNow(ms: number) { now = ms; },
  };
}

/** Logout: mesma sequência de AuthProvider.logout (suspende dados, limpa dono, volta ao convidado). */
async function logout() {
  await SessionLocalData.suspend(SessionOperationManager.current().userId ?? SessionLocalData.offlineOwnerHint());
  SessionOperationManager.beginTransition();
  SessionLocalData.clearOwner();
  await StorageManager.setUserScope(undefined);
  SessionOperationManager.activate(undefined);
}

const harness: Harness = {
  upsertContent: (record) => ContentStorage.upsert(record as never),
  upsertChunks: async (record) => {
    const content = record as never;
    await ChunkStorage.replaceForContent((content as { id: string }).id, ChunkService.createChunks(content));
  },
  newFlow,
  logout,
  suspendSession: () => { SessionOperationManager.beginTransition(); },
  seedProfile: (profile) => LearningStorage.save({ ...createEmptyLearningProfile(), ...(profile ?? {}) } as never),
  loadProfile: () => LearningStorage.load(),
  enableTools() {
    setToolsEnabledForTesting(true);
  },
  ctx,
  execute: (intent, context) => gateway.execute(JSON.stringify(intent), context) as Promise<GatewayOutcome>,
  confirmationService,
  gateway,
  auditLog: () => [...auditEvents],
  switchAccount,
  currentUser: () => SessionOperationManager.current().userId ?? null,
  putStudy: (study) => StorageManager.put("studies", study).then(() => undefined),
  getStudies: () => StorageManager.getAll<Record<string, unknown>>("studies"),
  saveFlashcards: (cards) => FlashcardService.save(cards as never),
  loadFlashcards: () => FlashcardService.load() as unknown as Promise<Array<{ id: string; question: string; [field: string]: unknown }>>,
  saveQuizzes: (store) => QuizService.save(store as never),
  loadQuizzes: () => QuizService.load(),
  saveProfile: (profile) => LearningStorage.save(profile as never),
  addErrorEntry: (input) => ErrorNotebookStorage.addManualEntry(input as never),
  loadErrors: () => ErrorNotebookStorage.load() as unknown as Promise<unknown[]>,
  saveExams: (exams) => ExamService.save(exams as never),
  loadExams: () => ExamService.load(),
  readStore: (store) => StorageManager.getAll<unknown>(store as never),
  skillIds: () => SkillRegistry.list().map((skill: { id: string }) => skill.id),
  // Skill real do registro que autoriza a ferramenta (não contorna a checagem de allowedTools).
  skillFor: (tool) => SkillRegistry.list().find((skill: { allowedTools: readonly string[] }) => skill.allowedTools.includes(tool))?.id ?? null,
};

declare global {
  interface Window {
    __studyaiHarness: Harness;
  }
}

window.__studyaiHarness = harness;
