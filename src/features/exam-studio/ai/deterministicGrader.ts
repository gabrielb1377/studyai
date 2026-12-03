/**
 * EX-1D.3: Correção determinística para os formatos objetivos e suporte a
 * correção manual sem provedor de IA + sugestões determinísticas de rubrica.
 *
 * - Respeita estritamente unidades inteiras (0..maxUnits).
 * - Nunca executa código arbitrário (questões de programação não são executadas).
 * - Nunca usa detectores de IA como prova de fraude.
 */

import type { QuestionInput, RubricCriterion } from "../authoring";
import type { QuestionKind } from "../contracts";
import { splitUnitsEvenly } from "../labels";
import {
  RUBRIC_FIT_DISCLAIMER,
  type GradeAssistResult,
  type GradeCriterionResult,
  type RubricSuggestion,
  type SyntheticAnswerPayload,
} from "./contracts";

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeUnit(unit: string | undefined): string {
  return (unit ?? "").replace(/\s+/g, "").toLowerCase();
}

export function isDeterministicFormat(kind: QuestionKind): boolean {
  return kind !== "essay" && kind !== "programming";
}

export function principalUnitsFor(question: QuestionInput): number {
  const justUnits = question.correction.justification
    ? question.correction.justification.rubric.reduce((acc, r) => acc + r.maxUnits, 0)
    : 0;
  return Math.max(0, question.maxUnits - justUnits);
}

export function clampIntegerUnits(units: number, maxUnits: number): number {
  if (!Number.isFinite(units)) return 0;
  return Math.max(0, Math.min(Math.max(0, Math.round(maxUnits)), Math.round(units)));
}

export function allocateQuestionUnits(
  totalUnits: number,
  count: number,
  customUnits?: readonly number[],
): number[] {
  const safeCount = Math.max(1, Math.round(count));
  if (
    customUnits &&
    customUnits.length === safeCount &&
    customUnits.every((u) => Number.isInteger(u) && u >= 1 && u <= 100_000)
  ) {
    return [...customUnits];
  }
  const safeTotal = Math.max(safeCount, Math.round(totalUnits || safeCount * 100));
  return splitUnitsEvenly(safeTotal, safeCount);
}

export function suggestDeterministicRubric(kind: QuestionKind, maxUnits: number): RubricSuggestion {
  const total = Math.max(1, Math.round(maxUnits));
  if (kind === "programming") {
    const parts = splitUnitsEvenly(total, 3);
    return {
      totalUnits: total,
      rationale: "Rubrica textual para programação sem execução automática de código.",
      criteria: [
        { id: "c1", description: "Correção lógica e aderência aos requisitos do enunciado", maxUnits: parts[0] },
        { id: "c2", description: "Tratamento de casos de borda e clareza estrutural", maxUnits: parts[1] },
        { id: "c3", description: "Qualidade da explicação / complexidade descrita", maxUnits: parts[2] },
      ],
    };
  }
  if (kind === "calculation") {
    const parts = splitUnitsEvenly(total, 2);
    return {
      totalUnits: total,
      rationale: "Separação entre desenvolvimento metodológico e resultado final com unidade.",
      criteria: [
        { id: "c1", description: "Equacionamento correto e coerência das etapas", maxUnits: parts[0] },
        { id: "c2", description: "Resultado numérico dentro da tolerância e unidade adequada", maxUnits: parts[1] },
      ],
    };
  }
  const parts = splitUnitsEvenly(total, 3);
  return {
    totalUnits: total,
    rationale: "Critérios objetivos equilibrados em unidades inteiras para revisão humana.",
    criteria: [
      { id: "c1", description: "Domínio conceitual e precisão técnica", maxUnits: parts[0] },
      { id: "c2", description: "Argumentação coerente e uso de evidências", maxUnits: parts[1] },
      { id: "c3", description: "Clareza, organização e completude da resposta", maxUnits: parts[2] },
    ],
  };
}

export type DeterministicEvaluation = {
  canFinalizeDeterministically: boolean;
  needsAiAssistReason?: string;
  result: GradeAssistResult;
};

/**
 * Executa a avaliação determinística pura (zero chamadas de IA).
 * Quando o formato exige análise subjetiva (essay, programming, justificativa com rubrica,
 * equivalência semântica em resposta curta ou rubrica de desenvolvimento em cálculo),
 * retorna `canFinalizeDeterministically: false` mantendo o resultado parcial/manual.
 */
