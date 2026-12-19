import type { PDFFont, PDFPage, RGB } from "pdf-lib";
import { formatUnits, questionKindLabels } from "../labels";
import type { QuestionInput } from "../authoring";
import type {
  ExamExportFormat,
  ExamExportMode,
  ExportLimitationWarning,
  PublishedExamItemSnapshot,
  PublishedExamVersionDetail,
  RetainedAssetStatus,
} from "./contracts";

export type ResolvedExportAsset = {
  fileId: string;
  hash: string;
  mimeType: string;
  bytes: Uint8Array;
};

export const MAX_EMBEDDED_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_EMBEDDED_IMAGE_BYTES = 25 * 1024 * 1024;
export const EMBEDDABLE_IMAGE_MIMES = new Set(["image/png", "image/jpeg"]);

const TYPOGRAPHIC_SAFE_MAP: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2026": "...",
  "\u00A0": " ",
  "\u2212": "-", // minus sign
  "\u2022": "\u00B7", // bullet -> middle dot (WinAnsi)
  "\u03BC": "\u00B5", // Greek small mu -> micro sign (WinAnsi, visually identical)
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  "\u2070": "0",
  "\u2074": "4",
  "\u2075": "5",
  "\u2076": "6",
  "\u2077": "7",
  "\u2078": "8",
  "\u2079": "9",
  "\u207A": "+",
  "\u207B": "-",
  "\u207C": "=",
  "\u207D": "(",
  "\u207E": ")",
  "\u207F": "n",
  "\u2071": "i",
};

const SUBSCRIPT_MAP: Record<string, string> = {
  "\u2080": "0",
  "\u2081": "1",
  "\u2082": "2",
  "\u2083": "3",
  "\u2084": "4",
  "\u2085": "5",
  "\u2086": "6",
  "\u2087": "7",
  "\u2088": "8",
  "\u2089": "9",
  "\u208A": "+",
  "\u208B": "-",
  "\u208C": "=",
  "\u208D": "(",
  "\u208E": ")",
};

/**
 * Conjunto exato de símbolos Unicode matemáticos, lógicos e gregos suportados
 * nativamente pela fonte padrão PDF Type-1 `StandardFonts.Symbol` no `pdf-lib`.
 */
const PDF_SYMBOL_GLYPHS = new Set(
  "∑∏∫√∞≈≤≥≠≡∂∇∀∃∈∉⊂⊃⊆⊇∪∩∅∧∨→←↑↓↔⇒⇐⇑⇓⇔αβγδεζηθικλμνξοπρστυφχψωΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ′″∠⊥∝⊕⊗⋅∗∼≅∴",
);

function isWinAnsiChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || code === 0x09 || code === 0x0a || code === 0x0d;
}

export function findUnsupportedPdfChars(text: string): string[] {
  const unsupported = new Set<string>();
  for (const ch of text ?? "") {
    if (ch === "\n" || ch === "\r" || ch === "\t") continue;
    const mapped = TYPOGRAPHIC_SAFE_MAP[ch] ?? ch;
    if (mapped.length > 1 && [...mapped].every(isWinAnsiChar)) continue;
    if (isWinAnsiChar(mapped)) continue;
    if (PDF_SYMBOL_GLYPHS.has(mapped)) continue;
    if (mapped in SUPERSCRIPT_MAP || mapped in SUBSCRIPT_MAP) continue;
    unsupported.add(ch);
  }
  return [...unsupported];
}

export function analyzeExportLimitations(input: {
  title: string;
  instructions: string;
  texts: readonly string[];
  mediaAssets: readonly RetainedAssetStatus[];
}): ExportLimitationWarning[] {
  const warnings: ExportLimitationWarning[] = [];
  const seenFiles = new Set<string>();

  for (const asset of input.mediaAssets) {
    const key = `${asset.fileId}:${asset.hash}`;
    if (seenFiles.has(key)) continue;
    seenFiles.add(key);

    if (!asset.available) {
      warnings.push({
        code: "MEDIA_UNAVAILABLE",
        fileId: asset.fileId,
        kind: asset.kind,
        message: `Anexo "${asset.alternative}" indisponível (${asset.issue ?? "arquivo ausente"}); não poderá ser incorporado na exportação.`,
      });
      continue;
    }

    if (asset.kind !== "image") {
      warnings.push({
        code: "MEDIA_NOT_EMBEDDABLE_IN_PDF",
        fileId: asset.fileId,
        kind: asset.kind,
        message: `Anexo de ${asset.kind === "audio" ? "áudio" : "vídeo"} "${asset.alternative}" não pode ser reproduzido em PDF impresso; a exportação registrará uma referência explícita ao ambiente digital.`,
      });
    } else if (asset.mimeType && !EMBEDDABLE_IMAGE_MIMES.has(asset.mimeType.toLowerCase())) {
      warnings.push({
        code: "MEDIA_NOT_EMBEDDABLE_IN_PDF",
        fileId: asset.fileId,
        kind: asset.kind,
        message: `Imagem "${asset.alternative}" (${asset.mimeType}) não é PNG/JPEG e não será incorporada graficamente no PDF; converta para PNG ou JPEG se precisar da imagem impressa.`,
      });
    }
  }

  const allText = [input.title, input.instructions, ...input.texts].join("\n");
  const unsupported = findUnsupportedPdfChars(allText);
  if (unsupported.length > 0) {
    warnings.push({
      code: "UNSUPPORTED_PDF_GLYPHS",
      message: `Caracteres sem suporte nativo nas fontes padrão do PDF (${unsupported.slice(0, 8).join(" ")}): use exportação HTML ou JSON para representação Unicode integral.`,
    });
  }

  return warnings;
}

