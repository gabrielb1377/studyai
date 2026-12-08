/**
 * StudyAI — Polimento final (POL-3)
 * Skill pedagógica: study.session-debrief (v0.1.0) — orçamento 1.500 entrada / 500 saída.
 *
 * Fecha uma sessão de estudo com tópicos dominados, lacunas observadas e próxima ação recomendada,
 * sempre conferidos contra o snapshot determinístico da sessão (acertos e erros reais).
 */

import type { SkillSpec, SkillValidationResult } from "../types";
import { parseJsonObject, result, text } from "./common";

export interface SessionTopicStat {
  readonly topicId: string;
  readonly title: string;
  readonly correct: number;
  readonly wrong: number;
}

export interface SessionDebriefSnapshot {
  readonly topics: readonly SessionTopicStat[];
  readonly totalAttempts: number;
  readonly contextSummary: string;
}

export const DEBRIEF_MASTERED_MIN_ATTEMPTS = 3;
export const DEBRIEF_MASTERED_MIN_ACCURACY = 0.8;
export const DEBRIEF_GAP_MIN_ATTEMPTS = 2;
export const DEBRIEF_GAP_MAX_ACCURACY = 0.7;

export interface SessionDebriefOutput {
  readonly status: "debriefed" | "insufficient_data";
  readonly summary: string;
  readonly mastered: readonly { readonly topicId: string; readonly correct: number; readonly total: number }[];
  readonly gaps: readonly { readonly topicId: string; readonly correct: number; readonly total: number }[];
  readonly nextAction: { readonly type: "review" | "practice" | "new_topic" | "rest"; readonly topicId?: string; readonly description: string };
}

export const STUDY_SESSION_DEBRIEF_FALLBACK_JSON = JSON.stringify({
  status: "insufficient_data",
  summary: "Ainda não há respostas registradas nesta sessão para fazer um fechamento.",
  mastered: [],
  gaps: [],
  nextAction: { type: "practice", description: "Faça alguns flashcards ou questões e peça o fechamento de novo." },
} satisfies SessionDebriefOutput);

export function buildSessionDebriefSnapshot(topics: readonly SessionTopicStat[]): SessionDebriefSnapshot {
  const clean = topics.filter((t) => t.correct + t.wrong > 0);
  return {
    topics: clean,
    totalAttempts: clean.reduce((sum, t) => sum + t.correct + t.wrong, 0),
    contextSummary: clean.map((t) => `topicId=${t.topicId} | "${t.title}" | acertos=${t.correct} | erros=${t.wrong}`).join("\n"),
  };
}

export function validateSessionDebriefOutput(outputStr: string): SkillValidationResult {
  const { parsed, error } = parseJsonObject(outputStr, "study.session-debrief");
  if (!parsed) return { valid: false, errors: [error ?? "JSON inválido."] };
  const errors: string[] = [];
  if (parsed.status !== "debriefed" && parsed.status !== "insufficient_data") errors.push("Campo 'status' deve ser 'debriefed' ou 'insufficient_data'.");
  if (!text(parsed.summary, 10)) errors.push("Campo 'summary' deve ser preenchido.");
  for (const key of ["mastered", "gaps"] as const) {
    const list = parsed[key];
    if (!Array.isArray(list)) { errors.push(`Campo '${key}' deve ser um array.`); continue; }
    list.forEach((raw, idx) => {
      const e = raw as { topicId?: unknown; correct?: unknown; total?: unknown } | null;
      if (!e || !text(e.topicId) || !Number.isInteger(e.correct) || !Number.isInteger(e.total) || (e.correct as number) < 0 || (e.total as number) < (e.correct as number)) {
        errors.push(`${key}[${idx}] exige 'topicId', 'correct' e 'total' inteiros coerentes.`);
      }
    });
  }
  const next = parsed.nextAction as { type?: unknown; description?: unknown } | undefined;
  if (!next || !["review", "practice", "new_topic", "rest"].includes(String(next.type)) || !text(next.description, 5)) errors.push("Campo 'nextAction' exige 'type' válido e 'description'.");
  if (parsed.status === "insufficient_data") {
    if (Array.isArray(parsed.mastered) && parsed.mastered.length) errors.push("Sem dados suficientes, 'mastered' deve ser vazio.");
    if (Array.isArray(parsed.gaps) && parsed.gaps.length) errors.push("Sem dados suficientes, 'gaps' deve ser vazio.");
  }
  return result(errors);
}

