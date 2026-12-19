/**
 * EX-1C.3: Segmentação determinística de questões nos 10 formatos canônicos do EX-1A
 * e detecção de blocos de gabarito ao final do documento.
 *
 * Regras invioláveis:
 * - Zero IA externa (100% determinístico).
 * - Nunca inventa respostas, rubricas ou conteúdo ausente.
 * - Gabaritos extraídos são SEMPRE sugestões não aprovadas (`approved: false`).
 * - Código de questões de programação é tratado exclusivamente como texto puro (nunca executado).
 */

import { restoreMoneyRows } from "./pdfChoiceLayout";
import { uncertainExtractionLines } from "@/features/ocr/exercise-review";
import type { QuestionInput } from "../authoring";
import type { Difficulty, ExamStyle, QuestionKind } from "../contracts";
import { createDefaultQuestion, splitUnitsEvenly } from "../labels";
import {
  IMPORT_LIMITS,
  type CandidateQuestion,
  type ExtractedSourcePage,
  type ImportBatchDefaults,
  type ImportWarning,
  type SuggestedAnswerKey,
} from "./contracts";

const QUESTION_HEADER_RE =
  /^\s*(?:quest(?:ão|ao)\s*(\d{1,4})\s*[.):–-]?|q\.?\s*(\d{1,4})\s*[.):–-]|exerc[íi]cio\s*(\d{1,4})\s*[.):–-]?|(\d{1,4})(?:\s*[.)]|\s+marcar\s+para\s+revis[aã]o\b))\s*(.*)$/iu;

const ALTERNATIVE_RE = /^\s*(?:\(([A-E])\)|([A-E])\s*[.):–-])\s*(.*)$/iu;
const CHECKBOX_ALT_RE = /^\s*(?:\[\s*\]|\(\s*\)|☐)\s*(?:([A-E])\s*[.):–-]?\s*)?(.*)$/iu;
const ANSWER_KEY_HEADING_RE = /^\s*(?:gabarito(?:\s+oficial|\s+comentado|\s+preliminar)?|respostas(?:\s+corretas)?|chave\s+de\s+corre[çc][ãa]o)\b/iu;
const ANSWER_KEY_ENTRY_RE = /(?:^|[\s;|,])(?:q\.?\s*|quest[ãa]o\s*)?(\d{1,4})\s*[:.)–-]\s*([A-E](?:\s*[,+/e]\s*[A-E])*|V|F|C|E|verdadeir[oa]|fals[oa]|cert[oa]|errad[oa]|-?\d+(?:[.,]\d+)?)/giu;

const MULTIPLE_CHOICE_CUES_RE =
  /\b(marque\s+todas|assinale\s+(?:todas|as\s+(?:alternativas|op[çc][õo]es)\s+corretas)|m[úu]ltiplas?\s+respostas?|mais\s+de\s+uma\s+alternativa|selecione\s+todas)\b/iu;
const TRUE_FALSE_CUES_RE =
  /\b(verdadeiro\s+ou\s+falso|certo\s+ou\s+errado|julgue\s+o\s+item|\(\s*\)\s*v\s*\(\s*\)\s*f|v\s*\/\s*f)\b/iu;
const MATCHING_CUES_RE =
  /\b(associe|relacione|correlacione|coluna\s+(?:a|1|i)\b[\s\S]*coluna\s+(?:b|2|ii)\b)/iu;
const ORDERING_CUES_RE =
  /\b(ordene|coloque\s+em\s+ordem|sequ[êe]ncia\s+(?:correta|cronol[óo]gica|l[óo]gica)|reordene)\b/iu;
const BLANK_TOKEN_RE = /(?:_{3,}|\[\s*_{2,}\s*\]|\{\{\s*\d+\s*\}\})/g;
const FILL_BLANK_CUES_RE = /\b(complete\s+as?\s+lacunas?|preencha\s+as?\s+lacunas?)\b/iu;
const CALCULATION_CUES_RE =
  /\b(calcule|determine\s+o\s+valor|encontre\s+o\s+valor|qual\s+[ée]\s+a?\s*(?:velocidade|acelera[çc][ãa]o|massa|for[çc]a|energia|pot[êe]ncia|área|volume|probabilidade|m[ée]dia|desvio))\b/iu;
