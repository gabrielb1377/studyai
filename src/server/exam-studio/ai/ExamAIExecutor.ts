import { createHash, randomUUID } from "node:crypto";
import { AIError } from "@/features/ai/AIErrors";
import type { AIProviderId, AIResponse, AIUsageSettlement } from "@/features/ai/AIProvider";
import { AIResponseCache } from "@/features/ai/AIResponseCache";
import { TokenCounter } from "@/features/ai/TokenCounter";
import {
  UNTRUSTED_MATERIAL_SECURITY_RULE,
  sanitizeInlineLabel,
  wrapUntrustedMaterialData,
} from "@/features/ai/UntrustedDataBoundary";
import { OutputValidator } from "@/features/ai/skills/OutputValidator";
import type { QuestionInput, RubricCriterion } from "@/features/exam-studio/authoring";
import { difficulties, examStyles, questionKinds, type QuestionKind } from "@/features/exam-studio/contracts";
import {
  EX1D_LIMITS,
  RUBRIC_FIT_DISCLAIMER,
  academicLevels,
  generationScopes,
  type AuthorizedReferenceSource,
  type ExamGenerationRequest,
  type ExamGenerationResponse,
  type GeneratedQuestionCandidate,
  type GenerationAttemptLedger,
  type GradeAssistRequest,
  type GradeAssistResult,
  type GradeCriterionResult,
} from "@/features/exam-studio/ai/contracts";
import {
  allocateQuestionUnits,
  buildManualGradeResult,
  clampIntegerUnits,
  evaluateDeterministically,
} from "@/features/exam-studio/ai/deterministicGrader";
import { parseQuestion } from "@/server/exam-studio/validation";
import type { QuotaAwareAIRequest } from "@/server/ai/QuotaMiddleware";
import type { QuotaStatus } from "@/server/ai/QuotaService";
import type { SkillQuotaAdapter } from "@/features/ai/skills/SkillBudgetExecutor";

const activeOpsByUser = new Map<string, number>();

export function acquireUserSlot(userId: string): () => void {
  const current = activeOpsByUser.get(userId) ?? 0;
  if (current >= EX1D_LIMITS.maxConcurrentOpsPerUser) {
    throw new AIError(
      "Você já possui operações de IA do Exam Studio em andamento. Aguarde a conclusão ou cancele antes de iniciar outra.",
      "RATE_LIMIT",
      429,
    );
  }
  activeOpsByUser.set(userId, current + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (activeOpsByUser.get(userId) ?? 1) - 1;
    if (next <= 0) activeOpsByUser.delete(userId);
    else activeOpsByUser.set(userId, next);
  };
}

export type ProviderCallFn = (input: {
  systemPrompt: string;
  message: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
  attempt: "initial" | "repair";
  reportSettlement: (settlement: AIUsageSettlement) => void;
}) => Promise<AIResponse>;

function buildCacheKey(parts: unknown[]): string {
  return `ex1d:${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`;
}