export function evaluateDeterministically(
  question: QuestionInput,
  answer: SyntheticAnswerPayload,
): DeterministicEvaluation {
  const principalMax = principalUnitsFor(question);
  const hasJustificationRubric = Boolean(question.correction.justification?.rubric.length);
  const criteria: GradeCriterionResult[] = [];
  const strengths: string[] = [];
  const errors: string[] = [];
  const missingConcepts: string[] = [];
  let earnedPrincipal = 0;
  let needsAiAssistReason: string | undefined;

  switch (question.kind) {
    case "single_choice": {
      const expected = question.correction.correctId;
      const chosen = answer.selectedOptionId?.trim() ?? "";
      const hit = chosen === expected;
      earnedPrincipal = hit ? principalMax : 0;
      criteria.push({
        criterionId: "single_choice",
        description: "Alternativa correta",
        maxUnits: principalMax,
        suggestedUnits: earnedPrincipal,
        met: hit,
        note: hit ? "Alternativa selecionada corresponde ao gabarito." : `Esperado "${expected}", recebido "${chosen || "vazio"}".`,
      });
      if (hit) strengths.push("Alternativa correta selecionada.");
      else errors.push(`Alternativa selecionada (${chosen || "nenhuma"}) difere do gabarito (${expected}).`);
      break;
    }

    case "multiple_choice": {
      const selected = new Set((answer.selectedOptionIds ?? []).map((id) => id.trim()).filter(Boolean));
      const expectedMap = new Map(question.correction.correct.map((c) => [c.optionId, c.units]));
      const wrongSelected = [...selected].filter((id) => !expectedMap.has(id));
      let rawEarned = 0;

      for (const item of question.correction.correct) {
        const hit = selected.has(item.optionId);
        const itemUnits = hit ? item.units : 0;
        rawEarned += itemUnits;
        criteria.push({
          criterionId: `opt_${item.optionId}`,
          description: `Alternativa correta "${item.optionId}"`,
          maxUnits: item.units,
          suggestedUnits: itemUnits,
          met: hit,
          note: hit ? "Marcada corretamente." : "Alternativa correta não marcada.",
        });
        if (hit) strengths.push(`Marcou corretamente a alternativa "${item.optionId}".`);
        else missingConcepts.push(`Alternativa correta "${item.optionId}" omitida.`);
      }

      if (wrongSelected.length > 0) {
        errors.push(`Marcou alternativa(s) incorreta(s): ${wrongSelected.join(", ")}.`);
      }

      if (!question.correction.partial) {
        earnedPrincipal =
          wrongSelected.length === 0 && selected.size === expectedMap.size ? principalMax : 0;
      } else {
        // Penalidade proporcional inteira se marcar incorretas em modo parcial
        const penalty = wrongSelected.length > 0
          ? Math.round((principalMax / Math.max(1, question.fields.options.length)) * wrongSelected.length)
          : 0;
        earnedPrincipal = clampIntegerUnits(rawEarned - penalty, principalMax);
      }
      break;
    }

    case "true_false": {
      const expected = question.correction.correct;
      const hit = typeof answer.booleanValue === "boolean" && answer.booleanValue === expected;
      earnedPrincipal = hit ? principalMax : 0;
      criteria.push({
        criterionId: "true_false",
        description: "Julgamento Verdadeiro/Falso",
        maxUnits: principalMax,
        suggestedUnits: earnedPrincipal,
        met: hit,
        note: hit ? "Julgamento correto." : `Esperado ${expected ? "Verdadeiro" : "Falso"}.`,
      });
      if (hit) strengths.push("Julgamento V/F correto.");
      else errors.push(`Julgamento incorreto (esperado ${expected ? "Verdadeiro" : "Falso"}).`);
      break;
    }

    case "matching": {
      const submitted = new Map((answer.pairs ?? []).map((p) => [p.leftId, p.rightId]));
      let rawEarned = 0;
      let allRight = true;
      for (const pair of question.correction.pairs) {
        const hit = submitted.get(pair.leftId) === pair.rightId;
        if (!hit) allRight = false;
        const u = hit ? pair.units : 0;
        rawEarned += u;
        criteria.push({
          criterionId: `pair_${pair.leftId}`,
          description: `Associação ${pair.leftId} → ${pair.rightId}`,
          maxUnits: pair.units,
          suggestedUnits: u,
          met: hit,
          note: hit ? "Par correto." : `Recebido "${submitted.get(pair.leftId) ?? "vazio"}".`,
        });
      }
      earnedPrincipal = question.correction.partial
        ? clampIntegerUnits(rawEarned, principalMax)
        : allRight
          ? principalMax
          : 0;
      if (allRight) strengths.push("Todas as associações estão corretas.");
      else errors.push("Há associações divergentes do gabarito.");
      break;
    }

    case "ordering": {
      const submitted = answer.order ?? [];
      let rawEarned = 0;
      let allRight = submitted.length === question.correction.order.length;
      question.correction.order.forEach((expectedEntry, idx) => {
        const hit = submitted[idx] === expectedEntry.entryId;
        if (!hit) allRight = false;
        const u = hit ? expectedEntry.units : 0;
        rawEarned += u;
        criteria.push({
          criterionId: `order_${idx + 1}`,
          description: `Posição ${idx + 1} (${expectedEntry.entryId})`,
          maxUnits: expectedEntry.units,
          suggestedUnits: u,
          met: hit,
          note: hit ? "Posição correta." : `Recebido "${submitted[idx] ?? "vazio"}".`,
        });
      });
      earnedPrincipal = question.correction.partial
        ? clampIntegerUnits(rawEarned, principalMax)
        : allRight
          ? principalMax
          : 0;
      if (allRight) strengths.push("Sequência totalmente correta.");
      else errors.push("A ordem informada diverge da sequência esperada.");
      break;
    }

    case "fill_blank": {
      const submitted = answer.blankAnswers ?? {};
      let rawEarned = 0;
      let allRight = true;
      for (const blank of question.correction.answers) {
        const actual = normalizeText(submitted[blank.blankId] ?? "");
        const hit = actual.length > 0 && blank.accepted.some((acc) => normalizeText(acc) === actual);
        if (!hit) allRight = false;
        const u = hit ? blank.units : 0;
        rawEarned += u;
        criteria.push({
          criterionId: `blank_${blank.blankId}`,
          description: `Lacuna ${blank.blankId}`,
          maxUnits: blank.units,
          suggestedUnits: u,
          met: hit,
          note: hit ? "Lacuna preenchida corretamente." : "Resposta fora da lista aceita.",
        });
      }
      earnedPrincipal = question.correction.partial
        ? clampIntegerUnits(rawEarned, principalMax)
        : allRight
          ? principalMax
          : 0;
      if (allRight) strengths.push("Todas as lacunas corretas.");
      else errors.push("Uma ou mais lacunas não correspondem às respostas aceitas.");
      break;
    }

    case "short_answer": {
      const actual = normalizeText(answer.textAnswer ?? "");
      const exactHit = actual.length > 0 && question.correction.accepted.some((acc) => normalizeText(acc) === actual);
      earnedPrincipal = exactHit ? principalMax : 0;
      criteria.push({
        criterionId: "short_answer",
        description: "Resposta curta esperada",
        maxUnits: principalMax,
        suggestedUnits: earnedPrincipal,
        met: exactHit,
        note: exactHit
          ? "Correspondência exata com resposta aceita."
          : actual
            ? "Sem correspondência literal; elegível para verificação semântica assistida ou revisão manual."
            : "Resposta vazia.",
      });
      if (exactHit) {
        strengths.push("Resposta curta corresponde exatamente ao gabarito.");
      } else if (actual.length > 0) {
        needsAiAssistReason = "Verificar equivalência semântica em resposta curta.";
      } else {
        errors.push("Resposta curta não informada.");
      }
      break;
    }

    case "calculation": {
      const expectedVal = question.correction.value;
      const tol = question.correction.tolerance;
      const expectedUnit = normalizeUnit(question.fields.unit);
      const actualUnit = normalizeUnit(answer.unit);
      const numVal = typeof answer.numericValue === "number" ? answer.numericValue : Number.NaN;
      const numericOk = Number.isFinite(numVal) && Math.abs(numVal - expectedVal) <= tol;
      const unitOk = !expectedUnit || actualUnit === expectedUnit;
      const fullHit = numericOk && unitOk;
      earnedPrincipal = fullHit ? principalMax : 0;
      criteria.push({
        criterionId: "calculation_result",
        description: `Resultado numérico (${expectedVal} ± ${tol}${question.fields.unit ? ` ${question.fields.unit}` : ""})`,
        maxUnits: principalMax,
        suggestedUnits: earnedPrincipal,
        met: fullHit,
        note: fullHit
          ? "Valor dentro da tolerância e unidade compatível."
          : !numericOk
            ? `Valor recebido (${Number.isFinite(numVal) ? numVal : "inválido"}) fora da tolerância.`
            : `Unidade recebida ("${answer.unit ?? ""}") difere de "${question.fields.unit}".`,
      });
      if (fullHit) strengths.push("Cálculo numérico e unidade corretos.");
      else errors.push("Resultado numérico ou unidade fora do esperado.");
      if (question.correction.rubric?.length && (answer.textAnswer?.trim() || !fullHit)) {
        needsAiAssistReason = "Avaliar desenvolvimento do cálculo pela rubrica.";
      }
      break;
    }

    case "essay":
      needsAiAssistReason = "Questão discursiva requer análise textual por rubrica ou correção manual.";
      for (const r of question.correction.rubric) {
        criteria.push({
          criterionId: r.id,
          description: r.description,
          maxUnits: r.maxUnits,
          suggestedUnits: 0,
          met: false,
          note: "Aguardando análise assistida ou revisão manual.",
        });
      }
      break;

    case "programming":
      needsAiAssistReason = "Questão de programação requer análise textual por rubrica (sem execução de código) ou correção manual.";
      for (const r of question.correction.rubric) {
        criteria.push({
          criterionId: r.id,
          description: r.description,
          maxUnits: r.maxUnits,
          suggestedUnits: 0,
          met: false,
          note: "Análise puramente textual (código nunca é executado).",
        });
      }
      break;
  }

  if (hasJustificationRubric && !needsAiAssistReason) {
    needsAiAssistReason = "Questão possui justificativa complementar com rubrica.";
    for (const r of question.correction.justification!.rubric) {
      criteria.push({
        criterionId: `just_${r.id}`,
        description: `Justificativa: ${r.description}`,
        maxUnits: r.maxUnits,
        suggestedUnits: 0,
        met: false,
        note: "Justificativa aguarda análise assistida ou revisão manual.",
      });
    }
  }

  const fitPercent = question.maxUnits > 0 ? Math.round((earnedPrincipal / question.maxUnits) * 100) : 0;
  const canFinalizeDeterministically = !needsAiAssistReason;

  return {
    canFinalizeDeterministically,
    needsAiAssistReason,
    result: {
      method: "deterministic",
      suggestedUnits: earnedPrincipal,
      maxUnits: question.maxUnits,
      rubricFitPercent: fitPercent,
      rubricFitDisclaimer: RUBRIC_FIT_DISCLAIMER,
      criteria,
      strengths,
      errors,
      missingConcepts,
      justification: canFinalizeDeterministically
        ? "Avaliação determinística concluída com base exclusivamente no gabarito estruturado."
        : `Avaliação determinística parcial (${needsAiAssistReason}).`,
      pedagogicalFeedback:
        earnedPrincipal === question.maxUnits
          ? "Resposta alinhada integralmente ao critério objetivo."
          : "Revise os pontos divergentes destacados nos critérios acima.",
      reviewRequired: !canFinalizeDeterministically,
    },
  };
}