const CALCULATION_UNIT_RE = /\b(?:em|na\s+unidade)\s+(m\/s²?|m\/s|km\/h|kg|g|mol|L|mL|N|J|W|Hz|Pa|Ω|V|A|°C|K|%|cm²?|m²?)\b/u;
const PROGRAMMING_CUES_RE =
  /(?:```|\b(escreva\s+uma?\s+(?:fun[çc][ãa]o|algoritmo|programa|consulta\s+sql)|implemente\s+(?:uma?\s+)?(?:fun[çc][ãa]o|algoritmo|m[ée]todo|classe)|complexidade\s+de\s+tempo|pseudoc[óo]digo|python|javascript|typescript|java|c\+\+|sql)\b)/iu;
const SHORT_ANSWER_CUES_RE =
  /\b(resposta\s+curta|cite\s+(?:um|uma|dois|tr[êe]s)|defina\s+em\s+poucas?\s+palavras?|qual\s+[ée]\s+o\s+nome|indique\s+o\s+termo)\b/iu;
const ESSAY_CUES_RE =
  /\b(disserte|redija|explique\s+detalhadamente|analise\s+criticamente|quest[ãa]o\s+discursiva|discorra\s+sobre|justifique\s+sua\s+resposta\s+em\s+texto)\b/iu;

const MATCHING_LEFT_RE = /^\s*(?:\((\d{1,2})\)|(\d{1,2})\s*[.)–-])\s+(.+)$/;
const MATCHING_RIGHT_RE = /^\s*(?:\(([a-z])\)|([a-z])\s*[.)–-])\s+(.+)$/;
const ORDER_ITEM_RE = /^\s*(?:[-•*]|\(?([1-9]|[ivx]{1,4})[.)])\s+(.+)$/i;

export const DEFAULT_IMPORT_BATCH_DEFAULTS: ImportBatchDefaults = {
  discipline: "Geral",
  topic: "Importado",
  difficulty: "medium",
  style: "custom",
  maxUnits: 100,
};

type LineWithPage = {
  page: number;
  lineNumber: number;
  text: string;
};

type AnswerKeyParseResult = {
  byNumber: Map<string, SuggestedAnswerKey>;
  answerKeyStartGlobalIndex: number | null;
};

function normalizeAnswerToken(raw: string): string {
  const clean = raw.trim().toUpperCase();
  if (clean === "VERDADEIRO" || clean === "VERDADEIRA" || clean === "CERTO" || clean === "CERTA" || clean === "V" || clean === "C") {
    return "V";
  }
  if (clean === "FALSO" || clean === "FALSA" || clean === "ERRADO" || clean === "ERRADA" || clean === "F") {
    return "F";
  }
  if (clean === "E") {
    // Could be alternative E or Errado — keep "E" and mark ambiguity where appropriate
    return "E";
  }
  return clean.replace(/\s*[+/e]\s*/gi, ",").replace(/\s+/g, "");
}

export function extractAnswerKeyBlock(lines: readonly LineWithPage[]): AnswerKeyParseResult {
  let headingIdx: number | null = null;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (ANSWER_KEY_HEADING_RE.test(lines[i].text)) {
      headingIdx = i;
      break;
    }
  }
  if (headingIdx === null) {
    return { byNumber: new Map(), answerKeyStartGlobalIndex: null };
  }

  const byNumber = new Map<string, SuggestedAnswerKey>();
  for (let i = headingIdx; i < lines.length; i += 1) {
    const line = lines[i];
    ANSWER_KEY_ENTRY_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ANSWER_KEY_ENTRY_RE.exec(line.text)) !== null) {
      const qNum = match[1];
      const rawValue = match[2].trim();
      const normalizedValue = normalizeAnswerToken(rawValue);
      const existing = byNumber.get(qNum);
      if (existing) {
        // Conflicting answer key entry for same question number -> mark ambiguous!
        if (existing.normalizedValue !== normalizedValue) {
          existing.ambiguous = true;
          existing.rawValue = `${existing.rawValue} / ${rawValue}`;
        }
      } else {
        byNumber.set(qNum, {
          questionNumber: qNum,
          rawValue,
          normalizedValue,
          sourcePage: line.page,
          sourceReference: `Gabarito (pág. ${line.page}, linha ${line.lineNumber})`,
          ambiguous: false,
          approved: false,
          applied: false,
        });
      }
    }
  }

  return { byNumber, answerKeyStartGlobalIndex: headingIdx };
}

function makeTitle(prompt: string, questionNumber: string | undefined, index: number): string {
  const firstSentence = prompt
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.?!])\s+/)[0] ?? "";
  const prefix = questionNumber ? `Questão ${questionNumber}` : `Questão ${index + 1}`;
  if (!firstSentence) return prefix;
  const trimmed = firstSentence.slice(0, 72).trim();
  return `${prefix} — ${trimmed}${firstSentence.length > 72 ? "…" : ""}`.slice(0, 120);
}

function detectLanguageCue(text: string): string {
  if (/\bpython\b/i.test(text)) return "python";
  if (/\btypescript\b/i.test(text)) return "typescript";
  if (/\bjavascript\b/i.test(text)) return "javascript";
  if (/\bsql\b/i.test(text)) return "sql";
  if (/\bc\+\+\b/i.test(text)) return "cpp";
  if (/\bjava\b/i.test(text)) return "java";
  return "pseudocode";
}

function detectUnitCue(text: string): string | undefined {
  const match = text.match(CALCULATION_UNIT_RE);
  return match?.[1];
}

function buildCanonicalDraft(
  kind: QuestionKind,
  prompt: string,
  title: string,
  defaults: ImportBatchDefaults,
  provenance: { fileId?: string; page?: number; reference?: string },
  parsed: {
    options: Array<{ label: string; text: string }>;
    leftItems: string[];
    rightItems: string[];
    orderItems: string[];
    blankCount: number;
    unit?: string;
    language?: string;
  },
): { draft: QuestionInput; incomplete: boolean; missingFields: string[]; warnings: ImportWarning[] } {
  const base = createDefaultQuestion(kind);
  const warnings: ImportWarning[] = [];
  const missingFields: string[] = [];

  const common = {
    title,
    discipline: defaults.discipline.trim() || "Geral",
    topics: defaults.topic.trim() ? [defaults.topic.trim()] : ["Importado"],
    tags: ["importado-ex1c"],
    difficulty: defaults.difficulty as Difficulty,
    style: defaults.style as ExamStyle,
    maxUnits: Math.max(1, defaults.maxUnits || 100),
    prompt: prompt.trim(),
    assets: [],
    provenance: {
      kind: "import" as const,
      ...(provenance.fileId ? { fileId: provenance.fileId, ...(provenance.page ? { page: provenance.page } : {}) } : {}),
      ...(provenance.reference ? { reference: provenance.reference } : {}),
    },
  };

  if (!common.prompt) {
    missingFields.push("Enunciado ausente");
  }

  let draft: QuestionInput;

  switch (kind) {
    case "single_choice": {
      const opts =
        parsed.options.length >= 2
          ? parsed.options.map((o) => ({ id: o.label.toLowerCase(), text: o.text }))
          : [
              { id: "a", text: parsed.options[0]?.text ?? "" },
              { id: "b", text: "" },
            ];
      if (parsed.options.length < 2 || opts.some((o) => !o.text.trim())) {
        missingFields.push("Alternativas incompletas (mínimo 2)");
      }
      // Never invent answer key: default placeholder points to first option only for schema shape,
      // and ALWAYS marks MISSING_CORRECTION so the author reviews before saving.
      missingFields.push("Gabarito não confirmado");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Nenhuma alternativa correta confirmada. Revise o gabarito antes de importar.",
        page: provenance.page,
      });
      draft = {
        ...base,
        ...common,
        kind: "single_choice",
        fields: { options: opts },
        correction: { correctId: opts[0].id },
      };
      break;
    }

    case "multiple_choice": {
      const opts =
        parsed.options.length >= 2
          ? parsed.options.map((o) => ({ id: o.label.toLowerCase(), text: o.text }))
          : [
              { id: "a", text: parsed.options[0]?.text ?? "" },
              { id: "b", text: "" },
            ];
      if (parsed.options.length < 2 || opts.some((o) => !o.text.trim())) {
        missingFields.push("Alternativas incompletas (mínimo 2)");
      }
      missingFields.push("Alternativas corretas não confirmadas");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Defina as alternativas corretas e a distribuição de pontos na revisão.",
        page: provenance.page,
      });
      draft = {
        ...base,
        ...common,
        kind: "multiple_choice",
        fields: { options: opts },
        correction: {
          correct: [{ optionId: opts[0].id, units: common.maxUnits }],
          partial: true,
        },
      };
      break;
    }

    case "true_false": {
      missingFields.push("Gabarito V/F não confirmado");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Confirme se a afirmação é Verdadeira ou Falsa na revisão.",
        page: provenance.page,
      });
      draft = {
        ...base,
        ...common,
        kind: "true_false",
        fields: {},
        correction: { correct: true },
      };
      break;
    }

    case "matching": {
      const count = Math.max(2, Math.min(parsed.leftItems.length, parsed.rightItems.length));
      const left = Array.from({ length: count }, (_, i) => ({
        id: `l${i + 1}`,
        text: parsed.leftItems[i] ?? "",
      }));
      const right = Array.from({ length: count }, (_, i) => ({
        id: `r${i + 1}`,
        text: parsed.rightItems[i] ?? "",
      }));
      if (parsed.leftItems.length < 2 || parsed.rightItems.length < 2) {
        missingFields.push("Colunas de associação incompletas");
      }
      missingFields.push("Pares corretos não confirmados");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Associe os pares corretos manualmente na revisão.",
        page: provenance.page,
      });
      const units = splitUnitsEvenly(common.maxUnits, count);
      draft = {
        ...base,
        ...common,
        kind: "matching",
        fields: { left, right },
        correction: {
          pairs: left.map((l, i) => ({ leftId: l.id, rightId: right[i].id, units: units[i] })),
          partial: true,
        },
      };
      break;
    }

    case "ordering": {
      const entries =
        parsed.orderItems.length >= 2
          ? parsed.orderItems.map((text, i) => ({ id: `o${i + 1}`, text }))
          : [
              { id: "o1", text: parsed.orderItems[0] ?? "" },
              { id: "o2", text: "" },
            ];
      if (parsed.orderItems.length < 2) {
        missingFields.push("Itens para ordenação incompletos");
      }
      missingFields.push("Ordem correta não confirmada");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Confirme a sequência correta na revisão.",
        page: provenance.page,
      });
      const units = splitUnitsEvenly(common.maxUnits, entries.length);
      draft = {
        ...base,
        ...common,
        kind: "ordering",
        fields: { entries },
        correction: {
          order: entries.map((e, i) => ({ entryId: e.id, units: units[i] })),
          partial: true,
        },
      };
      break;
    }

    case "fill_blank": {
      const count = Math.max(1, Math.min(10, parsed.blankCount || 1));
      const blanks = Array.from({ length: count }, (_, i) => ({
        id: `b${i + 1}`,
        text: `Lacuna ${i + 1}`,
      }));
      missingFields.push("Respostas das lacunas não informadas");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Informe as respostas aceitas para cada lacuna na revisão.",
        page: provenance.page,
      });
      const units = splitUnitsEvenly(common.maxUnits, count);
      draft = {
        ...base,
        ...common,
        kind: "fill_blank",
        fields: { blanks },
        correction: {
          answers: blanks.map((b, i) => ({ blankId: b.id, accepted: [""], units: units[i] })),
          partial: true,
        },
      };
      break;
    }

    case "short_answer": {
      missingFields.push("Respostas aceitas não informadas");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Preencha ao menos uma resposta aceita na revisão.",
        page: provenance.page,
      });
      draft = {
        ...base,
        ...common,
        kind: "short_answer",
        fields: {},
        correction: { accepted: [""] },
      };
      break;
    }

    case "calculation": {
      missingFields.push("Valor numérico de referência não confirmado");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Informe o valor numérico esperado e a tolerância na revisão.",
        page: provenance.page,
      });
      draft = {
        ...base,
        ...common,
        kind: "calculation",
        fields: parsed.unit ? { unit: parsed.unit } : {},
        correction: { value: 0, tolerance: 0 },
      };
      break;
    }

    case "programming": {
      missingFields.push("Referência/rubrica de programação não informada");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Defina a referência esperada e a rubrica. Nenhum código é executado automaticamente.",
        page: provenance.page,
      });
      draft = {
        ...base,
        ...common,
        kind: "programming",
        fields: { language: parsed.language ?? "pseudocode" },
        correction: {
          reference: "",
          rubric: [{ id: "c1", description: "", maxUnits: common.maxUnits }],
        },
      };
      break;
    }

    case "essay":
    default: {
      missingFields.push("Referência/rubrica discursiva não informada");
      warnings.push({
        code: "MISSING_CORRECTION",
        message: "Defina a resposta de referência e os critérios da rubrica na revisão.",
        page: provenance.page,
      });
      draft = {
        ...base,
        ...common,
        kind: "essay",
        fields: {},
        correction: {
          reference: "",
          rubric: [{ id: "c1", description: "", maxUnits: common.maxUnits }],
        },
      };
      break;
    }
  }

  const incomplete = missingFields.length > 0;
  if (incomplete) {
    warnings.push({
      code: "INCOMPLETE_QUESTION",
      message: `Candidata incompleta: ${missingFields.join("; ")}.`,
      page: provenance.page,
    });
  }

  return { draft, incomplete, missingFields, warnings };
}

/**
 * Aplica um gabarito sugerido a um rascunho de forma explícita (somente quando o usuário clicar em "Aplicar sugestão").
 * Nunca altera `approved: false`.
 */
export function applySuggestedAnswerKeyToDraft(
  draft: QuestionInput,
  suggestion: SuggestedAnswerKey,
): { draft: QuestionInput; applied: boolean; reason?: string } {
  if (suggestion.ambiguous) {
    return { draft, applied: false, reason: "Gabarito ambíguo — revise manualmente no editor." };
  }

  const norm = suggestion.normalizedValue;

  if (draft.kind === "single_choice") {
    const id = norm.toLowerCase();
    const match = draft.fields.options.find((o) => o.id === id);
    if (!match) {
      return { draft, applied: false, reason: `Alternativa "${norm}" não existe nesta questão.` };
    }
    return {
      draft: { ...draft, correction: { ...draft.correction, correctId: match.id } },
      applied: true,
    };
  }

  if (draft.kind === "multiple_choice") {
    const ids = norm
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const valid = ids.filter((id) => draft.fields.options.some((o) => o.id === id));
    if (valid.length === 0) {
      return { draft, applied: false, reason: `Alternativas "${norm}" não encontradas.` };
    }
    const units = splitUnitsEvenly(draft.maxUnits, valid.length);
    return {
      draft: {
        ...draft,
        correction: {
          ...draft.correction,
          correct: valid.map((optionId, idx) => ({ optionId, units: units[idx] })),
        },
      },
      applied: true,
    };
  }

  if (draft.kind === "true_false") {
    if (norm === "V") {
      return { draft: { ...draft, correction: { ...draft.correction, correct: true } }, applied: true };
    }
    if (norm === "F" || norm === "E") {
      return { draft: { ...draft, correction: { ...draft.correction, correct: false } }, applied: true };
    }
    return { draft, applied: false, reason: `Valor "${norm}" incompatível com Verdadeiro/Falso.` };
  }

  if (draft.kind === "calculation") {
    const parsedNum = Number(norm.replace(",", "."));
    if (!Number.isFinite(parsedNum)) {
      return { draft, applied: false, reason: `Valor "${norm}" não é numérico.` };
    }
    return {
      draft: { ...draft, correction: { ...draft.correction, value: parsedNum } },
      applied: true,
    };
  }

  return { draft, applied: false, reason: "Aplicação automática não suportada para este tipo; edite manualmente." };
}

function classifyAndParseBlock(
  blockLines: readonly LineWithPage[],
  questionNumber: string | undefined,
  headerRest: string,
  index: number,
  defaults: ImportBatchDefaults,
  fileId: string | undefined,
  pageConfidence: number | undefined,
  suggestion: SuggestedAnswerKey | undefined,
): CandidateQuestion {
  const bodyLines: string[] = [];
  if (headerRest.trim()) bodyLines.push(headerRest.trim());
  for (let i = 1; i < blockLines.length; i += 1) {
    bodyLines.push(blockLines[i].text);
  }

  const rawBlockText = blockLines.map((l) => l.text).join("\n").trim();
  const fullText = bodyLines.join("\n").trim();

  // Extract alternatives (A-E or checkboxes)
  const options: Array<{ label: string; text: string }> = [];
  const statementLines: string[] = [];
  let hasCheckboxCues = false;
  let firstOptionLine = "";

  for (const line of bodyLines) {
    const altMatch = line.match(ALTERNATIVE_RE);
    const cbMatch = !altMatch ? line.match(CHECKBOX_ALT_RE) : null;
    if (altMatch) {
      const label = (altMatch[1] ?? altMatch[2]).toUpperCase();
      // A single A-like line before the actual A–E block can be part of the statement.
      if (label === "A" && options.length === 1 && options[0].label === "A") {
        const firstText = firstOptionLine.match(ALTERNATIVE_RE)?.[3].trim() ?? "";
        statementLines.push(`${firstOptionLine}${options[0].text.slice(firstText.length)}`);
        options.length = 0;
      }
      if (options.length === 0) firstOptionLine = line;
      options.push({ label, text: altMatch[3].trim() });
    } else if (cbMatch) {
      hasCheckboxCues = true;
      const nextLabel = cbMatch[1]?.toUpperCase() ?? String.fromCharCode(65 + options.length);
      options.push({ label: nextLabel, text: cbMatch[2].trim() });
    } else if (options.length > 0) {
      options[options.length - 1].text = `${options[options.length - 1].text} ${line}`.trim();
    } else {
      statementLines.push(line);
    }
  }

  // Extract matching / ordering cues first when explicitly signaled
  const leftItems: string[] = [];
  const rightItems: string[] = [];
  const orderItems: string[] = [];
  const hasExplicitMatching = MATCHING_CUES_RE.test(fullText);

  if (hasExplicitMatching || options.length < 2) {
    for (const line of bodyLines) {
      const leftM = line.match(MATCHING_LEFT_RE);
      const rightM = line.match(MATCHING_RIGHT_RE);
      if (leftM) leftItems.push(leftM[3].trim());
      else if (rightM) rightItems.push(rightM[3].trim());
      const orderM = line.match(ORDER_ITEM_RE);
      if (orderM) orderItems.push(orderM[2].trim());
    }
  }

  const blankMatches = fullText.match(BLANK_TOKEN_RE) ?? [];
  const statementText = (!hasExplicitMatching && options.length >= 2 ? statementLines.join("\n") : fullText).trim();

  // Deterministic classification into the 10 canonical QuestionKinds
  let kind: QuestionKind;
  let ambiguousKind = false;

  if (hasExplicitMatching || (options.length < 2 && leftItems.length >= 2 && rightItems.length >= 2)) {
    kind = "matching";
  } else if (options.length >= 2) {
    const isMulti =
      hasCheckboxCues ||
      MULTIPLE_CHOICE_CUES_RE.test(statementText) ||
      Boolean(suggestion && suggestion.normalizedValue.includes(","));
    kind = isMulti ? "multiple_choice" : "single_choice";
  } else if (TRUE_FALSE_CUES_RE.test(fullText)) {
    kind = "true_false";
  } else if (ORDERING_CUES_RE.test(fullText) && orderItems.length >= 2) {
    kind = "ordering";
  } else if (blankMatches.length > 0 || FILL_BLANK_CUES_RE.test(fullText)) {
    kind = "fill_blank";
  } else if (PROGRAMMING_CUES_RE.test(fullText)) {
    kind = "programming";
  } else if (CALCULATION_CUES_RE.test(fullText) || Boolean(detectUnitCue(fullText))) {
    kind = "calculation";
  } else if (SHORT_ANSWER_CUES_RE.test(fullText)) {
    kind = "short_answer";
  } else if (ESSAY_CUES_RE.test(fullText)) {
    kind = "essay";
  } else {
    kind = "essay";
    ambiguousKind = true;
  }

  const firstPage = blockLines[0]?.page;
  const firstLine = blockLines[0]?.lineNumber ?? 1;
  const lastLine = blockLines[blockLines.length - 1]?.lineNumber ?? firstLine;
  const reference = firstPage
    ? `pág. ${firstPage}, linhas ${firstLine}–${lastLine}`
    : `linhas ${firstLine}–${lastLine}`;

  const title = makeTitle(statementText, questionNumber, index);
  const built = buildCanonicalDraft(
    kind,
    statementText,
    title,
    defaults,
    { fileId, page: firstPage, reference },
    {
      options,
      leftItems,
      rightItems,
      orderItems,
      blankCount: blankMatches.length,
      unit: detectUnitCue(fullText),
      language: detectLanguageCue(fullText),
    },
  );

  const warnings: ImportWarning[] = [...built.warnings];

  if (ambiguousKind) {
    warnings.push({
      code: "AMBIGUOUS_KIND",
      message: "Formato da questão inferido como discursiva por ausência de marcadores explícitos. Revise o tipo.",
      page: firstPage,
    });
  }

  const uncertainLines = uncertainExtractionLines(rawBlockText);
  if (uncertainLines.length > 0) {
    warnings.push({
      code: "FORMULA_UNCERTAIN",
      message: `Trecho com fórmulas ou símbolos incertos (${uncertainLines.length} linha(s)). Revise cuidadosamente.`,
      page: firstPage,
    });
  }

  if (pageConfidence !== undefined && pageConfidence < IMPORT_LIMITS.lowOcrConfidenceThreshold) {
    warnings.push({
      code: "OCR_LOW_CONFIDENCE",
      message: `Confiança de OCR baixa (${Math.round(pageConfidence)}%) na página ${firstPage ?? 1}.`,
      page: firstPage,
    });
  }

  let attachedSuggestion: SuggestedAnswerKey | undefined;
  if (suggestion) {
    attachedSuggestion = { ...suggestion, approved: false, applied: false };
    // Check compatibility with detected kind; mark ambiguous if inconsistent
    if (kind === "single_choice" && !/^[A-E]$/.test(attachedSuggestion.normalizedValue)) {
      attachedSuggestion.ambiguous = true;
    } else if (kind === "true_false" && !/^[VFE]$/.test(attachedSuggestion.normalizedValue)) {
      attachedSuggestion.ambiguous = true;
    }
    warnings.push({
      code: attachedSuggestion.ambiguous ? "AMBIGUOUS_ANSWER_KEY" : "ANSWER_KEY_UNVERIFIED",
      message: attachedSuggestion.ambiguous
        ? `Gabarito sugerido ambíguo ("${attachedSuggestion.rawValue}") — revisão manual obrigatória.`
        : `Gabarito sugerido "${attachedSuggestion.rawValue}" (${attachedSuggestion.sourceReference ?? "final do documento"}) aguarda revisão manual.`,
      page: attachedSuggestion.sourcePage,
    });
  }

  return {
    tempId: `cand-${index + 1}-${questionNumber ?? "x"}`,
    index,
    questionNumber,
    selected: true,
    draft: built.draft,
    sourcePage: firstPage,
    sourceExcerpt: rawBlockText.slice(0, 1500),
    sourceLines: { start: firstLine, end: lastLine },
    confidence: pageConfidence,
    warnings,
    incomplete: built.incomplete,
    missingFields: built.missingFields,
    suggestedAnswerKey: attachedSuggestion,
    fingerprint: "",
    duplicates: [],
    reviewed: false,
  };
}

/**
 * Segmenta páginas extraídas em `CandidateQuestion[]` de forma 100% determinística.
 */
export function segmentPagesToCandidates(
  pages: readonly ExtractedSourcePage[],
  defaults: ImportBatchDefaults = DEFAULT_IMPORT_BATCH_DEFAULTS,
  fileId?: string,
): { candidates: CandidateQuestion[]; truncated: boolean } {
  const flatLines: LineWithPage[] = [];
  const confidenceByPage = new Map<number, number | undefined>();
  const imagePages = new Set(pages.filter((page) => page.imageCount > 0 || page.warnings.some((warning) => warning.code === "IMAGE_NOT_EXTRACTED")).map((page) => page.page));

  const postprocess = (candidate: CandidateQuestion, lines: readonly LineWithPage[]) => {
    const covered = new Set(lines.map(line => line.page));
    for (const source of pages) {
      if (covered.has(source.page) && source.moneyRows?.length) {
        candidate.draft.prompt = restoreMoneyRows(candidate.draft.prompt, source.moneyRows);
      }
    }
    const visualCue = /\b(?:tabelas?|quadros?|figuras?|gr[aá]ficos?|imagem|imagens|ilustra[cç][aã]o|a seguir|abaixo)\b/iu;
    // Prefer the continuation page when the opening page also has header artwork.
    const illustrated = [...covered].filter(page => imagePages.has(page));
    const page = illustrated.find(number => number !== candidate.sourcePage) ?? illustrated[0];
    if (page !== undefined && visualCue.test(candidate.draft.prompt)) candidate.warnings.push({
      code: "IMAGE_NOT_EXTRACTED",
      message: "Tabela/imagem incorporada detectada no PDF — revise os dados visuais antes de salvar",
      page,
    });
    return candidate;
  };

  for (const page of pages) {
    confidenceByPage.set(page.page, page.confidence);
    // Alguns PDFs extraem o marcador de navegação no meio da mesma linha do texto anterior.
    const split = page.text.replace(/(?<!\d)(\d{1,4}\s+marcar\s+para\s+revis[aã]o\b)/giu, "\n$1").split(/\r?\n/);
    for (let i = 0; i < split.length; i += 1) {
      const line = split[i];
      // Common browser print headers/footers are not part of the question text.
      if (/^\s*\d{2}\/\d{2}\/\d{4},\s*\d{2}:\d{2}\s+\S+\s*$/u.test(line) ||
        /^\s*https?:\/\/\S+\s+\d+\/\d+\s*$/iu.test(line)) continue;
      flatLines.push({ page: page.page, lineNumber: i + 1, text: line });
    }
  }

  const answerKey = extractAnswerKeyBlock(flatLines);
  const contentLines =
    answerKey.answerKeyStartGlobalIndex !== null
      ? flatLines.slice(0, answerKey.answerKeyStartGlobalIndex)
      : flatLines;

  // Locate question headers
  const starts: Array<{ index: number; number: string; rest: string }> = [];
  const usesReviewMarkers = contentLines.filter((line) => /^\s*\d{1,4}\s+marcar\s+para\s+revis[aã]o\b/iu.test(line.text)).length >= 2;
  for (let i = 0; i < contentLines.length; i += 1) {
    const match = contentLines[i].text.match(QUESTION_HEADER_RE);
    if (!match) continue;
    if (usesReviewMarkers && !/^\s*\d{1,4}\s+marcar\s+para\s+revis[aã]o\b/iu.test(contentLines[i].text)) continue;
    const number = match[1] ?? match[2] ?? match[3] ?? match[4];
    const rest = match[5] ?? "";
    // Avoid mistaking matching/ordering sub-items (e.g. "1) ..." inside a matching question)
    const prevBlockText = starts.length > 0
      ? contentLines.slice(starts[starts.length - 1].index, i).map((l) => l.text).join("\n")
      : "";
    if (
      match[4] &&
      starts.length > 0 &&
      (MATCHING_CUES_RE.test(prevBlockText) || ORDERING_CUES_RE.test(prevBlockText)) &&
      Number(number) <= 10 &&
      Number(number) <= Number(starts[starts.length - 1].number)
    ) {
      continue;
    }
    starts.push({ index: i, number, rest });
  }

  // Fallback: if no numbered headers exist, split by double blank lines or treat non-empty text as 1 candidate
  const candidates: CandidateQuestion[] = [];
  let truncated = false;

  if (starts.length === 0) {
    const nonEmpty = contentLines.filter((l) => l.text.trim().length > 0);
    if (nonEmpty.length > 0) {
      candidates.push(
        postprocess(classifyAndParseBlock(
          nonEmpty,
          "1",
          "",
          0,
          defaults,
          fileId,
          confidenceByPage.get(nonEmpty[0].page),
          answerKey.byNumber.get("1"),
        ), nonEmpty),
      );
    }
    return { candidates, truncated: false };
  }

  for (let s = 0; s < starts.length; s += 1) {
    if (candidates.length >= IMPORT_LIMITS.maxCandidatesPerBatch) {
      truncated = true;
      break;
    }
    const start = starts[s];
    const end = s + 1 < starts.length ? starts[s + 1].index : contentLines.length;
    const slice = contentLines.slice(start.index, end);
    const suggestion = answerKey.byNumber.get(start.number);
    candidates.push(
      postprocess(classifyAndParseBlock(
        slice,
        start.number,
        start.rest,
        s,
        defaults,
        fileId,
        confidenceByPage.get(slice[0]?.page ?? 1),
        suggestion,
      ), slice),
    );
  }

  return { candidates, truncated };
}