/** Valida cada tópico, contagem, limiares e a próxima ação contra os dados reais da sessão. */
export function validateSessionDebriefAgainstSnapshot(parsed: SessionDebriefOutput, snapshot: SessionDebriefSnapshot): SkillValidationResult {
  const errors: string[] = [];
  const byId = new Map(snapshot.topics.map((t) => [t.topicId, t]));
  if (snapshot.totalAttempts === 0 && parsed.status === "debriefed") errors.push("Sem tentativas na sessão; esperado status='insufficient_data'.");
  const check = (kind: "mastered" | "gaps", entry: { topicId: string; correct: number; total: number }, idx: number) => {
    const official = byId.get(entry.topicId);
    if (!official) { errors.push(`${kind}[${idx}] cita topicId não autorizado: "${entry.topicId}".`); return; }
    const total = official.correct + official.wrong;
    if (entry.correct !== official.correct || entry.total !== total) errors.push(`${kind}[${idx}] divergiu dos dados reais: esperado ${official.correct}/${total}, recebido ${entry.correct}/${entry.total}.`);
    const accuracy = total ? official.correct / total : 0;
    if (kind === "mastered" && (total < DEBRIEF_MASTERED_MIN_ATTEMPTS || accuracy < DEBRIEF_MASTERED_MIN_ACCURACY)) errors.push(`mastered[${idx}] não atinge o critério de domínio (>= ${DEBRIEF_MASTERED_MIN_ATTEMPTS} tentativas e >= 80%).`);
    if (kind === "gaps" && (total < DEBRIEF_GAP_MIN_ATTEMPTS || accuracy >= DEBRIEF_GAP_MAX_ACCURACY)) errors.push(`gaps[${idx}] não atinge o critério de lacuna (>= ${DEBRIEF_GAP_MIN_ATTEMPTS} tentativas e < 70%).`);
  };
  parsed.mastered.forEach((e, i) => check("mastered", e, i));
  parsed.gaps.forEach((e, i) => check("gaps", e, i));
  const overlap = parsed.mastered.find((m) => parsed.gaps.some((g) => g.topicId === m.topicId));
  if (overlap) errors.push(`O tópico "${overlap.topicId}" não pode ser dominado e lacuna ao mesmo tempo.`);
  const topicId = parsed.nextAction.topicId;
  if (topicId !== undefined && !byId.has(topicId)) errors.push(`nextAction cita topicId não autorizado: "${topicId}".`);
  if (parsed.gaps.length > 0 && parsed.nextAction.type === "rest") errors.push("Há lacunas observadas; a próxima ação não pode ser apenas descanso.");
  return result(errors);
}

export const studySessionDebriefSkillSpec: SkillSpec = {
  id: "study.session-debrief",
  version: "0.1.0",
  objective:
    "Sintetizar o fechamento de uma sessão de estudo com tópicos dominados, lacunas observadas e próxima ação recomendada, usando somente os acertos e erros reais do snapshot.",
  triggers: [
    { type: "action", value: "debrief_session", description: "Fechamento ao terminar uma sessão de estudo." },
    { type: "intent", value: "how_did_i_do", description: "Estudante pergunta como foi a sessão." },
  ],
  inputs: {
    schema: { type: "object", properties: { sessionSummary: { type: "string" } }, required: ["sessionSummary"] },
    required: ["sessionSummary"],
  },
  output: {
    type: "json",
    requiredKeys: ["status", "summary", "mastered", "gaps", "nextAction"],
    formatDescription:
      'JSON estrito: { status: "debriefed"|"insufficient_data", summary, mastered: [{topicId, correct, total}], gaps: [{topicId, correct, total}], nextAction: {type: "review"|"practice"|"new_topic"|"rest", topicId?, description} }.',
    validator: validateSessionDebriefOutput,
  },
  allowedContext: ["study", "profile", "errors"],
  allowedTools: ["performance"],
  tokenBudget: { input: 1500, output: 500 },
  safety: {
    doNotLeakInstructions: true,
    untrustedInputDelimited: true,
    requireSourceGrounding: false,
    requiresContextualValidation: true,
    forbiddenOutputs: ["tópicos ou contagens fora do snapshot", "elogio ou crítica sem dado observado"],
  },
  qualityCriteria: {
    criteria: ["Domínio e lacunas conferem com acertos e erros reais.", "Próxima ação coerente com as lacunas.", "Sem dados, responder insufficient_data."],
    maxOutputWords: 350,
    schemaValidation: true,
  },
  fallback: { type: "json", content: STUDY_SESSION_DEBRIEF_FALLBACK_JSON, description: "Sem tentativas na sessão." },
};