export function validateExamGenerationRequest(raw: unknown): { ok: true; value: ExamGenerationRequest } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Payload de geração inválido." };
  }
  const data = raw as Partial<ExamGenerationRequest>;
  const label = (value: unknown, max: number) =>
    typeof value === "string" ? sanitizeInlineLabel(value, max) : undefined;
  const discipline = label(data.discipline, 120);
  if (!discipline) return { ok: false, error: "Informe a disciplina." };
  if (!data.scope || !(generationScopes as readonly string[]).includes(data.scope)) {
    return { ok: false, error: "Escopo de geração inválido." };
  }
  if (!data.difficulty || !(difficulties as readonly string[]).includes(data.difficulty)) {
    return { ok: false, error: "Dificuldade inválida." };
  }
  if (!data.style || !(examStyles as readonly string[]).includes(data.style)) {
    return { ok: false, error: "Estilo de prova inválido." };
  }
  if (!data.academicLevel || !(academicLevels as readonly string[]).includes(data.academicLevel)) {
    return { ok: false, error: "Nível acadêmico inválido." };
  }
  if (!Array.isArray(data.formats) || data.formats.length === 0 || !data.formats.every((f) => (questionKinds as readonly string[]).includes(f))) {
    return { ok: false, error: "Selecione ao menos um formato canônico válido." };
  }
  if (!Array.isArray(data.topics) || data.topics.length === 0 || data.topics.length > EX1D_LIMITS.maxTopics) {
    return { ok: false, error: `Informe entre 1 e ${EX1D_LIMITS.maxTopics} temas.` };
  }
  const topics = data.topics.map((t) => ({ topic: label(t?.topic, 120) ?? "", count: t?.count }));
  if (topics.some((t) => !t.topic || !Number.isInteger(t.count) || t.count < 1)) {
    return { ok: false, error: "Cada tema deve ter nome e quantidade inteira positiva." };
  }
  const topicSum = topics.reduce((acc, t) => acc + t.count, 0);
  const totalCount = data.totalCount ?? topicSum;
  if (!Number.isInteger(totalCount) || totalCount < 1 || totalCount > EX1D_LIMITS.maxTotalQuestions || topicSum !== totalCount) {
    return { ok: false, error: "Quantidade total ou distribuição por tema inválida." };
  }
  const totalUnits = data.totalUnits ?? totalCount * 100;
  if (!Number.isInteger(totalUnits) || totalUnits < totalCount || totalUnits > 100_000 * totalCount) {
    return { ok: false, error: "Pontuação total em unidades inteiras inválida." };
  }
  if (data.unitsPerQuestion !== undefined &&
      (!Array.isArray(data.unitsPerQuestion) || data.unitsPerQuestion.length !== totalCount ||
        data.unitsPerQuestion.some((units) => !Number.isInteger(units) || units < 1 || units > 100_000) ||
        data.unitsPerQuestion.reduce((sum, units) => sum + units, 0) !== totalUnits)) {
    return { ok: false, error: "A pontuação por questão deve corresponder ao total." };
  }
  if (data.requestId !== undefined && (typeof data.requestId !== "string" || !/^[A-Za-z0-9_-]{1,96}$/.test(data.requestId))) {
    return { ok: false, error: "Identificador de requisição inválido." };
  }

  const rawSources = Array.isArray(data.referenceSources) ? data.referenceSources : [];
  if (rawSources.length > EX1D_LIMITS.maxReferenceSources) {
    return { ok: false, error: `Máximo de ${EX1D_LIMITS.maxReferenceSources} materiais de referência por chamada.` };
  }
  let totalRefChars = 0;
  const referenceSources: AuthorizedReferenceSource[] = [];
  for (let i = 0; i < rawSources.length; i += 1) {
    const s = rawSources[i];
    const title = label(s?.title, 160) ?? `Fonte ${i + 1}`;
    const excerpt = typeof s?.excerpt === "string" ? s.excerpt.trim().slice(0, EX1D_LIMITS.maxReferenceCharsPerSource) : "";
    if (!excerpt) continue;
    totalRefChars += excerpt.length;
    if (totalRefChars > EX1D_LIMITS.maxTotalReferenceChars) {
      return { ok: false, error: `Materiais de referência excedem o limite total de ${EX1D_LIMITS.maxTotalReferenceChars} caracteres.` };
    }
    referenceSources.push({ id: label(s?.id, 64) ?? `src-${i + 1}`, title, excerpt });
  }

  if (referenceSources.length > 0 && data.referenceUseConfirmed !== true) {
    return { ok: false, error: "Confirme a autorização para enviar os trechos ao provedor de IA." };
  }
  if (new Set(referenceSources.map(({ id }) => id)).size !== referenceSources.length) {
    return { ok: false, error: "Identificadores de fontes duplicados." };
  }
  const batchSize = data.batchSize ?? EX1D_LIMITS.maxBatchSize;
  const batchIndex = data.batchIndex ?? 0;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > EX1D_LIMITS.maxBatchSize ||
      !Number.isInteger(batchIndex) || batchIndex < 0 || batchIndex * batchSize >= totalCount) {
    return { ok: false, error: "Lote de questões inválido." };
  }
  if (data.regenerateMaxUnits !== undefined &&
      (!Number.isInteger(data.regenerateMaxUnits) || data.regenerateMaxUnits < 1 || data.regenerateMaxUnits > 100_000)) {
    return { ok: false, error: "Pontuação da questão inválida." };
  }

  return {
    ok: true,
    value: {
      requestId: data.requestId ?? randomUUID(),
      scope: data.scope,
      discipline,
      topics,
      totalCount,
      formats: Array.from(new Set(data.formats)),
      difficulty: data.difficulty,
      academicLevel: data.academicLevel,
      learningObjectives: typeof data.learningObjectives === "string"
        ? data.learningObjectives.trim().slice(0, EX1D_LIMITS.maxObjectivesChars)
        : undefined,
      style: data.style,
      totalUnits,
      unitsPerQuestion: data.unitsPerQuestion,
      includeJustifications: Boolean(data.includeJustifications),
      includeRubrics: Boolean(data.includeRubrics),
      referenceSources,
      examTitle: label(data.examTitle, 140),
      batchIndex,
      batchSize,
      regenerateTopic: label(data.regenerateTopic, 120),
      regenerateKind: data.regenerateKind && (questionKinds as readonly string[]).includes(data.regenerateKind) ? data.regenerateKind : undefined,
      regenerateMaxUnits: data.regenerateMaxUnits,
      mode: data.mode,
      provider: data.provider,
      model: data.model,
      fallbackConsent: data.fallbackConsent,
      skipCache: Boolean(data.skipCache),
    },
  };
}