export function buildManualGradeResult(
  question: QuestionInput,
  manualScoreUnits: number,
  manualNote?: string,
  previousSuggested?: GradeAssistResult,
): GradeAssistResult {
  const clamped = clampIntegerUnits(manualScoreUnits, question.maxUnits);
  const fitPercent = question.maxUnits > 0 ? Math.round((clamped / question.maxUnits) * 100) : 0;
  return {
    method: "manual",
    suggestedUnits: clamped,
    maxUnits: question.maxUnits,
    rubricFitPercent: fitPercent,
    rubricFitDisclaimer: RUBRIC_FIT_DISCLAIMER,
    criteria: previousSuggested?.criteria ?? [],
    strengths: previousSuggested?.strengths ?? [],
    errors: previousSuggested?.errors ?? [],
    missingConcepts: previousSuggested?.missingConcepts ?? [],
    justification: manualNote?.trim() || "Pontuação definida manualmente pelo autor.",
    pedagogicalFeedback: manualNote?.trim() || "Correção manual registrada para comparação.",
    reviewRequired: false,
    manualComparison: previousSuggested
      ? {
          manualUnits: clamped,
          deltaUnits: clamped - previousSuggested.suggestedUnits,
          note: manualNote?.trim() || undefined,
        }
      : { manualUnits: clamped, deltaUnits: 0, note: manualNote?.trim() || undefined },
  };
}
