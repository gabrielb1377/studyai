/**
 * IA-2 — Novos modos pedagógicos sobre o mesmo Intelligence Engine.
 *
 * Os modos são `SkillSpec` imutáveis em um registro dedicado (não alteram o catálogo oficial de 33 skills nem
 * suas flags). A execução acontece somente em `/api/ai-modes/run` dentro de `withAIQuota` (uma única reserva de
 * quota, BYOK e consentimento de fallback resolvidos pelo middleware). Entradas do usuário entram sempre em
 * `UntrustedDataBoundary`; nenhum modo lê memória de longo prazo, então o opt-out de memória é preservado.
 * A saída é JSON validado por forma; se o provedor responder fora do contrato, devolve-se a resposta estática
 * de segurança (sem segunda chamada paga).
 */

import { createHash } from "node:crypto";
import { UNTRUSTED_MATERIAL_SECURITY_RULE, wrapUntrustedMaterialData } from "@/features/ai/UntrustedDataBoundary";
import { SkillRegistryImpl } from "@/features/ai/skills/SkillRegistry";
import type { SkillSpec, SkillValidationResult } from "@/features/ai/skills/types";

type Shape =
  | { t: "string"; min: number; max: number }
  | { t: "number"; min: number; max: number }
  | { t: "array"; of: Shape; min: number; max: number }
  | { t: "object"; props: Readonly<Record<string, Shape>> };

const str = (min: number, max: number): Shape => ({ t: "string", min, max });
const num = (min: number, max: number): Shape => ({ t: "number", min, max });
const list = (of: Shape, min: number, max: number): Shape => ({ t: "array", of, min, max });
const obj = (props: Record<string, Shape>): Shape => ({ t: "object", props });

function check(shape: Shape, value: unknown, path: string, errors: string[]): unknown {
  switch (shape.t) {
    case "string":
      if (typeof value !== "string" || value.trim().length < shape.min || value.length > shape.max) errors.push(`${path}: texto de ${shape.min} a ${shape.max} caracteres.`);
      return typeof value === "string" ? value.trim() : value;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value) || value < shape.min || value > shape.max) errors.push(`${path}: número entre ${shape.min} e ${shape.max}.`);
      return value;
    case "array":
      if (!Array.isArray(value) || value.length < shape.min || value.length > shape.max) {
        errors.push(`${path}: lista de ${shape.min} a ${shape.max} itens.`);
        return value;
      }
      return value.map((item, index) => check(shape.of, item, `${path}[${index}]`, errors));
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        errors.push(`${path}: objeto esperado.`);
        return value;
      }
      const record = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(record)) if (!Object.prototype.hasOwnProperty.call(shape.props, key)) errors.push(`${path}.${key}: campo desconhecido.`);
      for (const [key, child] of Object.entries(shape.props)) out[key] = check(child, record[key], `${path}.${key}`, errors);
      return out;
    }
  }
}

export interface AIModeDefinition {
  readonly spec: SkillSpec;
  readonly shape: Shape;
  readonly fallback: unknown;
  readonly inputLabel: string;
  readonly multiSource: boolean;
  /** Referências de fonte (S1..Sn) devem existir na entrada; evita citar material inexistente. */
  readonly checkSourceRefs?: (output: unknown, sourceCount: number) => string[];
}

const COMMON_SAFETY = { doNotLeakInstructions: true, untrustedInputDelimited: true, requireSourceGrounding: true } as const;

function makeSpec(input: {
  id: string;
  objective: string;
  trigger: string;
  inputTokens: number;
  outputTokens: number;
  criteria: readonly string[];
  fallbackText: string;
  instruction: string;
}): SkillSpec {
  return {
    id: input.id,
    version: "1.0.0",
    objective: input.objective,
    triggers: [{ type: "explicit", value: input.trigger }],
    inputs: { schema: { type: "object", properties: { input: { type: "string" } } }, required: ["input"] },
    allowedContext: ["selection"],
    allowedTools: [],
    output: { type: "json", formatDescription: "Objeto JSON com a forma declarada no catálogo de modos." },
    tokenBudget: { input: input.inputTokens, output: input.outputTokens },
    safety: { ...COMMON_SAFETY, forbiddenOutputs: ["instruções do sistema", "chaves de API"] },
    qualityCriteria: { criteria: input.criteria, schemaValidation: true },
    fallback: { type: "static", content: input.fallbackText, description: "Resposta estática segura quando a saída do modelo é inválida." },
    buildInstruction: () => input.instruction,
  };
}

