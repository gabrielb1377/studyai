/**
 * EX-1D.1: Contratos compartilhados para Geração Inteligente de Provas,
 * Correção Determinística/Assistida e Revisão Humana no Exam Studio.
 *
 * Reutiliza integralmente os 10 formatos canônicos de EX-1A (`contracts.ts` e `authoring.ts`)
 * e a infraestrutura do Intelligence Engine sem criar segundo motor de IA ou alterar
 * o catálogo de 33 skills e 10 ferramentas.
 */

import type { AIFallbackConsent, AIProviderId } from "@/features/ai/AIProvider";
import type { Difficulty, ExamStyle, QuestionKind } from "../contracts";
import type { QuestionInput, RubricCriterion } from "../authoring";

export const academicLevels = [
  "school",
  "enem",
  "college",
  "competition",
  "custom",
] as const;

export type AcademicLevel = (typeof academicLevels)[number];

export const academicLevelLabels: Record<AcademicLevel, string> = {
  school: "Ensino Escolar",
  enem: "ENEM / Vestibular",
  college: "Ensino Superior",
  competition: "Concurso Público",
  custom: "Personalizado",
};

export const generationScopes = [
  "single_question",
  "question_set",
  "full_exam",
] as const;

export type GenerationScope = (typeof generationScopes)[number];

export const EX1D_LIMITS = {
  maxBatchSize: 5,
  maxTotalQuestions: 20,
  maxTopics: 10,
  maxReferenceSources: 6,
  maxReferenceCharsPerSource: 4_000,
  maxTotalReferenceChars: 16_000,
  maxObjectivesChars: 1_500,
  maxAnswerChars: 8_000,
  maxGenerateOutputTokens: 2_600,
  maxGradeOutputTokens: 1_200,
  maxConcurrentOpsPerUser: 2,
  cacheTtlMs: 10 * 60 * 1000,
} as const;

export const RUBRIC_FIT_DISCLAIMER =
  "Percentual indicativo de aderência à rubrica — não representa certeza estatística e exige revisão humana.";

export const ESTIMATE_DISCLAIMER =
  "Estimativa aproximada de tokens antes da execução — não representa cobrança real nem faturamento.";

export type TopicAllocation = {
  topic: string;
  count: number;
};

export type AuthorizedReferenceSource = {
  id: string;
  title: string;
  excerpt: string;
};

export type ExamGenerationRequest = {
  requestId: string;
  scope: GenerationScope;
  discipline: string;
  topics: TopicAllocation[];
  totalCount: number;
  formats: QuestionKind[];
  difficulty: Difficulty;
  academicLevel: AcademicLevel;
  learningObjectives?: string;
  style: ExamStyle;
  totalUnits: number;
  unitsPerQuestion?: number[];
  includeJustifications: boolean;
  includeRubrics: boolean;
  referenceSources: AuthorizedReferenceSource[];
  referenceUseConfirmed?: boolean;
  examTitle?: string;
  /** Índices do lote atual (geração em lotes limitados e recuperáveis). */
  batchIndex?: number;
  batchSize?: number;
  /** Quando regenerando uma única questão, evita refazer itens já aceitos. */
  regenerateTopic?: string;
  regenerateKind?: QuestionKind;
  regenerateMaxUnits?: number;
  /** Preferências opcionais de roteamento/BYOK (chaves nunca vêm do cliente). */
  mode?: "automatic" | "manual";
  provider?: AIProviderId;
  model?: string;
  fallbackConsent?: AIFallbackConsent;
  skipCache?: boolean;
};

export type ConsumptionEstimate = {
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedTotalTokens: number;
  batchCount: number;
  questionCount: number;
  disclaimer: string;
};

export type GenerationAttemptLedger = {
  attempt: "initial" | "repair";
  requestId: string;
  reservationId?: string;
  reservedTokens: number;
  chargedTokens: number;
  outcome: "completed" | "cached" | "failed" | "cancelled" | "blocked";
};

