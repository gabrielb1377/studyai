/**
 * EX-1C.2: Parser e validação de templates estruturados JSON e CSV para os 10 formatos do EX-1A.
 * Nunca inventa respostas ou rubricas ausentes; questões incompletas permanecem editáveis.
 */

import type { QuestionInput } from "../authoring";
import { difficulties, examStyles, questionKinds, type Difficulty, type ExamStyle, type QuestionKind } from "../contracts";
import { createDefaultQuestion, splitUnitsEvenly } from "../labels";
import {
  IMPORT_LIMITS,
  type CandidateQuestion,
  type ImportBatchDefaults,
  type ImportWarning,
  type StructuredImportRow,
} from "./contracts";
import { DEFAULT_IMPORT_BATCH_DEFAULTS } from "./questionSegmenter";

export const JSON_IMPORT_TEMPLATE = JSON.stringify(
  {
    version: "1",
    defaults: {
      discipline: "Matemática",
      topic: "Funções",
      difficulty: "medium",
      style: "enem",
      maxUnits: 100,
    },
    questions: [
      {
        title: "Raiz de função afim",
        kind: "single_choice",
        prompt: "Qual é a raiz da função f(x) = 2x - 6?",
        options: ["x = 1", "x = 2", "x = 3", "x = 6"],
        correct: "C",
        explanation: "Resolvendo 2x - 6 = 0 obtemos x = 3.",
      },
      {
        title: "Conceito de função injetora",
        kind: "true_false",
        prompt: "Toda função estritamente crescente em R é injetora.",
        correct: true,
      },
    ],
  },
  null,
  2,
);

export const CSV_IMPORT_TEMPLATE = [
  "title,kind,prompt,discipline,topics,difficulty,style,maxUnits,options,correct,explanation",
  '"Raiz de função afim","single_choice","Qual é a raiz de f(x) = 2x - 6?","Matemática","Funções","medium","enem",100,"x = 1|x = 2|x = 3|x = 6","C","2x - 6 = 0 => x = 3"',
  '"Conceito de função injetora","true_false","Toda função estritamente crescente em R é injetora.","Matemática","Funções","easy","college",100,"","true",""',
].join("\n");

export type StructuredParseResult = {
  candidates: CandidateQuestion[];
  warnings: ImportWarning[];
  truncated: boolean;
};

function isQuestionKind(v: unknown): v is QuestionKind {
  return typeof v === "string" && (questionKinds as readonly string[]).includes(v);
}

function isDifficulty(v: unknown): v is Difficulty {
  return typeof v === "string" && (difficulties as readonly string[]).includes(v);
}

function isExamStyle(v: unknown): v is ExamStyle {
  return typeof v === "string" && (examStyles as readonly string[]).includes(v);
}