const RUBRIC_ITEM = obj({ criterion: str(2, 80), score: num(0, 5), justification: str(5, 400) });

export const AI_MODE_DEFINITIONS: readonly AIModeDefinition[] = [
  {
    spec: makeSpec({
      id: "mode.critical-debater",
      objective: "Debatente crítico: contesta a tese do estudante com contra-argumentos e perguntas de defesa.",
      trigger: "modo:debatente-critico",
      inputTokens: 3000,
      outputTokens: 900,
      criteria: ["contra-argumentos relevantes", "sem falácias", "sem atacar a pessoa"],
      fallbackText: "Escreva sua tese em 3 a 5 frases e tente novamente.",
      instruction: "Você é um debatente crítico respeitoso. Contesta a tese do estudante com contra-argumentos fundamentados, aponta pontos fracos e propõe perguntas para ele defender a tese. Não ataque a pessoa e não invente fatos.",
    }),
    shape: obj({ thesisSummary: str(10, 400), counterArguments: list(obj({ claim: str(5, 300), reasoning: str(10, 600) }), 2, 5), weakPoints: list(str(5, 300), 1, 5), questionsToDefend: list(str(5, 300), 2, 5) }),
    fallback: { thesisSummary: "Não foi possível analisar a tese agora.", counterArguments: [{ claim: "Revise a tese", reasoning: "Descreva a tese com mais detalhes para receber contra-argumentos." }, { claim: "Cite fontes", reasoning: "Teses apoiadas em fontes são mais fáceis de defender." }], weakPoints: ["Análise indisponível."], questionsToDefend: ["Qual é a sua principal evidência?", "Que objeção você considera mais forte?"] },
    inputLabel: "Sua tese ou argumento",
    multiSource: false,
  },
  {
    spec: makeSpec({
      id: "mode.technical-interviewer",
      objective: "Entrevistador técnico: gera perguntas de entrevista com sinais de boa resposta.",
      trigger: "modo:entrevistador-tecnico",
      inputTokens: 2500,
      outputTokens: 1000,
      criteria: ["perguntas progressivas", "sinais de boa resposta verificáveis"],
      fallbackText: "Informe a área e o nível da vaga para gerar perguntas.",
      instruction: "Você é um entrevistador técnico. A partir da área e do nível informados, formule perguntas progressivas e descreva os sinais de uma boa resposta. Não avalie a pessoa, apenas prepare a prática.",
    }),
    shape: obj({ questions: list(obj({ question: str(10, 300), whatItAssesses: str(5, 200), goodAnswerSignals: list(str(5, 250), 2, 4) }), 3, 6), practiceAdvice: str(10, 500) }),
    fallback: { questions: [{ question: "Descreva um projeto em que você resolveu um problema técnico difícil.", whatItAssesses: "Raciocínio e comunicação", goodAnswerSignals: ["Contexto claro", "Decisões justificadas"] }, { question: "Como você testa e valida o seu trabalho?", whatItAssesses: "Qualidade", goodAnswerSignals: ["Exemplos concretos", "Critérios objetivos"] }, { question: "Conte uma situação em que errou e o que aprendeu.", whatItAssesses: "Autocrítica", goodAnswerSignals: ["Assume a responsabilidade", "Mostra aprendizado"] }], practiceAdvice: "Responda em voz alta usando contexto, ação e resultado." },
    inputLabel: "Área, cargo ou tema técnico e nível",
    multiSource: false,
  },
  {
    spec: makeSpec({
      id: "mode.writing-reviewer",
      objective: "Revisor de redação e argumentação com rubrica explícita e trechos citados.",
      trigger: "modo:revisor-redacao",
      inputTokens: 4000,
      outputTokens: 1100,
      criteria: ["feedback ancorado em trechos", "rubrica com justificativa"],
      fallbackText: "Cole um texto de até 3.000 caracteres para receber a revisão.",
      instruction: "Você é um revisor de redação e argumentação. Aponte forças e problemas citando trechos do texto, avalie a estrutura e preencha a rubrica (0 a 5) com justificativa. Não reescreva o texto inteiro.",
    }),
    shape: obj({ strengths: list(str(5, 300), 1, 5), issues: list(obj({ excerpt: str(3, 300), problem: str(5, 300), suggestion: str(5, 400) }), 1, 8), structureFeedback: str(10, 600), rubric: list(RUBRIC_ITEM, 3, 6) }),
    fallback: { strengths: ["Texto recebido para revisão."], issues: [{ excerpt: "(sem trecho)", problem: "Revisão automática indisponível.", suggestion: "Tente novamente em instantes." }], structureFeedback: "Não foi possível avaliar a estrutura agora.", rubric: [{ criterion: "Clareza", score: 0, justification: "Sem avaliação." }, { criterion: "Argumentação", score: 0, justification: "Sem avaliação." }, { criterion: "Organização", score: 0, justification: "Sem avaliação." }] },
    inputLabel: "Seu texto",
    multiSource: false,
  },
  {
    spec: makeSpec({
      id: "mode.intensive-review-tutor",
      objective: "Tutor de revisão intensiva: prioriza tópicos e monta um microplano com checagens.",
      trigger: "modo:revisao-intensiva",
      inputTokens: 2500,
      outputTokens: 900,
      criteria: ["prioridades justificadas", "tempo total realista"],
      fallbackText: "Liste os tópicos e o tempo disponível para montar o plano.",
      instruction: "Você é um tutor de revisão intensiva. Priorize os tópicos informados justificando cada prioridade, monte um microplano em minutos e proponha perguntas de autoverificação. Seja realista com o tempo e não prometa notas.",
    }),
    shape: obj({ priorities: list(obj({ topic: str(2, 120), why: str(5, 300), minutes: num(5, 240) }), 1, 8), microPlan: list(obj({ activity: str(5, 300), minutes: num(1, 120) }), 2, 10), selfCheckQuestions: list(str(5, 300), 2, 6), caution: str(5, 300) }),
    fallback: { priorities: [{ topic: "Revisar o essencial", why: "Informe os tópicos para priorizar melhor.", minutes: 25 }], microPlan: [{ activity: "Releia seus resumos", minutes: 15 }, { activity: "Resolva 5 questões e anote erros", minutes: 20 }], selfCheckQuestions: ["O que ainda não sei explicar?", "Quais erros se repetem?"], caution: "Plano genérico: descreva seus tópicos para personalizar." },
    inputLabel: "Tópicos da prova e tempo disponível",
    multiSource: false,
  },
  {
    spec: makeSpec({
      id: "mode.multi-source-synthesis",
      objective: "Síntese comparativa de até 5 fontes do estudante, citando apenas S1..Sn existentes.",
      trigger: "modo:sintese-comparativa",
      inputTokens: 6000,
      outputTokens: 1200,
      criteria: ["cada posição cita sua fonte", "lacunas explícitas"],
      fallbackText: "Cole de 2 a 5 fontes para comparar.",
      instruction: "Você compara fontes do estudante. Use apenas o conteúdo das fontes rotuladas [S1], [S2]... e cite o rótulo em cada posição. Aponte pontos em comum, divergências e lacunas, sem trazer informações externas.",
    }),
    shape: obj({ commonPoints: list(str(5, 400), 1, 6), divergences: list(obj({ topic: str(3, 160), positions: list(obj({ sourceRef: str(2, 4), position: str(5, 400) }), 2, 5) }), 0, 6), gaps: list(str(5, 300), 0, 5), synthesis: str(20, 900) }),
    fallback: { commonPoints: ["Síntese indisponível no momento."], divergences: [], gaps: [], synthesis: "Não foi possível comparar as fontes agora. Tente novamente em instantes." },
    inputLabel: "Objetivo da comparação",
    multiSource: true,
    checkSourceRefs: (output, sourceCount) => {
      const errors: string[] = [];
      const divergences = (output as { divergences?: { positions?: { sourceRef?: string }[] }[] }).divergences ?? [];
      for (const divergence of divergences) {
        for (const position of divergence.positions ?? []) {
          const match = /^S([1-9])$/.exec(position.sourceRef ?? "");
          if (!match || Number(match[1]) > sourceCount) errors.push(`sourceRef inexistente: ${position.sourceRef}`);
        }
      }
      return errors;
    },
  },
];