/** Constrói a lista exata de slots (tema, formato, unidades) para o lote atual. */
export function buildBatchSlots(req: ExamGenerationRequest): Array<{ topic: string; kind: QuestionKind; maxUnits: number }> {
  if (req.regenerateTopic) {
    return [
      {
        topic: req.regenerateTopic,
        kind: req.regenerateKind ?? req.formats[0],
        maxUnits: Math.max(1, req.regenerateMaxUnits ?? Math.round(req.totalUnits / Math.max(1, req.totalCount))),
      },
    ];
  }
  const allUnits = allocateQuestionUnits(req.totalUnits, req.totalCount, req.unitsPerQuestion);
  const allSlots: Array<{ topic: string; kind: QuestionKind; maxUnits: number }> = [];
  let idx = 0;
  for (const t of req.topics) {
    for (let c = 0; c < t.count; c += 1) {
      allSlots.push({
        topic: t.topic,
        kind: req.formats[idx % req.formats.length],
        maxUnits: allUnits[idx] ?? 100,
      });
      idx += 1;
    }
  }
  const start = (req.batchIndex ?? 0) * (req.batchSize ?? EX1D_LIMITS.maxBatchSize);
  const end = start + (req.batchSize ?? EX1D_LIMITS.maxBatchSize);
  return allSlots.slice(start, end);
}

function buildGenerationSystemPrompt(): string {
  return [
    "Você é o gerador estruturado do Exam Studio do StudyAI.",
    "Responda EXCLUSIVAMENTE com um único objeto JSON válido, sem markdown fora do JSON.",
    "Respeite exatamente os 10 formatos canônicos do EX-1A, as unidades inteiras exatas solicitadas em cada questão e as somas exatas de rubricas/pontuação parcial.",
    "NUNCA invente referências bibliográficas, páginas ou citações; cite somente IDs em citedSourceIds que existam nas fontes autorizadas recebidas. Se nenhuma fonte foi fornecida, citedSourceIds deve ser [].",
    "Nenhuma questão será aprovada automaticamente — todas passam por revisão humana.",
    UNTRUSTED_MATERIAL_SECURITY_RULE,
  ].join("\n");
}

function buildGenerationUserMessage(
  req: ExamGenerationRequest,
  slots: Array<{ topic: string; kind: QuestionKind; maxUnits: number }>,
): string {
  const untrustedBlocks: string[] = [];
  if (req.learningObjectives) {
    untrustedBlocks.push(`[OBJETIVOS DE APRENDIZAGEM]\n${req.learningObjectives}`);
  }
  for (const src of req.referenceSources) {
    untrustedBlocks.push(`[FONTE id="${src.id}" titulo="${src.title}"]\n${src.excerpt}`);
  }

  return [
    `Gere exatamente ${slots.length} questão(ões) para a disciplina "${req.discipline}".`,
    `Nível acadêmico: ${req.academicLevel}. Estilo: ${req.style}. Dificuldade: ${req.difficulty}.`,
    `Incluir justificativa complementar: ${req.includeJustifications ? "sim" : "não"}. Incluir rubricas: ${req.includeRubrics ? "sim" : "não"}.`,
    `Distribuição obrigatória dos slots (índice, tema, formato, maxUnits):`,
    JSON.stringify(slots),
    `Retorne JSON no formato:`,
    `{"suggestedExamTitle":"...","suggestedInstructions":"...","questions":[{"topic":"...","citedSourceIds":[],"question":{...QuestionInput EX-1A com provenance.kind="ai"...}}]}`,
    untrustedBlocks.length > 0
      ? wrapUntrustedMaterialData(untrustedBlocks)
      : "Nenhuma fonte externa foi enviada; NÃO alegue fidelidade a materiais ausentes e retorne citedSourceIds: [].",
  ].join("\n\n");
}