function splitPipe(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeLetterToIndex(token: string): number | null {
  const clean = token.trim().toUpperCase();
  if (/^[A-Z]$/.test(clean)) return clean.charCodeAt(0) - 65;
  return null;
}

function rowToCandidate(
  row: StructuredImportRow,
  index: number,
  defaults: ImportBatchDefaults,
  sourceRef: string,
  fileId?: string,
): CandidateQuestion {
  const warnings: ImportWarning[] = [];
  const missingFields: string[] = [];

  const kind: QuestionKind = isQuestionKind(row.kind) ? row.kind : "single_choice";
  if (row.kind && !isQuestionKind(row.kind)) {
    warnings.push({
      code: "AMBIGUOUS_KIND",
      message: `Tipo "${String(row.kind)}" não reconhecido; convertido para revisão.`,
      line: index + 1,
    });
  }

  const prompt = typeof row.prompt === "string" ? row.prompt.trim() : "";
  if (!prompt) missingFields.push("Enunciado ausente");

  const title =
    (typeof row.title === "string" && row.title.trim()) ||
    `Questão ${index + 1}${prompt ? ` — ${prompt.slice(0, 60)}` : ""}`;
  const discipline = (typeof row.discipline === "string" && row.discipline.trim()) || defaults.discipline || "Geral";
  const topics =
    Array.isArray(row.topics) && row.topics.length > 0
      ? row.topics.map((t) => String(t).trim()).filter(Boolean)
      : defaults.topic
        ? [defaults.topic]
        : ["Importado"];
  const tags =
    Array.isArray(row.tags) && row.tags.length > 0
      ? row.tags.map((t) => String(t).trim()).filter(Boolean)
      : ["importado-ex1c"];
  const difficulty: Difficulty = isDifficulty(row.difficulty) ? row.difficulty : defaults.difficulty;
  const style: ExamStyle = isExamStyle(row.style) ? row.style : defaults.style;
  const maxUnits =
    typeof row.maxUnits === "number" && Number.isFinite(row.maxUnits) && row.maxUnits >= 1
      ? Math.round(row.maxUnits)
      : defaults.maxUnits || 100;

  const base = createDefaultQuestion(kind);
  const common = {
    title: title.slice(0, 160),
    discipline,
    topics,
    tags,
    difficulty,
    style,
    maxUnits,
    prompt,
    assets: [],
    provenance: {
      kind: "import" as const,
      ...(fileId ? { fileId } : {}),
      reference: `${sourceRef}, item ${index + 1}`,
    },
  };

  const explanation = typeof row.explanation === "string" && row.explanation.trim() ? row.explanation.trim() : undefined;
  let draft: QuestionInput;

  switch (kind) {
    case "single_choice": {
      const rawOpts = Array.isArray(row.options) ? row.options.map((o) => String(o).trim()).filter(Boolean) : [];
      const options =
        rawOpts.length >= 2
          ? rawOpts.map((text, idx) => ({ id: String.fromCharCode(97 + idx), text }))
          : [
              { id: "a", text: rawOpts[0] ?? "" },
              { id: "b", text: "" },
            ];
      if (rawOpts.length < 2) missingFields.push("Alternativas incompletas (mínimo 2)");
      let correctId = options[0].id;
      let hasCorrect = false;
      if (typeof row.correct === "string" && row.correct.trim()) {
        const idx = normalizeLetterToIndex(row.correct);
        if (idx !== null && options[idx]) {
          correctId = options[idx].id;
          hasCorrect = true;
        } else {
          const byId = options.find((o) => o.id === row.correct?.toString().trim().toLowerCase());
          if (byId) {
            correctId = byId.id;
            hasCorrect = true;
          }
        }
      }
      if (!hasCorrect) {
        missingFields.push("Alternativa correta não informada");
        warnings.push({
          code: "MISSING_CORRECTION",
          message: "Alternativa correta ausente ou inválida no arquivo estruturado.",
          line: index + 1,
        });
      }
      draft = {
        ...base,
        ...common,
        kind: "single_choice",
        fields: { options },
        correction: { correctId, ...(explanation ? { explanation } : {}) },
      };
      break;
    }

    case "multiple_choice": {
      const rawOpts = Array.isArray(row.options) ? row.options.map((o) => String(o).trim()).filter(Boolean) : [];
      const options =
        rawOpts.length >= 2
          ? rawOpts.map((text, idx) => ({ id: String.fromCharCode(97 + idx), text }))
          : [
              { id: "a", text: rawOpts[0] ?? "" },
              { id: "b", text: "" },
            ];
      if (rawOpts.length < 2) missingFields.push("Alternativas incompletas (mínimo 2)");
      const rawCorrect = Array.isArray(row.correct)
        ? row.correct.map(String)
        : typeof row.correct === "string"
          ? row.correct.split(/[,|;]/).map((s) => s.trim()).filter(Boolean)
          : [];
      const validIds = rawCorrect
        .map((c) => {
          const idx = normalizeLetterToIndex(c);
          return idx !== null && options[idx] ? options[idx].id : c.toLowerCase();
        })
        .filter((id) => options.some((o) => o.id === id));
      const finalIds = validIds.length > 0 ? Array.from(new Set(validIds)) : [options[0].id];
      if (validIds.length === 0) {
        missingFields.push("Alternativas corretas não informadas");
        warnings.push({
          code: "MISSING_CORRECTION",
          message: "Nenhuma alternativa correta informada para múltipla escolha.",
          line: index + 1,
        });
      }
      const units = splitUnitsEvenly(maxUnits, finalIds.length);
      draft = {
        ...base,
        ...common,
        kind: "multiple_choice",
        fields: { options },
        correction: {
          correct: finalIds.map((optionId, i) => ({ optionId, units: units[i] })),
          partial: true,
          ...(explanation ? { explanation } : {}),
        },
      };
      break;
    }

    case "true_false": {
      let parsedBool: boolean | undefined;
      if (typeof row.correct === "boolean") parsedBool = row.correct;
      else if (typeof row.correct === "string") {
        const c = row.correct.trim().toLowerCase();
        if (["true", "v", "verdadeiro", "certo", "1"].includes(c)) parsedBool = true;
        if (["false", "f", "falso", "errado", "0"].includes(c)) parsedBool = false;
      }
      if (parsedBool === undefined) {
        missingFields.push("Gabarito V/F não informado");
        warnings.push({ code: "MISSING_CORRECTION", message: "Informe se a afirmação é Verdadeira ou Falsa.", line: index + 1 });
      }
      draft = {
        ...base,
        ...common,
        kind: "true_false",
        fields: {},
        correction: { correct: parsedBool ?? true, ...(explanation ? { explanation } : {}) },
      };
      break;
    }

    case "matching": {
      const leftRaw = Array.isArray(row.left) ? row.left.map(String).filter(Boolean) : [];
      const rightRaw = Array.isArray(row.right) ? row.right.map(String).filter(Boolean) : [];
      const count = Math.max(2, Math.min(leftRaw.length, rightRaw.length));
      const left = Array.from({ length: count }, (_, i) => ({ id: `l${i + 1}`, text: leftRaw[i] ?? "" }));
      const right = Array.from({ length: count }, (_, i) => ({ id: `r${i + 1}`, text: rightRaw[i] ?? "" }));
      if (leftRaw.length < 2 || rightRaw.length < 2) missingFields.push("Colunas de associação incompletas");
      const units = splitUnitsEvenly(maxUnits, count);
      draft = {
        ...base,
        ...common,
        kind: "matching",
        fields: { left, right },
        correction: {
          pairs: left.map((l, i) => ({ leftId: l.id, rightId: right[i].id, units: units[i] })),
          partial: true,
          ...(explanation ? { explanation } : {}),
        },
      };
      break;
    }

    case "ordering": {
      const itemsRaw = Array.isArray(row.order) ? row.order.map(String).filter(Boolean) : [];
      const entries =
        itemsRaw.length >= 2
          ? itemsRaw.map((text, i) => ({ id: `o${i + 1}`, text }))
          : [
              { id: "o1", text: itemsRaw[0] ?? "" },
              { id: "o2", text: "" },
            ];
      if (itemsRaw.length < 2) missingFields.push("Itens para ordenação incompletos");
      const units = splitUnitsEvenly(maxUnits, entries.length);
      draft = {
        ...base,
        ...common,
        kind: "ordering",
        fields: { entries },
        correction: {
          order: entries.map((e, i) => ({ entryId: e.id, units: units[i] })),
          partial: true,
          ...(explanation ? { explanation } : {}),
        },
      };
      break;
    }

    case "fill_blank": {
      const blanksRaw = Array.isArray(row.blanks) ? row.blanks.map(String).filter(Boolean) : [];
      const count = Math.max(1, blanksRaw.length);
      const blanks = Array.from({ length: count }, (_, i) => ({ id: `b${i + 1}`, text: `Lacuna ${i + 1}` }));
      const acceptedRaw = Array.isArray(row.correct)
        ? row.correct.map(String)
        : typeof row.correct === "string" && row.correct.trim()
          ? splitPipe(row.correct)
          : blanksRaw;
      if (acceptedRaw.length === 0) missingFields.push("Respostas das lacunas ausentes");
      const units = splitUnitsEvenly(maxUnits, count);
      draft = {
        ...base,
        ...common,
        kind: "fill_blank",
        fields: { blanks },
        correction: {
          answers: blanks.map((b, i) => ({
            blankId: b.id,
            accepted: acceptedRaw[i] ? [acceptedRaw[i]] : [""],
            units: units[i],
          })),
          partial: true,
          ...(explanation ? { explanation } : {}),
        },
      };
      break;
    }

    case "short_answer": {
      const accepted = Array.isArray(row.correct)
        ? row.correct.map(String).filter(Boolean)
        : typeof row.correct === "string" && row.correct.trim()
          ? splitPipe(row.correct)
          : [];
      if (accepted.length === 0) missingFields.push("Respostas aceitas ausentes");
      draft = {
        ...base,
        ...common,
        kind: "short_answer",
        fields: row.hint ? { hint: row.hint } : {},
        correction: { accepted: accepted.length > 0 ? accepted : [""], ...(explanation ? { explanation } : {}) },
      };
      break;
    }

    case "calculation": {
      const value =
        typeof row.correct === "number"
          ? row.correct
          : typeof row.correct === "string" && row.correct.trim()
            ? Number(row.correct.replace(",", "."))
            : Number.NaN;
      if (!Number.isFinite(value)) missingFields.push("Valor numérico esperado ausente");
      const tolerance =
        typeof row.tolerance === "number" && Number.isFinite(row.tolerance) && row.tolerance >= 0
          ? row.tolerance
          : 0;
      draft = {
        ...base,
        ...common,
        kind: "calculation",
        fields: row.unit ? { unit: row.unit } : {},
        correction: { value: Number.isFinite(value) ? value : 0, tolerance, ...(explanation ? { explanation } : {}) },
      };
      break;
    }

    case "programming": {
      const ref = typeof row.reference === "string" ? row.reference.trim() : "";
      if (!ref) missingFields.push("Referência de programação ausente");
      draft = {
        ...base,
        ...common,
        kind: "programming",
        fields: { language: row.language?.trim() || "pseudocode" },
        correction: {
          reference: ref,
          rubric: [{ id: "c1", description: ref ? "Solução aderente à referência" : "", maxUnits }],
          ...(explanation ? { explanation } : {}),
        },
      };
      break;
    }

    case "essay":
    default: {
      const ref = typeof row.reference === "string" ? row.reference.trim() : "";
      if (!ref) missingFields.push("Referência discursiva ausente");
      draft = {
        ...base,
        ...common,
        kind: "essay",
        fields: row.hint ? { hint: row.hint } : {},
        correction: {
          reference: ref,
          rubric: [{ id: "c1", description: ref ? "Domínio conceitual e clareza" : "", maxUnits }],
          ...(explanation ? { explanation } : {}),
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
      line: index + 1,
    });
  }

  return {
    tempId: `struct-${index + 1}`,
    index,
    questionNumber: String(index + 1),
    selected: true,
    draft,
    sourcePage: 1,
    sourceExcerpt: `${title}\n${prompt}`.trim().slice(0, 1200),
    sourceLines: { start: index + 1, end: index + 1 },
    warnings,
    incomplete,
    missingFields,
    fingerprint: "",
    duplicates: [],
    reviewed: false,
  };
}

export function parseStructuredJson(
  text: string,
  batchDefaults: ImportBatchDefaults = DEFAULT_IMPORT_BATCH_DEFAULTS,
  fileId?: string,
): StructuredParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("JSON inválido: verifique a sintaxe do arquivo antes de importar.");
  }

  let rows: unknown[];
  let mergedDefaults = { ...batchDefaults };

  if (Array.isArray(parsed)) {
    rows = parsed;
  } else if (parsed && typeof parsed === "object" && Array.isArray((parsed as { questions?: unknown }).questions)) {
    const obj = parsed as { questions: unknown[]; defaults?: Partial<ImportBatchDefaults> };
    rows = obj.questions;
    if (obj.defaults && typeof obj.defaults === "object") {
      mergedDefaults = {
        discipline: obj.defaults.discipline?.trim() || mergedDefaults.discipline,
        topic: obj.defaults.topic?.trim() || mergedDefaults.topic,
        difficulty: isDifficulty(obj.defaults.difficulty) ? obj.defaults.difficulty : mergedDefaults.difficulty,
        style: isExamStyle(obj.defaults.style) ? obj.defaults.style : mergedDefaults.style,
        maxUnits:
          typeof obj.defaults.maxUnits === "number" && obj.defaults.maxUnits >= 1
            ? Math.round(obj.defaults.maxUnits)
            : mergedDefaults.maxUnits,
      };
    }
  } else {
    throw new Error('JSON fora do template esperado: informe um array ou um objeto com a propriedade "questions".');
  }

  if (rows.length === 0) {
    throw new Error("O arquivo JSON não contém nenhuma questão.");
  }

  const truncated = rows.length > IMPORT_LIMITS.maxCandidatesPerBatch;
  const limited = rows.slice(0, IMPORT_LIMITS.maxCandidatesPerBatch);
  const warnings: ImportWarning[] = truncated
    ? [{ code: "TRUNCATED_SOURCE", message: `Lote limitado a ${IMPORT_LIMITS.maxCandidatesPerBatch} questões por importação.` }]
    : [];

  const candidates = limited.map((item, idx) => {
    if (!item || typeof item !== "object") {
      return rowToCandidate({ prompt: "" }, idx, mergedDefaults, "JSON", fileId);
    }
    return rowToCandidate(item as StructuredImportRow, idx, mergedDefaults, "JSON", fileId);
  });

  return { candidates, warnings, truncated };
}