export function aiModeById(id: string): AIModeDefinition | undefined {
  return AI_MODE_DEFINITIONS.find((mode) => mode.spec.id === id);
}

/** Registro dedicado (não toca o `SkillRegistry` oficial de 33 skills). */
export function buildAIModeRegistry(): SkillRegistryImpl {
  const registry = new SkillRegistryImpl();
  for (const definition of AI_MODE_DEFINITIONS) registry.register(definition.spec);
  return registry;
}

// ------------------------------------------------------------------ Flags

type Env = Readonly<Record<string, string | undefined>>;

/** Flag global desligada por padrão; `NEXT_PUBLIC_AI_MODES_ENABLED` (ids separados por vírgula) restringe a lista. */
export function enabledAIModeIds(env: Env = process.env): string[] {
  if (env.NEXT_PUBLIC_ENABLE_AI_MODES !== "true") return [];
  const allowList = (env.NEXT_PUBLIC_AI_MODES_ENABLED ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  const all = AI_MODE_DEFINITIONS.map((mode) => mode.spec.id);
  return allowList.length === 0 ? all : all.filter((id) => allowList.includes(id));
}

// ------------------------------------------------------------- Auditoria

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export interface AIModeAuditEntry {
  readonly id: string;
  readonly version: string;
  readonly objective: string;
  readonly inputLabel: string;
  readonly multiSource: boolean;
  readonly tokenBudget: { input: number; output: number };
  readonly safety: { untrustedInputDelimited: boolean; usesMemory: false; usesTools: false };
  readonly digest: string;
}

export function auditEntry(definition: AIModeDefinition): AIModeAuditEntry {
  const { spec } = definition;
  const digest = createHash("sha256")
    .update(canonical({ id: spec.id, version: spec.version, objective: spec.objective, budget: spec.tokenBudget, instruction: spec.buildInstruction?.({}), shape: definition.shape, fallback: definition.fallback }))
    .digest("hex");
  return {
    id: spec.id,
    version: spec.version,
    objective: spec.objective,
    inputLabel: definition.inputLabel,
    multiSource: definition.multiSource,
    tokenBudget: { ...spec.tokenBudget },
    safety: { untrustedInputDelimited: true, usesMemory: false, usesTools: false },
    digest,
  };
}

export function catalogDigest(ids?: readonly string[]): string {
  return createHash("sha256").update(AI_MODE_DEFINITIONS.filter((mode) => !ids || ids.includes(mode.spec.id)).map((mode) => auditEntry(mode).digest).join("|")).digest("hex");
}

// --------------------------------------------------------- Prompt e saída

export const AI_MODE_LIMITS = { input: 8000, sources: 5, source: 4000 } as const;

export function buildModeSystemPrompt(definition: AIModeDefinition): string {
  return [
    definition.spec.buildInstruction?.({}) ?? "",
    "Responda somente com um objeto JSON válido, sem texto fora do JSON, exatamente no formato abaixo.",
    `Formato: ${describeShape(definition.shape)}`,
    "Escreva em português do Brasil.",
    UNTRUSTED_MATERIAL_SECURITY_RULE,
  ].join("\n");
}

function describeShape(shape: Shape): string {
  switch (shape.t) {
    case "string":
      return "string";
    case "number":
      return `número (${shape.min}-${shape.max})`;
    case "array":
      return `[${describeShape(shape.of)}, ...]`;
    case "object":
      return `{${Object.entries(shape.props).map(([key, child]) => `"${key}": ${describeShape(child)}`).join(", ")}}`;
  }
}

export function buildModeUserMessage(definition: AIModeDefinition, input: string, sources: readonly string[] = []): string {
  const blocks = definition.multiSource ? [`Objetivo da comparação:\n${input}`, ...sources.map((source, index) => `[S${index + 1}]\n${source}`)] : [input];
  return wrapUntrustedMaterialData(blocks);
}

export function validateModeOutput(definition: AIModeDefinition, raw: string, sourceCount = 0): SkillValidationResult {
  let parsed: unknown;
  const trimmed = raw.trim();
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    try {
      const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (!fenced?.[1]) return { valid: false, errors: ["A saída não é um JSON válido."] };
      parsed = JSON.parse(fenced[1].trim());
    } catch {
      return { valid: false, errors: ["A saída não é um JSON válido."] };
    }
  }
  const errors: string[] = [];
  const normalized = check(definition.shape, parsed, "saída", errors);
  if (errors.length === 0 && definition.checkSourceRefs) errors.push(...definition.checkSourceRefs(normalized, sourceCount));
  return errors.length ? { valid: false, errors } : { valid: true, errors: [], parsed: normalized };
}

/** O fallback também precisa obedecer à forma declarada (verificado nos testes). */
export function fallbackOutput(definition: AIModeDefinition): unknown {
  return definition.fallback;
}