export function escapeHtml(value: string): string {
  return (value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function examFileStem(title: string, versionNumber: number, mode: ExamExportMode): string {
  const base = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 64) || "prova-studyai";
  return `${base}-v${versionNumber}-${mode === "student" ? "participante" : "gabarito"}`;
}

/** Normaliza apenas metadados WinAnsi do PDF (título/assunto no dicionário Info). */
export function safePdfMetadata(value: string): string {
  let out = "";
  for (const ch of value ?? "") {
    const mapped = TYPOGRAPHIC_SAFE_MAP[ch] ?? ch;
    if (mapped.length > 1 && [...mapped].every(isWinAnsiChar)) {
      out += mapped;
    } else if (isWinAnsiChar(mapped)) {
      out += mapped;
    } else if (mapped in SUPERSCRIPT_MAP) {
      out += `^${SUPERSCRIPT_MAP[mapped]}`;
    } else if (mapped in SUBSCRIPT_MAP) {
      out += `_${SUBSCRIPT_MAP[mapped]}`;
    } else {
      out += " ";
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function summarizeCorrection(question: QuestionInput): string[] {
  const lines: string[] = [];
  switch (question.kind) {
    case "single_choice": {
      const option = question.fields.options.find((opt) => opt.id === question.correction.correctId);
      const idx = question.fields.options.findIndex((opt) => opt.id === question.correction.correctId);
      const letter = idx >= 0 ? `(${String.fromCharCode(65 + idx)}) ` : "";
      lines.push(`Gabarito: ${letter}${option ? option.text : question.correction.correctId}`);
      break;
    }
    case "multiple_choice": {
      const labels = question.correction.correct.map((entry) => {
        const option = question.fields.options.find((opt) => opt.id === entry.optionId);
        const idx = question.fields.options.findIndex((opt) => opt.id === entry.optionId);
        const letter = idx >= 0 ? `(${String.fromCharCode(65 + idx)}) ` : "";
        return `${letter}${option ? option.text : entry.optionId} [${formatUnits(entry.units)}]`;
      });
      lines.push(`Gabarito (${question.correction.partial ? "pontuação parcial" : "tudo ou nada"}): ${labels.join("; ")}`);
      break;
    }
    case "true_false":
      lines.push(`Gabarito: ${question.correction.correct ? "Verdadeiro" : "Falso"}`);
      break;
    case "matching": {
      const pairs = question.correction.pairs.map((pair) => {
        const left = question.fields.left.find((l) => l.id === pair.leftId)?.text ?? pair.leftId;
        const right = question.fields.right.find((r) => r.id === pair.rightId)?.text ?? pair.rightId;
        return `${left} → ${right} [${formatUnits(pair.units)}]`;
      });
      lines.push(`Pares corretos: ${pairs.join("; ")}`);
      break;
    }
    case "ordering": {
      const ordered = question.correction.order.map((entry, idx) => {
        const label = question.fields.entries.find((e) => e.id === entry.entryId)?.text ?? entry.entryId;
        return `${idx + 1}. ${label}`;
      });
      lines.push(`Ordem correta: ${ordered.join(" → ")}`);
      break;
    }
    case "fill_blank": {
      const answers = question.correction.answers.map((entry) => {
        const blank = question.fields.blanks.find((b) => b.id === entry.blankId)?.text ?? entry.blankId;
        return `${blank}: ${entry.accepted.join(" / ")} [${formatUnits(entry.units)}]`;
      });
      lines.push(`Lacunas aceitas: ${answers.join("; ")}`);
      break;
    }
    case "short_answer":
      lines.push(`Respostas aceitas: ${question.correction.accepted.join(" | ")}`);
      break;
    case "calculation":
      lines.push(
        `Valor esperado: ${question.correction.value}${question.fields.unit ? ` ${question.fields.unit}` : ""} (tolerância ± ${question.correction.tolerance})`,
      );
      if (question.correction.rubric?.length) {
        lines.push(`Rubrica: ${question.correction.rubric.map((r) => `${r.description} (${formatUnits(r.maxUnits)})`).join("; ")}`);
      }
      break;
    case "essay":
    case "programming":
      lines.push(`Referência: ${question.correction.reference}`);
      lines.push(`Rubrica: ${question.correction.rubric.map((r) => `${r.description} (${formatUnits(r.maxUnits)})`).join("; ")}`);
      break;
  }

  if (question.correction.explanation) {
    lines.push(`Explicação: ${question.correction.explanation}`);
  }
  if (question.correction.justification) {
    lines.push(
      `Critérios da justificativa: ${question.correction.justification.rubric
        .map((r) => `${r.description} (${formatUnits(r.maxUnits)})`)
        .join("; ")}`,
    );
  }
  return lines;
}

type PromptSegment =
  | { kind: "paragraph"; text: string }
  | { kind: "code"; language: string; lines: string[] };

/** Separa enunciados em parágrafos normais e blocos cercados (código/diagramas Mermaid/ASCII). */
function parsePromptSegments(prompt: string): PromptSegment[] {
  const normalized = (prompt ?? "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const segments: PromptSegment[] = [];
  let paragraphBuf: string[] = [];
  let inCode = false;
  let codeLang = "";
  let codeLines: string[] = [];

  const flushParagraph = () => {
    const joined = paragraphBuf.join("\n").trim();
    if (joined) segments.push({ kind: "paragraph", text: joined });
    paragraphBuf = [];
  };

  for (const line of lines) {
    const fence = /^```([a-zA-Z0-9_-]*)\s*$/.exec(line.trim());
    if (fence) {
      if (!inCode) {
        flushParagraph();
        inCode = true;
        codeLang = fence[1] || "";
        codeLines = [];
      } else {
        segments.push({ kind: "code", language: codeLang, lines: codeLines });
        inCode = false;
        codeLang = "";
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
    } else if (line.trim() === "") {
      flushParagraph();
    } else {
      paragraphBuf.push(line);
    }
  }

  if (inCode && codeLines.length > 0) {
    segments.push({ kind: "code", language: codeLang, lines: codeLines });
  } else {
    flushParagraph();
  }
  return segments.length ? segments : [{ kind: "paragraph", text: normalized }];
}

function participantAnswerSpec(item: PublishedExamItemSnapshot): {
  lines: string[];
  ruledLines: number;
  codeBoxLines: number;
  justificationLines: number;
} {
  const q = item.question;
  const lines: string[] = [];
  let ruledLines = 0;
  let codeBoxLines = 0;

  switch (q.kind) {
    case "single_choice":
      q.fields.options.forEach((opt, i) => {
        lines.push(`( ) ${String.fromCharCode(65 + i)}) ${opt.text}`);
      });
      break;
    case "multiple_choice":
      lines.push("Marque todas as alternativas corretas:");
      q.fields.options.forEach((opt, i) => {
        lines.push(`[ ] ${String.fromCharCode(65 + i)}) ${opt.text}`);
      });
      break;
    case "true_false":
      lines.push("( ) Verdadeiro      ( ) Falso");
      break;
    case "matching":
      lines.push("Coluna A:");
      q.fields.left.forEach((l, i) => lines.push(`  ${i + 1}. ${l.text}`));
      lines.push("Coluna B:");
      q.fields.right.forEach((r, i) => lines.push(`  ${String.fromCharCode(65 + i)}. ${r.text}`));
      lines.push(
        `Associação: ${q.fields.left.map((_, i) => `${i + 1} → (   )`).join("    ")}`,
      );
      break;
    case "ordering":
      lines.push("Numere os itens na ordem correta (1 a " + q.fields.entries.length + "):");
      q.fields.entries.forEach((e) => lines.push(`(   ) ${e.text}`));
      break;
    case "fill_blank":
      lines.push("Complete as lacunas:");
      q.fields.blanks.forEach((b, i) => lines.push(`  ${i + 1}. ${b.text}: ______________________________`));
      break;
    case "short_answer":
      if (q.fields.hint) lines.push(`Orientação: ${q.fields.hint}`);
      lines.push("Resposta:");
      ruledLines = 3;
      break;
    case "essay":
      if (q.fields.hint) lines.push(`Orientação: ${q.fields.hint}`);
      lines.push("Desenvolvimento da resposta discursiva:");
      ruledLines = 8;
      break;
    case "calculation":
      lines.push("Desenvolvimento dos cálculos:");
      ruledLines = 4;
      lines.push(`Resposta final${q.fields.unit ? ` (${q.fields.unit})` : ""}: ____________________________`);
      break;
    case "programming":
      lines.push(`Espaço para implementação${q.fields.language ? ` (${q.fields.language})` : ""}:`);
      codeBoxLines = 8;
      break;
  }

  return {
    lines,
    ruledLines,
    codeBoxLines,
    justificationLines: q.justificationPrompt ? 4 : 0,
  };
}

/**
 * Projeção JSON estritamente separada:
 * - `student`: omitido qualquer ID interno (`examId`, `versionId`, `item.id`, `questionVersionId`,
 *   `sourceRevision`, `fileId`, `hash`, `provenance`, `releaseNotes`), gabarito, rubrica ou explicação.
 * - `answer_key`: inclui metadados completos do autor, gabarito, rubricas, proveniência e hash SHA-256.
 */
export function buildExportJsonPayload(version: PublishedExamVersionDetail, mode: ExamExportMode): Record<string, unknown> {
  if (mode === "student") {
    return {
      schema: "studyai-exam-version/v1",
      mode: "student",
      versionNumber: version.versionNumber,
      title: version.title,
      instructions: version.instructions,
      totalUnits: version.totalUnits,
      questionCount: version.questionCount,
      items: version.items.map((item, idx) => ({
        number: idx + 1,
        maxUnits: item.maxUnits,
        question: {
          kind: item.question.kind,
          prompt: item.question.prompt,
          difficulty: item.question.difficulty,
          fields: item.question.fields,
          justificationPrompt: item.question.justificationPrompt,
          assets: item.question.assets.map((asset) => ({
            kind: asset.kind,
            alternative: asset.alternative,
          })),
        },
      })),
    };
  }

  return {
    schema: "studyai-exam-version/v1",
    mode: "answer_key",
    examId: version.examId,
    versionId: version.id,
    versionNumber: version.versionNumber,
    sourceRevision: version.sourceRevision,
    publishedAt: version.createdAt,
    contentHash: version.contentHash,
    title: version.title,
    instructions: version.instructions,
    releaseNotes: version.releaseNotes,
    totalUnits: version.totalUnits,
    questionCount: version.questionCount,
    mediaAssets: version.mediaAssets,
    items: version.items.map((item, idx) => ({
      number: idx + 1,
      id: item.id,
      questionVersionId: item.questionVersionId,
      maxUnits: item.maxUnits,
      question: item.authorQuestion ?? item.question,
    })),
  };
}

export function renderExportHtml(
  version: PublishedExamVersionDetail,
  mode: ExamExportMode,
  resolvedAssets?: ReadonlyMap<string, ResolvedExportAsset>,
): string {
  const editionLabel = mode === "student" ? "Caderno do Participante" : "Gabarito do Autor (Privado)";
  const summaryLine = mode === "student"
    ? `${version.questionCount} ${version.questionCount === 1 ? "questão" : "questões"} · ${formatUnits(version.totalUnits)}`
    : `${version.questionCount} ${version.questionCount === 1 ? "questão" : "questões"} · ${formatUnits(version.totalUnits)} · Revisão fonte ${version.sourceRevision}`;

  const itemsHtml = version.items
    .map((item, idx) => {
      const promptHtml = parsePromptSegments(item.question.prompt)
        .map((seg) => {
          if (seg.kind === "code") {
            const label = seg.language ? `<div class="code-lang">${escapeHtml(seg.language)}</div>` : "";
            return `<div class="code-block">${label}<pre><code>${escapeHtml(seg.lines.join("\n"))}</code></pre></div>`;
          }
          return `<p class="prompt">${escapeHtml(seg.text)}</p>`;
        })
        .join("");

      const assetsHtml = item.question.assets
        .map((asset) => {
          const resolved = resolvedAssets?.get(`${asset.fileId}:${asset.hash}`);
          if (
            asset.kind === "image" &&
            resolved &&
            EMBEDDABLE_IMAGE_MIMES.has(resolved.mimeType.toLowerCase()) &&
            resolved.bytes.byteLength <= MAX_EMBEDDED_IMAGE_BYTES
          ) {
            const b64 = Buffer.from(resolved.bytes).toString("base64");
            return `<figure class="asset-figure">
              <img src="data:${escapeHtml(resolved.mimeType)};base64,${b64}" alt="${escapeHtml(asset.alternative)}" />
              <figcaption>Figura: ${escapeHtml(asset.alternative)}</figcaption>
            </figure>`;
          }
          const mediaLabel = asset.kind === "audio" ? "Áudio" : asset.kind === "video" ? "Vídeo" : "Imagem";
          return `<p class="asset-note">Anexo (${escapeHtml(mediaLabel)}): ${escapeHtml(asset.alternative)} — consulte a versão digital para reprodução.</p>`;
        })
        .join("");

      const spec = participantAnswerSpec(item);
      const fieldLinesHtml = spec.lines
        .map((line) => `<li>${escapeHtml(line)}</li>`)
        .join("");
      const ruledHtml = spec.ruledLines > 0
        ? `<div class="ruled-space" aria-label="Espaço para resposta">${Array.from({ length: spec.ruledLines }, () => '<div class="rule-line"></div>').join("")}</div>`
        : "";
      const codeBoxHtml = spec.codeBoxLines > 0
        ? `<div class="code-answer-box" style="min-height:${spec.codeBoxLines * 24}px" aria-label="Espaço para código"></div>`
        : "";
      const justificationHtml = item.question.justificationPrompt
        ? `<div class="justification"><strong>Justificativa obrigatória:</strong> ${escapeHtml(item.question.justificationPrompt)}<div class="ruled-space">${Array.from({ length: spec.justificationLines }, () => '<div class="rule-line"></div>').join("")}</div></div>`
        : "";

      const answerBlock = mode === "answer_key" && item.authorQuestion
        ? `<div class="answer-key"><strong>Gabarito e rubrica:</strong><ul>${summarizeCorrection(item.authorQuestion)
            .map((line) => `<li>${escapeHtml(line)}</li>`)
            .join("")}</ul></div>`
        : "";

      return `<article class="question">
        <header class="q-head">
          <h2>Questão ${idx + 1}</h2>
          <span class="meta">${escapeHtml(questionKindLabels[item.question.kind])} · ${escapeHtml(formatUnits(item.maxUnits))}</span>
        </header>
        ${promptHtml}
        ${assetsHtml}
        <ul class="fields">${fieldLinesHtml}</ul>
        ${ruledHtml}
        ${codeBoxHtml}
        ${justificationHtml}
        ${answerBlock}
      </article>`;
    })
    .join("\n");

  const footerText = mode === "student"
    ? `StudyAI Exam Studio · Caderno do Participante · Versão ${version.versionNumber}`
    : `Publicado em ${version.createdAt} · Hash SHA-256: ${version.contentHash}`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'" />
  <title>${escapeHtml(version.title)} — v${version.versionNumber} (${escapeHtml(editionLabel)})</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #111827; background: #ffffff; max-width: 820px; margin: 0 auto; padding: 32px 24px; line-height: 1.55; }
    .doc-header { border-bottom: 2px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 24px; }
    .eyebrow { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: #4b5563; }
    h1 { margin: 6px 0 8px; font-size: 24px; }
    .summary { font-size: 13px; color: #4b5563; margin: 0; }
    .instructions { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px 16px; margin-bottom: 24px; font-size: 14px; }
    .question { border-bottom: 1px solid #e5e7eb; padding: 16px 0; break-inside: avoid; }
    .q-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
    .q-head h2 { font-size: 16px; margin: 0; }
    .meta { font-size: 12px; color: #4b5563; }
    .prompt { margin: 8px 0 10px; white-space: pre-wrap; }
    .code-block { margin: 10px 0; border: 1px solid #d1d5db; border-radius: 6px; background: #f9fafb; overflow-x: auto; }
    .code-lang { font-size: 11px; color: #4b5563; padding: 4px 10px; border-bottom: 1px solid #e5e7eb; font-family: ui-monospace, monospace; }
    .code-block pre { margin: 0; padding: 10px 12px; font-size: 13px; font-family: ui-monospace, monospace; }
    .asset-figure { margin: 12px 0; padding: 8px; border: 1px solid #e5e7eb; border-radius: 6px; text-align: center; }
    .asset-figure img { max-width: 100%; max-height: 320px; object-fit: contain; }
    .asset-figure figcaption { margin-top: 6px; font-size: 12px; color: #4b5563; }
    .asset-note { font-size: 12px; color: #4b5563; background: #f9fafb; border: 1px dashed #d1d5db; border-radius: 6px; padding: 8px 10px; }
    .fields { margin: 8px 0 0; padding-left: 18px; font-size: 14px; list-style: none; }
    .fields li { margin: 4px 0; }
    .ruled-space { margin-top: 10px; }
    .rule-line { border-bottom: 1px solid #9ca3af; height: 24px; }
    .code-answer-box { margin-top: 8px; border: 1px solid #9ca3af; border-radius: 6px; background: #fcfcfd; }
    .justification { margin-top: 12px; font-size: 13.5px; }
    .answer-key { margin-top: 12px; padding: 10px 14px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; font-size: 13px; }
    .answer-key ul { margin: 6px 0 0; padding-left: 18px; }
    footer { margin-top: 32px; font-size: 11px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 12px; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <header class="doc-header">
    <div class="eyebrow">StudyAI Exam Studio · ${escapeHtml(editionLabel)} · Versão ${version.versionNumber}</div>
    <h1>${escapeHtml(version.title)}</h1>
    <p class="summary">${escapeHtml(summaryLine)}</p>
  </header>
  ${version.instructions.trim() ? `<section class="instructions"><strong>Instruções:</strong> ${escapeHtml(version.instructions)}</section>` : ""}
  <main>${itemsHtml}</main>
  <footer>${escapeHtml(footerText)}</footer>
</body>
</html>`;
}

type GlyphRun = {
  text: string;
  font: "base" | "symbol";
  scale: number;
  yOffsetFactor: number;
};

function tokenizePdfRuns(text: string): GlyphRun[] {
  const runs: GlyphRun[] = [];
  const push = (run: GlyphRun) => {
    const prev = runs[runs.length - 1];
    if (prev && prev.font === run.font && prev.scale === run.scale && prev.yOffsetFactor === run.yOffsetFactor) {
      prev.text += run.text;
    } else {
      runs.push(run);
    }
  };

  for (const rawCh of text ?? "") {
    if (rawCh === "\r" || rawCh === "\n") continue;
    if (rawCh === "\t") {
      push({ text: "  ", font: "base", scale: 1, yOffsetFactor: 0 });
      continue;
    }
    const ch = TYPOGRAPHIC_SAFE_MAP[rawCh] ?? rawCh;
    if (ch.length > 1 && [...ch].every(isWinAnsiChar)) {
      push({ text: ch, font: "base", scale: 1, yOffsetFactor: 0 });
    } else if (isWinAnsiChar(ch)) {
      push({ text: ch, font: "base", scale: 1, yOffsetFactor: 0 });
    } else if (PDF_SYMBOL_GLYPHS.has(ch)) {
      push({ text: ch, font: "symbol", scale: 1, yOffsetFactor: 0 });
    } else if (ch in SUPERSCRIPT_MAP) {
      push({ text: SUPERSCRIPT_MAP[ch], font: "base", scale: 0.68, yOffsetFactor: 0.34 });
    } else if (ch in SUBSCRIPT_MAP) {
      push({ text: SUBSCRIPT_MAP[ch], font: "base", scale: 0.68, yOffsetFactor: -0.18 });
    } else {
      const hex = ch.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0") ?? "FFFD";
      push({ text: `[U+${hex}]`, font: "base", scale: 0.8, yOffsetFactor: 0 });
    }
  }
  return runs;
}

function measureRuns(runs: readonly GlyphRun[], baseFont: PDFFont, symbolFont: PDFFont, size: number): number {
  let width = 0;
  for (const run of runs) {
    const f = run.font === "symbol" ? symbolFont : baseFont;
    width += f.widthOfTextAtSize(run.text, size * run.scale);
  }
  return width;
}

function wrapRichLines(
  text: string,
  baseFont: PDFFont,
  symbolFont: PDFFont,
  size: number,
  maxWidth: number,
  preserveSpaces = false,
): string[] {
  const normalized = (text ?? "").replace(/\r\n/g, "\n");
  const out: string[] = [];

  const splitLongToken = (token: string): string[] => {
    const parts: string[] = [];
    let current = "";
    for (const ch of token) {
      const candidate = current + ch;
      if (!current || measureRuns(tokenizePdfRuns(candidate), baseFont, symbolFont, size) <= maxWidth) {
        current = candidate;
      } else {
        parts.push(current);
        current = ch;
      }
    }
    if (current) parts.push(current);
    return parts;
  };

  for (const rawLine of normalized.split("\n")) {
    if (preserveSpaces) {
      if (!rawLine) {
        out.push("");
        continue;
      }
      if (measureRuns(tokenizePdfRuns(rawLine), baseFont, symbolFont, size) <= maxWidth) {
        out.push(rawLine);
      } else {
        out.push(...splitLongToken(rawLine));
      }
      continue;
    }

    const words = rawLine.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    if (words.length === 0) {
      out.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      if (measureRuns(tokenizePdfRuns(word), baseFont, symbolFont, size) > maxWidth) {
        if (current) {
          out.push(current);
          current = "";
        }
        const chunks = splitLongToken(word);
        for (let i = 0; i < chunks.length - 1; i += 1) out.push(chunks[i]);
        current = chunks[chunks.length - 1] ?? "";
        continue;
      }
      const candidate = current ? `${current} ${word}` : word;
      if (!current || measureRuns(tokenizePdfRuns(candidate), baseFont, symbolFont, size) <= maxWidth) {
        current = candidate;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out.length ? out : [""];
}

function drawRichLine(
  page: PDFPage,
  line: string,
  x: number,
  y: number,
  size: number,
  baseFont: PDFFont,
  symbolFont: PDFFont,
  color: RGB,
) {
  let cursorX = x;
  for (const run of tokenizePdfRuns(line)) {
    const f = run.font === "symbol" ? symbolFont : baseFont;
    const runSize = size * run.scale;
    page.drawText(run.text, {
      x: cursorX,
      y: y + size * run.yOffsetFactor,
      size: runSize,
      font: f,
      color,
    });
    cursorX += f.widthOfTextAtSize(run.text, runSize);
  }
}

export async function renderExportPdf(
  version: PublishedExamVersionDetail,
  mode: ExamExportMode,
  resolvedAssets?: ReadonlyMap<string, ResolvedExportAsset>,
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const editionLabel = mode === "student" ? "Caderno do Participante" : "Gabarito do Autor";
  doc.setTitle(safePdfMetadata(`${version.title} (v${version.versionNumber} - ${editionLabel})`));
  doc.setSubject(safePdfMetadata(`StudyAI Exam Studio - ${editionLabel}`));
  doc.setCreator("StudyAI Exam Studio EX-1E");
  doc.setProducer("StudyAI");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const symbol = await doc.embedFont(StandardFonts.Symbol);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 48;
  const marginTop = 52;
  const marginBottom = 56;
  const contentWidth = pageWidth - marginX * 2;
  const ink = rgb(0.09, 0.11, 0.14);
  const muted = rgb(0.35, 0.4, 0.46);
  const accent = rgb(0.08, 0.42, 0.28);
  const rule = rgb(0.8, 0.84, 0.88);
  const boxFill = rgb(0.97, 0.98, 0.985);

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - marginTop;

  const newPage = () => {
    page = doc.addPage([pageWidth, pageHeight]);
    y = pageHeight - marginTop;
  };
  const ensureSpace = (needed: number) => {
    if (y - needed < marginBottom) newPage();
  };

  const drawText = (
    text: string,
    opts: { size?: number; font?: PDFFont; color?: RGB; indent?: number; gapAfter?: number; preserveSpaces?: boolean } = {},
  ) => {
    const size = opts.size ?? 10.5;
    const font = opts.font ?? regular;
    const color = opts.color ?? ink;
    const indent = opts.indent ?? 0;
    const lineHeight = size * 1.44;
    const lines = wrapRichLines(text, font, symbol, size, contentWidth - indent, opts.preserveSpaces);
    for (const line of lines) {
      ensureSpace(lineHeight);
      if (line) {
        drawRichLine(page, line, marginX + indent, y, size, font, symbol, color);
      }
      y -= lineHeight;
    }
    if (opts.gapAfter) y -= opts.gapAfter;
  };

  const drawRuledLines = (count: number, indent = 12) => {
    const step = 20;
    for (let i = 0; i < count; i += 1) {
      ensureSpace(step);
      y -= step;
      page.drawLine({
        start: { x: marginX + indent, y: y + 4 },
        end: { x: pageWidth - marginX, y: y + 4 },
        thickness: 0.6,
        color: rule,
      });
    }
    y -= 6;
  };

  const drawCodeBox = (lines: string[], header?: string, minLines = 0) => {
    const fontSize = 9;
    const lineHeight = 13;
    const wrapped: string[] = [];
    for (const raw of lines) {
      wrapped.push(...wrapRichLines(raw, mono, symbol, fontSize, contentWidth - 28, true));
    }
    while (wrapped.length < minLines) wrapped.push("");

    const padY = 8;
    const headerH = header ? 14 : 0;
    const maxChunkLines = 36;
    for (let start = 0; start < wrapped.length; start += maxChunkLines) {
      const chunk = wrapped.slice(start, start + maxChunkLines);
      const boxHeight = (start === 0 ? headerH : 0) + chunk.length * lineHeight + padY * 2;
      ensureSpace(boxHeight + 8);
      page.drawRectangle({
        x: marginX + 6,
        y: y - boxHeight,
        width: contentWidth - 12,
        height: boxHeight,
        color: boxFill,
        borderColor: rule,
        borderWidth: 0.8,
      });
      let innerY = y - padY - 8;
      if (start === 0 && header) {
        drawRichLine(page, header, marginX + 14, innerY, 8.5, bold, symbol, muted);
        innerY -= headerH;
      }
      for (const line of chunk) {
        if (line) {
          drawRichLine(page, line, marginX + 14, innerY, fontSize, mono, symbol, ink);
        }
        innerY -= lineHeight;
      }
      y -= boxHeight + 8;
    }
  };

  // Cabeçalho do documento
  drawText(`STUDYAI EXAM STUDIO · ${editionLabel.toUpperCase()} · VERSÃO ${version.versionNumber}`, {
    size: 8.5,
    font: bold,
    color: muted,
    gapAfter: 4,
  });
  drawText(version.title, { size: 17, font: bold, color: ink, gapAfter: 4 });
  const metaLine = mode === "student"
    ? `${version.questionCount} ${version.questionCount === 1 ? "questão" : "questões"} · ${formatUnits(version.totalUnits)}`
    : `${version.questionCount} ${version.questionCount === 1 ? "questão" : "questões"} · ${formatUnits(version.totalUnits)} · Revisão ${version.sourceRevision}`;
  drawText(metaLine, { size: 9.5, color: muted, gapAfter: 8 });

  ensureSpace(10);
  page.drawLine({ start: { x: marginX, y }, end: { x: pageWidth - marginX, y }, thickness: 1, color: rule });
  y -= 14;

  if (version.instructions.trim()) {
    drawText(`Instruções: ${version.instructions.trim()}`, { size: 10, color: ink, gapAfter: 12 });
  }

  let embeddedImageBytesTotal = 0;

  for (let idx = 0; idx < version.items.length; idx += 1) {
    const item = version.items[idx];
    // Evitar cabeçalho órfão no fim da página (cabeçalho + mínimo de 2 linhas)
    ensureSpace(64);
    drawText(
      `Questão ${idx + 1} (${questionKindLabels[item.question.kind]} · ${formatUnits(item.maxUnits)})`,
      { size: 11, font: bold, color: ink, gapAfter: 4 },
    );

    for (const seg of parsePromptSegments(item.question.prompt)) {
      if (seg.kind === "code") {
        drawCodeBox(seg.lines, seg.language ? `Bloco (${seg.language})` : "Bloco de código / diagrama");
      } else {
        drawText(seg.text, { size: 10.5, color: ink, gapAfter: 4 });
      }
    }

    // Imagens PNG/JPEG autorizadas incorporadas ou aviso explícito para mídia não incorporável
    for (const asset of item.question.assets) {
      const resolved = resolvedAssets?.get(`${asset.fileId}:${asset.hash}`);
      const canEmbedImage =
        asset.kind === "image" &&
        resolved &&
        EMBEDDABLE_IMAGE_MIMES.has(resolved.mimeType.toLowerCase()) &&
        resolved.bytes.byteLength <= MAX_EMBEDDED_IMAGE_BYTES &&
        embeddedImageBytesTotal + resolved.bytes.byteLength <= MAX_TOTAL_EMBEDDED_IMAGE_BYTES;

      if (canEmbedImage && resolved) {
        try {
          const embedded = resolved.mimeType.toLowerCase() === "image/png"
            ? await doc.embedPng(resolved.bytes)
            : await doc.embedJpg(resolved.bytes);
          embeddedImageBytesTotal += resolved.bytes.byteLength;
          const maxImgW = contentWidth - 24;
          const maxImgH = 210;
          const scale = Math.min(1, maxImgW / embedded.width, maxImgH / embedded.height);
          const drawW = Math.max(24, embedded.width * scale);
          const drawH = Math.max(24, embedded.height * scale);
          ensureSpace(drawH + 26);
          page.drawImage(embedded, {
            x: marginX + 12,
            y: y - drawH,
            width: drawW,
            height: drawH,
          });
          y -= drawH + 6;
          drawText(`Figura: ${asset.alternative}`, { size: 8.5, color: muted, indent: 12, gapAfter: 8 });
          continue;
        } catch {
          // Fallback explícito se os bytes de imagem não puderem ser decodificados pelo pdf-lib
        }
      }

      const kindLabel = asset.kind === "audio" ? "Áudio" : asset.kind === "video" ? "Vídeo" : "Imagem";
      drawText(
        `[Anexo ${kindLabel} não incorporável em PDF: "${asset.alternative}" — consultar versão digital]`,
        { size: 9, color: muted, indent: 12, gapAfter: 6 },
      );
    }

    const spec = participantAnswerSpec(item);
    for (const fieldLine of spec.lines) {
      drawText(fieldLine, { size: 9.8, color: ink, indent: 12, gapAfter: 2 });
    }
    if (spec.ruledLines > 0) {
      drawRuledLines(spec.ruledLines, 12);
    }
    if (spec.codeBoxLines > 0) {
      drawCodeBox([], undefined, spec.codeBoxLines);
    }
    if (item.question.justificationPrompt) {
      ensureSpace(50);
      drawText(`Justificativa obrigatória: ${item.question.justificationPrompt}`, {
        size: 9.8,
        font: bold,
        color: ink,
        indent: 12,
        gapAfter: 2,
      });
      drawRuledLines(spec.justificationLines, 12);
    }

    if (mode === "answer_key" && item.authorQuestion) {
      for (const answerLine of summarizeCorrection(item.authorQuestion)) {
        drawText(answerLine, { size: 9.5, font: bold, color: accent, indent: 12, gapAfter: 2 });
      }
    }

    y -= 6;
    ensureSpace(10);
    page.drawLine({ start: { x: marginX, y }, end: { x: pageWidth - marginX, y }, thickness: 0.5, color: rule });
    y -= 12;
  }

  const pages = doc.getPages();
  pages.forEach((p, idx) => {
    const footer = mode === "student"
      ? `Versão ${version.versionNumber} · Caderno do Participante · Página ${idx + 1}/${pages.length}`
      : `Versão ${version.versionNumber} · Hash ${version.contentHash.slice(0, 16)} · Página ${idx + 1}/${pages.length}`;
    drawRichLine(p, footer, marginX, 24, 8, regular, symbol, muted);
  });

  return doc.save();
}

export async function exportPublishedExam(
  version: PublishedExamVersionDetail,
  format: ExamExportFormat,
  mode: ExamExportMode,
  resolvedAssets?: ReadonlyMap<string, ResolvedExportAsset>,
): Promise<{ body: Uint8Array; contentType: string; fileName: string }> {
  const stem = examFileStem(version.title, version.versionNumber, mode);
  if (format === "pdf") {
    const body = await renderExportPdf(version, mode, resolvedAssets);
    return { body, contentType: "application/pdf", fileName: `${stem}.pdf` };
  }
  if (format === "html") {
    const html = renderExportHtml(version, mode, resolvedAssets);
    return {
      body: new TextEncoder().encode(html),
      contentType: "text/html; charset=utf-8",
      fileName: `${stem}.html`,
    };
  }
  const json = JSON.stringify(buildExportJsonPayload(version, mode), null, 2);
  return {
    body: new TextEncoder().encode(json),
    contentType: "application/json; charset=utf-8",
    fileName: `${stem}.json`,
  };
}