/** Parser RFC-4180 minimalista para CSV com aspas, quebras de linha e separador vírgula ou ponto-e-vírgula. */
export function parseCsvMatrix(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "").trim();
  if (!text) return [];
  const firstLine = text.split(/\r?\n/)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function parseStructuredCsv(
  text: string,
  batchDefaults: ImportBatchDefaults = DEFAULT_IMPORT_BATCH_DEFAULTS,
  fileId?: string,
): StructuredParseResult {
  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) {
    throw new Error("CSV inválido: é necessário um cabeçalho e ao menos uma linha de questão.");
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  if (!headers.includes("prompt") && !headers.includes("enunciado")) {
    throw new Error('CSV fora do template esperado: coluna obrigatória "prompt" (ou "enunciado") ausente.');
  }

  const dataRows = matrix.slice(1);
  const truncated = dataRows.length > IMPORT_LIMITS.maxCandidatesPerBatch;
  const limited = dataRows.slice(0, IMPORT_LIMITS.maxCandidatesPerBatch);
  const warnings: ImportWarning[] = truncated
    ? [{ code: "TRUNCATED_SOURCE", message: `Lote limitado a ${IMPORT_LIMITS.maxCandidatesPerBatch} questões por importação.` }]
    : [];

  const getCol = (cells: string[], ...names: string[]) => {
    for (const name of names) {
      const idx = headers.indexOf(name);
      if (idx >= 0 && cells[idx] !== undefined) return cells[idx].trim();
    }
    return "";
  };

  const candidates = limited.map((cells, idx) => {
    const maxUnitsRaw = Number(getCol(cells, "maxunits", "unidades"));
    const tolRaw = Number(getCol(cells, "tolerance", "tolerancia").replace(",", "."));
    const row: StructuredImportRow = {
      title: getCol(cells, "title", "titulo") || undefined,
      kind: (getCol(cells, "kind", "tipo") || undefined) as QuestionKind | undefined,
      prompt: getCol(cells, "prompt", "enunciado"),
      discipline: getCol(cells, "discipline", "disciplina") || undefined,
      topics: splitPipe(getCol(cells, "topics", "topicos", "tema")),
      tags: splitPipe(getCol(cells, "tags")),
      difficulty: (getCol(cells, "difficulty", "dificuldade") || undefined) as Difficulty | undefined,
      style: (getCol(cells, "style", "estilo") || undefined) as ExamStyle | undefined,
      maxUnits: Number.isFinite(maxUnitsRaw) && maxUnitsRaw >= 1 ? maxUnitsRaw : undefined,
      options: splitPipe(getCol(cells, "options", "alternativas")),
      correct: getCol(cells, "correct", "gabarito") || undefined,
      blanks: splitPipe(getCol(cells, "blanks", "lacunas")),
      left: splitPipe(getCol(cells, "left", "coluna_a")),
      right: splitPipe(getCol(cells, "right", "coluna_b")),
      order: splitPipe(getCol(cells, "order", "ordem")),
      unit: getCol(cells, "unit", "unidade") || undefined,
      tolerance: Number.isFinite(tolRaw) && tolRaw >= 0 ? tolRaw : undefined,
      language: getCol(cells, "language", "linguagem") || undefined,
      hint: getCol(cells, "hint", "dica") || undefined,
      reference: getCol(cells, "reference", "referencia") || undefined,
      explanation: getCol(cells, "explanation", "explicacao") || undefined,
    };
    return rowToCandidate(row, idx, batchDefaults, "CSV", fileId);
  });

  return { candidates, warnings, truncated };
}