export function parseAndValidateGeneratedBatch(
  rawText: string,
  req: ExamGenerationRequest,
  slots: Array<{ topic: string; kind: QuestionKind; maxUnits: number }>,
  repaired: boolean,
  cached: boolean,
): { ok: true; suggestedExamTitle?: string; suggestedInstructions?: string; candidates: GeneratedQuestionCandidate[]; warnings: string[] } | { ok: false; errors: string[] } {
  const { jsonStr: extracted } = OutputValidator.extractJson(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch {
    return { ok: false, errors: ["A resposta do provedor não contém JSON válido."] };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, errors: ["JSON raiz deve ser um objeto com a propriedade questions."] };
  }
  const obj = parsed as {
    suggestedExamTitle?: unknown;
    suggestedInstructions?: unknown;
    questions?: unknown;
  };
  if (!Array.isArray(obj.questions) || obj.questions.length !== slots.length) {
    return {
      ok: false,
      errors: [`Esperado exatamente ${slots.length} questão(ões), recebido ${Array.isArray(obj.questions) ? obj.questions.length : 0}.`],
    };
  }

  const allowedSourceIds = new Set(req.referenceSources.map((s) => s.id));
  const candidates: GeneratedQuestionCandidate[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    const item = obj.questions[i] as { topic?: unknown; citedSourceIds?: unknown; question?: unknown } | undefined;
    const rawQuestion = item?.question ?? item;
    if (!rawQuestion || typeof rawQuestion !== "object") {
      errors.push(`Questão ${i + 1}: objeto ausente.`);
      continue;
    }

    if (typeof item?.topic !== "string" || sanitizeInlineLabel(item.topic, 120) !== slot.topic) {
      errors.push(`Questão ${i + 1}: tema esperado "${slot.topic}".`);
      continue;
    }

    // Enforce canonical provenance.kind = "ai" and expected discipline/maxUnits before strict EX-1A parseQuestion
    const candidateObj = {
      ...(rawQuestion as Record<string, unknown>),
      discipline: req.discipline,
      difficulty: req.difficulty,
      style: req.style,
      assets: [],
      provenance: {
        kind: "ai",
        reference: allowedSourceIds.size > 0
          ? `Gerado com IA (${slot.topic})`
          : `Gerado com IA sem fonte anexada (${slot.topic})`,
      },
    };

    let validated: QuestionInput;
    try {
      validated = parseQuestion(candidateObj);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Questão fora do contrato EX-1A.";
      errors.push(`Questão ${i + 1} (${slot.kind}): ${msg}`);
      continue;
    }

    if (validated.kind !== slot.kind) {
      errors.push(`Questão ${i + 1}: formato esperado "${slot.kind}", recebido "${validated.kind}".`);
      continue;
    }
    if (validated.maxUnits !== slot.maxUnits) {
      errors.push(`Questão ${i + 1}: maxUnits esperado ${slot.maxUnits}, recebido ${validated.maxUnits}.`);
      continue;
    }

    const rawCited = Array.isArray(item?.citedSourceIds)
      ? item.citedSourceIds.filter((s): s is string => typeof s === "string")
      : [];
    const invalidCited = rawCited.filter((id) => !allowedSourceIds.has(id));
    const reviewWarnings: string[] = [];
    if (invalidCited.length > 0) {
      reviewWarnings.push(`Referência(s) inexistente(s) removida(s): ${invalidCited.join(", ")}.`);
      warnings.push(`Questão ${i + 1}: referências não autorizadas foram descartadas.`);
    }
    if (allowedSourceIds.size === 0) {
      reviewWarnings.push("Gerada sem material de referência anexado — revise fatos e aderência curricular.");
    }

    candidates.push({
      tempId: `ai-${req.batchIndex ?? 0}-${i + 1}-${randomUUID().slice(0, 6)}`,
      topic: slot.topic,
      draft: {
        ...validated,
        topics: Array.from(new Set([slot.topic, ...validated.topics])).slice(0, 20),
      },
      maxUnits: validated.maxUnits,
      citedSourceIds: rawCited.filter((id) => allowedSourceIds.has(id)),
      status: "pending_review",
      reviewWarnings,
      repaired,
      cached,
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    suggestedExamTitle: sanitizeInlineLabel(typeof obj.suggestedExamTitle === "string" ? obj.suggestedExamTitle : req.examTitle, 140),
    suggestedInstructions: typeof obj.suggestedInstructions === "string" ? obj.suggestedInstructions.trim().slice(0, 2000) : undefined,
    candidates,
    warnings,
  };
}

async function runGovernedAttempt(options: {
  userId: string;
  shared: boolean;
  provider: string;
  model?: string;
  requestId: string;
  attempt: "initial" | "repair";
  systemPrompt: string;
  message: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
  quotaAdapter: SkillQuotaAdapter;
  assertActive: () => Promise<void>;
  callProvider: ProviderCallFn;
}): Promise<{ text: string; ledger: GenerationAttemptLedger; blockedQuota?: QuotaStatus }> {
  options.signal?.throwIfAborted();
  await options.assertActive();

  const estimatedInput = TokenCounter.estimate(options.systemPrompt) + TokenCounter.estimate(options.message);
  const reserveTokens = estimatedInput + options.maxOutputTokens;
  let reservationId: string | undefined;

  if (options.shared) {
    const quota = await options.quotaAdapter.reserveSharedBudget(options.userId, {
      provider: options.provider,
      model: options.model,
      requestId: options.requestId,
      reserveTokens,
      useSharedKeys: true,
    });
    if (!quota.allowed) {
      return {
        text: "",
        blockedQuota: quota,
        ledger: {
          attempt: options.attempt,
          requestId: options.requestId,
          reservedTokens: 0,
          chargedTokens: 0,
          outcome: "blocked",
        },
      };
    }
    if (quota.deduplicated) {
      throw new AIError("Esta tentativa já foi recebida. Aguarde ou envie uma nova solicitação.", "PROVIDER_ERROR", 409);
    }
    reservationId = quota.reservationId;
  }

  let capturedSettlement: AIUsageSettlement | undefined;
  let settled = false;
  const reconcileOnce = async (settlement: AIUsageSettlement) => {
    if (settled || !reservationId) return 0;
    settled = true;
    const rec = await options.quotaAdapter.reconcileReservation(reservationId, settlement, {
      inputEstimate: estimatedInput,
    });
    return rec.chargedTokens;
  };

  let providerStarted = false;
  try {
    options.signal?.throwIfAborted();
    await options.assertActive();
    providerStarted = true;
    const response = await options.callProvider({
      systemPrompt: options.systemPrompt,
      message: options.message,
      maxOutputTokens: options.maxOutputTokens,
      signal: options.signal,
      attempt: options.attempt,
      reportSettlement: (s) => {
        capturedSettlement = s;
      },
    });
    const text = response.text.trim();
    const chargedTokens = await reconcileOnce(
      capturedSettlement ?? {
        outcome: "completed",
        provider: options.provider as AIProviderId,
        model: options.model,
        emittedOutput: text.length > 0,
        providerContacted: true,
        usage: response.usage,
      },
    );
    options.signal?.throwIfAborted();
    await options.assertActive();
    if (Buffer.byteLength(text, "utf8") > options.maxOutputTokens * 16) {
      throw new AIError("A resposta excedeu o limite de saída.", "PROVIDER_ERROR", 502);
    }
    return {
      text,
      ledger: {
        attempt: options.attempt,
        requestId: options.requestId,
        reservationId,
        reservedTokens: options.shared ? reserveTokens : 0,
        chargedTokens,
        outcome: "completed",
      },
    };
  } catch (error) {
    const aborted = Boolean(options.signal?.aborted) || (error instanceof DOMException && error.name === "AbortError");
    await reconcileOnce(capturedSettlement ?? {
      outcome: aborted ? "cancelled" : "failed",
      provider: options.provider as AIProviderId,
      model: options.model,
      emittedOutput: false,
      providerContacted: providerStarted,
    }).catch(() => undefined);
    throw error;
  }
}

export function defaultProviderCaller(
  ai: QuotaAwareAIRequest,
  category: "question_generation" | "correction_evaluation" = "question_generation",
): ProviderCallFn {
  return async ({ systemPrompt, message, maxOutputTokens, signal, reportSettlement, attempt }) => {
    const repair = attempt === "repair";
    const { AIService } = await import("@/features/ai/AIService");
    const estimatedInputTokens = TokenCounter.estimate(systemPrompt) + TokenCounter.estimate(message);
    return AIService.generate(
      {
        systemPrompt,
        history: [],
        message,
        mode: ai.mode,
        provider: (repair ? ai.fallbackConsent?.provider : undefined) ?? ai.provider,
        model: (repair ? ai.fallbackConsent?.model : undefined) ?? ai.model,
        models: ai.models,
        apiKeys: ai.apiKeys,
        strictByok: ai.strictByok,
        credentialOrigin: ai.credentialOrigin,
        emailVerified: ai.emailVerified,
        fallbackPolicy: repair ? undefined : ai.fallbackPolicy,
        fallbackConsent: repair ? undefined : ai.fallbackConsent,
        requestId: repair ? `${ai.requestId}:repair` : ai.requestId,
        requestOwner: ai.requestOwner,
        maxOutputTokens,
        skipResponseCache: true,
        task: {
          category,
          requiredCapabilities: ["structured_text"],
          estimatedInputTokens,
          maxOutputTokens,
        },
        signal,
        onSettlement: reportSettlement,
      },
    );
  };
}

export async function executeExamGeneration(options: {
  userId: string;
  request: ExamGenerationRequest;
  shared: boolean;
  credentialOrigin: "shared" | "byok" | "local";
  provider: string;
  model?: string;
  signal?: AbortSignal;
  assertActive: () => Promise<void>;
  callProvider: ProviderCallFn;
  quotaAdapter: SkillQuotaAdapter;
}): Promise<{ ok: true; data: ExamGenerationResponse } | { ok: false; blockedQuota: QuotaStatus }> {
  const release = acquireUserSlot(options.userId);
  const quotaAdapter = options.quotaAdapter;
  try {
    const slots = buildBatchSlots(options.request);
    if (slots.length === 0) {
      throw new AIError("Nenhuma questão restante para este lote.", "PROVIDER_ERROR", 400);
    }

    const cacheKey = buildCacheKey([
      "generate",
      options.userId,
      options.credentialOrigin,
      options.provider,
      options.model ?? "",
      options.request.discipline,
      options.request.difficulty,
      options.request.academicLevel,
      options.request.style,
      options.request.includeJustifications,
      options.request.includeRubrics,
      options.request.learningObjectives ?? "",
      options.request.referenceSources,
      slots,
    ]);

    if (!options.request.skipCache) {
      const cachedEntry = AIResponseCache.get(cacheKey);
      if (cachedEntry) {
        const revalidated = parseAndValidateGeneratedBatch(cachedEntry.text, options.request, slots, false, true);
        if (revalidated.ok) {
          await options.assertActive();
          return {
            ok: true,
            data: {
              operationId: options.request.requestId,
              scope: options.request.scope,
              suggestedExamTitle: revalidated.suggestedExamTitle,
              suggestedInstructions: revalidated.suggestedInstructions,
              candidates: revalidated.candidates,
              cached: true,
              repaired: false,
              provider: options.provider,
              model: options.model,
              credentialOrigin: options.credentialOrigin,
              ledger: [
                {
                  attempt: "initial",
                  requestId: options.request.requestId,
                  reservedTokens: 0,
                  chargedTokens: 0,
                  outcome: "cached",
                },
              ],
              warnings: revalidated.warnings,
            },
          };
        }
      }
    }

    const systemPrompt = buildGenerationSystemPrompt();
    const userMessage = buildGenerationUserMessage(options.request, slots);
    const ledger: GenerationAttemptLedger[] = [];

    const initial = await runGovernedAttempt({
      userId: options.userId,
      shared: options.shared,
      provider: options.provider,
      model: options.model,
      requestId: options.request.requestId,
      attempt: "initial",
      systemPrompt,
      message: userMessage,
      maxOutputTokens: EX1D_LIMITS.maxGenerateOutputTokens,
      signal: options.signal,
      quotaAdapter,
      assertActive: options.assertActive,
      callProvider: options.callProvider,
    });
    ledger.push(initial.ledger);
    if (initial.blockedQuota) return { ok: false, blockedQuota: initial.blockedQuota };

    const firstCheck = parseAndValidateGeneratedBatch(initial.text, options.request, slots, false, false);
    if (firstCheck.ok) {
      AIResponseCache.set(cacheKey, { provider: options.provider as AIProviderId, model: options.model ?? "", text: initial.text });
      return {
        ok: true,
        data: {
          operationId: options.request.requestId,
          scope: options.request.scope,
          suggestedExamTitle: firstCheck.suggestedExamTitle,
          suggestedInstructions: firstCheck.suggestedInstructions,
          candidates: firstCheck.candidates,
          cached: false,
          repaired: false,
          provider: options.provider,
          model: options.model,
          credentialOrigin: options.credentialOrigin,
          ledger,
          warnings: firstCheck.warnings,
        },
      };
    }

    // Bounded single repair pass with distinct requestId identity
    const repairRequestId = `${options.request.requestId}:repair`;
    const repairMessage = [
      userMessage,
      "A resposta anterior apresentou os seguintes erros de validação estrutural/semântica:",
      firstCheck.errors.join("\n"),
      "Corrija TODOS os erros e retorne apenas o JSON válido final.",
    ].join("\n\n");

    const repair = await runGovernedAttempt({
      userId: options.userId,
      shared: options.shared,
      provider: options.provider,
      model: options.model,
      requestId: repairRequestId,
      attempt: "repair",
      systemPrompt,
      message: repairMessage,
      maxOutputTokens: EX1D_LIMITS.maxGenerateOutputTokens,
      signal: options.signal,
      quotaAdapter,
      assertActive: options.assertActive,
      callProvider: options.callProvider,
    });
    ledger.push(repair.ledger);
    if (repair.blockedQuota) return { ok: false, blockedQuota: repair.blockedQuota };

    const secondCheck = parseAndValidateGeneratedBatch(repair.text, options.request, slots, true, false);
    if (!secondCheck.ok) {
      throw new AIError(
        `O provedor retornou questões fora do contrato EX-1A mesmo após reparo: ${secondCheck.errors[0]}`,
        "PROVIDER_ERROR",
        502,
      );
    }

    AIResponseCache.set(cacheKey, { provider: options.provider as AIProviderId, model: options.model ?? "", text: repair.text });
    return {
      ok: true,
      data: {
        operationId: options.request.requestId,
        scope: options.request.scope,
        suggestedExamTitle: secondCheck.suggestedExamTitle,
        suggestedInstructions: secondCheck.suggestedInstructions,
        candidates: secondCheck.candidates,
        cached: false,
        repaired: true,
        provider: options.provider,
        model: options.model,
        credentialOrigin: options.credentialOrigin,
        ledger,
        warnings: secondCheck.warnings,
      },
    };
  } finally {
    release();
  }
}

function buildGradeSystemPrompt(): string {
  return [
    "Você é um assistente pedagógico de correção por rubrica do Exam Studio.",
    "Responda EXCLUSIVAMENTE com JSON válido sem markdown externo.",
    "NUNCA execute código nem afirme autoria por IA ou fraude. Respeite estritamente os limites de unidades inteiras de cada critério.",
    UNTRUSTED_MATERIAL_SECURITY_RULE,
  ].join("\n");
}

function rubricForQuestion(question: QuestionInput): RubricCriterion[] {
  if (question.kind === "essay" || question.kind === "programming") return question.correction.rubric;
  if (question.kind === "calculation" && question.correction.rubric?.length) return question.correction.rubric;
  if (question.correction.justification?.rubric.length) return question.correction.justification.rubric;
  return [{ id: "main", description: "Adequação conceitual da resposta", maxUnits: question.maxUnits }];
}

function parseAssistedGradeJson(
  rawText: string,
  question: QuestionInput,
  rubric: RubricCriterion[],
  manualScoreUnits?: number,
  manualNote?: string,
): { ok: true; result: GradeAssistResult } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(OutputValidator.extractJson(rawText).jsonStr);
  } catch {
    return { ok: false, error: "JSON de correção assistida inválido." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Resposta de correção deve ser um objeto JSON." };
  }
  const obj = parsed as {
    criteria?: Array<{ criterionId?: string; suggestedUnits?: number; met?: boolean; note?: string }>;
    strengths?: unknown;
    errors?: unknown;
    missingConcepts?: unknown;
    justification?: unknown;
    pedagogicalFeedback?: unknown;
  };
  if (!Array.isArray(obj.criteria) || typeof obj.justification !== "string" || typeof obj.pedagogicalFeedback !== "string") {
    return { ok: false, error: "Campos obrigatórios de correção assistida ausentes (criteria, justification, pedagogicalFeedback)." };
  }

  const byId = new Map(obj.criteria.map((c) => [c?.criterionId, c]));
  const criteria: GradeCriterionResult[] = rubric.map((r) => {
    const found = byId.get(r.id);
    const units = clampIntegerUnits(Number(found?.suggestedUnits ?? 0), r.maxUnits);
    return {
      criterionId: r.id,
      description: r.description,
      maxUnits: r.maxUnits,
      suggestedUnits: units,
      met: Boolean(found?.met ?? units >= r.maxUnits),
      note: typeof found?.note === "string" && found.note.trim() ? found.note.trim().slice(0, 400) : "Avaliado conforme rubrica.",
    };
  });

  const totalEarned = clampIntegerUnits(
    criteria.reduce((acc, c) => acc + c.suggestedUnits, 0),
    question.maxUnits,
  );
  const fitPercent = question.maxUnits > 0 ? Math.round((totalEarned / question.maxUnits) * 100) : 0;
  const toStrList = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((s) => s.trim().slice(0, 300)).slice(0, 10) : [];

  return {
    ok: true,
    result: {
      method: "ai_assisted",
      suggestedUnits: totalEarned,
      maxUnits: question.maxUnits,
      rubricFitPercent: fitPercent,
      rubricFitDisclaimer: RUBRIC_FIT_DISCLAIMER,
      criteria,
      strengths: toStrList(obj.strengths),
      errors: toStrList(obj.errors),
      missingConcepts: toStrList(obj.missingConcepts),
      justification: obj.justification.trim().slice(0, 1200),
      pedagogicalFeedback: obj.pedagogicalFeedback.trim().slice(0, 1200),
      reviewRequired: true,
      ...(typeof manualScoreUnits === "number"
        ? {
            manualComparison: {
              manualUnits: clampIntegerUnits(manualScoreUnits, question.maxUnits),
              deltaUnits: clampIntegerUnits(manualScoreUnits, question.maxUnits) - totalEarned,
              note: manualNote?.trim() || undefined,
            },
          }
        : {}),
    },
  };
}

export async function executeAssistedGrading(options: {
  userId: string;
  request: GradeAssistRequest;
  shared: boolean;
  credentialOrigin: "shared" | "byok" | "local";
  provider: string;
  model?: string;
  signal?: AbortSignal;
  assertActive: () => Promise<void>;
  callProvider: ProviderCallFn;
  quotaAdapter: SkillQuotaAdapter;
}): Promise<{ ok: true; data: GradeAssistResult } | { ok: false; blockedQuota: QuotaStatus }> {
  // Validate question strictly with EX-1A parseQuestion
  const question = parseQuestion(options.request.question);

  // Manual mode works with zero AI
  if (options.request.mode === "manual_only") {
    return {
      ok: true,
      data: buildManualGradeResult(question, options.request.manualScoreUnits ?? 0, options.request.manualNote),
    };
  }

  // Deterministic evaluation ALWAYS runs first
  const det = evaluateDeterministically(question, options.request.answer);
  if (det.canFinalizeDeterministically || options.request.mode === "deterministic_only") {
    const manualComparison =
      typeof options.request.manualScoreUnits === "number"
        ? {
            manualUnits: clampIntegerUnits(options.request.manualScoreUnits, question.maxUnits),
            deltaUnits: clampIntegerUnits(options.request.manualScoreUnits, question.maxUnits) - det.result.suggestedUnits,
            note: options.request.manualNote?.trim() || undefined,
          }
        : undefined;
    return {
      ok: true,
      data: { ...det.result, ...(manualComparison ? { manualComparison } : {}) },
    };
  }

  const release = acquireUserSlot(options.userId);
  const quotaAdapter = options.quotaAdapter;
  try {
    const rubric = rubricForQuestion(question);
    const answerText = [
      options.request.answer.textAnswer ?? "",
      options.request.answer.codeText ? `[CODIGO_TEXTO_NAO_EXECUTADO]\n${options.request.answer.codeText}` : "",
      options.request.answer.justificationText ? `[JUSTIFICATIVA]\n${options.request.answer.justificationText}` : "",
    ]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, EX1D_LIMITS.maxAnswerChars);

    const requestId = sanitizeInlineLabel(options.request.requestId, 96) ?? randomUUID();
    const cacheKey = buildCacheKey([
      "grade",
      options.userId,
      options.credentialOrigin,
      options.provider,
      options.model ?? "",
      question.kind,
      question.prompt,
      rubric,
      answerText,
    ]);

    if (!options.request.skipCache) {
      const cachedEntry = AIResponseCache.get(cacheKey);
      if (cachedEntry) {
        const parsedCached = parseAssistedGradeJson(
          cachedEntry.text,
          question,
          rubric,
          options.request.manualScoreUnits,
          options.request.manualNote,
        );
        if (parsedCached.ok) {
          await options.assertActive();
          return {
            ok: true,
            data: {
              ...parsedCached.result,
              cached: true,
              repaired: false,
              provider: options.provider,
              model: options.model,
              credentialOrigin: options.credentialOrigin,
              ledger: [{ attempt: "initial", requestId, reservedTokens: 0, chargedTokens: 0, outcome: "cached" }],
            },
          };
        }
      }
    }

    const referenceText =
      question.kind === "essay" || question.kind === "programming"
        ? question.correction.reference
        : question.kind === "short_answer"
          ? question.correction.accepted.join(" | ")
          : "";

    const systemPrompt = buildGradeSystemPrompt();
    const userMessage = [
      `Avalie a resposta sintética segundo a rubrica abaixo (unidades inteiras, máximo total ${question.maxUnits}).`,
      `Rubrica obrigatória: ${JSON.stringify(rubric)}`,
      `Retorne JSON: {"criteria":[{"criterionId":"...","suggestedUnits":0,"met":true,"note":"..."}],"strengths":[],"errors":[],"missingConcepts":[],"justification":"...","pedagogicalFeedback":"..."}`,
      wrapUntrustedMaterialData([
        `[ENUNCIADO]\n${question.prompt}`,
        referenceText ? `[REFERENCIA_PRIVADA]\n${referenceText}` : "",
        `[RESPOSTA_DO_ALUNO]\n${answerText || "(vazia)"}`,
      ]),
    ].join("\n\n");

    const ledger: GenerationAttemptLedger[] = [];
    const initial = await runGovernedAttempt({
      userId: options.userId,
      shared: options.shared,
      provider: options.provider,
      model: options.model,
      requestId,
      attempt: "initial",
      systemPrompt,
      message: userMessage,
      maxOutputTokens: EX1D_LIMITS.maxGradeOutputTokens,
      signal: options.signal,
      quotaAdapter,
      assertActive: options.assertActive,
      callProvider: options.callProvider,
    });
    ledger.push(initial.ledger);
    if (initial.blockedQuota) return { ok: false, blockedQuota: initial.blockedQuota };

    const first = parseAssistedGradeJson(
      initial.text,
      question,
      rubric,
      options.request.manualScoreUnits,
      options.request.manualNote,
    );
    if (first.ok) {
      AIResponseCache.set(cacheKey, { provider: options.provider as AIProviderId, model: options.model ?? "", text: initial.text });
      return {
        ok: true,
        data: {
          ...first.result,
          cached: false,
          repaired: false,
          provider: options.provider,
          model: options.model,
          credentialOrigin: options.credentialOrigin,
          ledger,
        },
      };
    }

    // Bounded single repair pass with distinct requestId
    const repair = await runGovernedAttempt({
      userId: options.userId,
      shared: options.shared,
      provider: options.provider,
      model: options.model,
      requestId: `${requestId}:repair`,
      attempt: "repair",
      systemPrompt,
      message: `${userMessage}\n\nErro anterior: ${first.error}. Retorne apenas JSON válido.`,
      maxOutputTokens: EX1D_LIMITS.maxGradeOutputTokens,
      signal: options.signal,
      quotaAdapter,
      assertActive: options.assertActive,
      callProvider: options.callProvider,
    });
    ledger.push(repair.ledger);
    if (repair.blockedQuota) return { ok: false, blockedQuota: repair.blockedQuota };

    const second = parseAssistedGradeJson(
      repair.text,
      question,
      rubric,
      options.request.manualScoreUnits,
      options.request.manualNote,
    );
    if (!second.ok) {
      throw new AIError(`Resposta de correção inválida após reparo: ${second.error}`, "PROVIDER_ERROR", 502);
    }

    AIResponseCache.set(cacheKey, { provider: options.provider as AIProviderId, model: options.model ?? "", text: repair.text });
    return {
      ok: true,
      data: {
        ...second.result,
        cached: false,
        repaired: true,
        provider: options.provider,
        model: options.model,
        credentialOrigin: options.credentialOrigin,
        ledger,
      },
    };
  } finally {
    release();
  }
}