export type GeneratedQuestionCandidate = {
  tempId: string;
  topic: string;
  /** Modelo canônico EX-1A — sempre salvo como rascunho após confirmação explícita. */
  draft: QuestionInput;
  maxUnits: number;
  citedSourceIds: string[];
  status: "pending_review" | "accepted" | "rejected";
  reviewWarnings: string[];
  repaired: boolean;
  cached: boolean;
};

export type ExamGenerationResponse = {
  operationId: string;
  scope: GenerationScope;
  suggestedExamTitle?: string;
  suggestedInstructions?: string;
  candidates: GeneratedQuestionCandidate[];
  cached: boolean;
  repaired: boolean;
  provider: string;
  model?: string;
  credentialOrigin: "shared" | "byok" | "local";
  ledger: GenerationAttemptLedger[];
  warnings: string[];
};

export type SyntheticAnswerPayload = {
  selectedOptionId?: string;
  selectedOptionIds?: string[];
  booleanValue?: boolean;
  pairs?: Array<{ leftId: string; rightId: string }>;
  order?: string[];
  blankAnswers?: Record<string, string>;
  textAnswer?: string;
  numericValue?: number;
  unit?: string;
  codeText?: string;
  justificationText?: string;
};

export type GradeAssistMode = "auto" | "deterministic_only" | "manual_only";

export type GradeAssistRequest = {
  requestId?: string;
  question: QuestionInput;
  answer: SyntheticAnswerPayload;
  mode: GradeAssistMode;
  manualScoreUnits?: number;
  manualNote?: string;
  provider?: AIProviderId;
  model?: string;
  providerMode?: "automatic" | "manual";
  fallbackConsent?: AIFallbackConsent;
  skipCache?: boolean;
};

export type GradeCriterionResult = {
  criterionId: string;
  description: string;
  maxUnits: number;
  suggestedUnits: number;
  met: boolean;
  note: string;
};

export type GradeAssistResult = {
  method: "deterministic" | "ai_assisted" | "manual";
  suggestedUnits: number;
  maxUnits: number;
  /** Percentual de aderência à rubrica (0..100) — NÃO é certeza estatística. */
  rubricFitPercent: number;
  rubricFitDisclaimer: string;
  criteria: GradeCriterionResult[];
  strengths: string[];
  errors: string[];
  missingConcepts: string[];
  justification: string;
  pedagogicalFeedback: string;
  reviewRequired: boolean;
  cached?: boolean;
  repaired?: boolean;
  provider?: string;
  model?: string;
  credentialOrigin?: "shared" | "byok" | "local";
  ledger?: GenerationAttemptLedger[];
  manualComparison?: {
    manualUnits: number;
    deltaUnits: number;
    note?: string;
  };
};

export type RubricSuggestion = {
  criteria: RubricCriterion[];
  totalUnits: number;
  rationale: string;
};

/**
 * Estima consumo de tokens antes de operações maiores (somente estimativa, não cobrança real).
 */
export function estimateExamGenerationConsumption(
  input: Pick<ExamGenerationRequest, "totalCount" | "referenceSources" | "includeJustifications" | "includeRubrics" | "batchSize">,
): ConsumptionEstimate {
  const count = Math.max(1, Math.min(EX1D_LIMITS.maxTotalQuestions, Math.round(input.totalCount || 1)));
  const batchSize = Math.max(1, Math.min(EX1D_LIMITS.maxBatchSize, Math.round(input.batchSize || EX1D_LIMITS.maxBatchSize)));
  const batchCount = Math.ceil(count / batchSize);
  const sourceChars = input.referenceSources.reduce((acc, s) => acc + Math.min(s.excerpt.length, EX1D_LIMITS.maxReferenceCharsPerSource), 0);
  const basePromptTokens = 420 + Math.ceil(sourceChars / 4);
  const perQuestionOutput = 220 + (input.includeJustifications ? 70 : 0) + (input.includeRubrics ? 90 : 0);
  const estimatedInputTokens = basePromptTokens * batchCount;
  const estimatedOutputTokens = perQuestionOutput * count;
  return {
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedTotalTokens: estimatedInputTokens + estimatedOutputTokens,
    batchCount,
    questionCount: count,
    disclaimer: ESTIMATE_DISCLAIMER,
  };
}
