import { formatUnits, questionKindLabels } from "../labels";
import type { QuestionInput } from "../authoring";
import type {
  ExamExportFormat,
  ExamExportMode,
  PublishedExamItemSnapshot,
  PublishedExamVersionDetail,
} from "./contracts";

const SYMBOL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[\u2018\u2019]/g, "'"],
  [/[\u201C\u201D]/g, '"'],
  [/[\u2013\u2014]/g, "-"],
  [/\u2026/g, "..."],
  [/[\u2192\u2190\u2191\u2193]/g, "->"],
  [/\u2264/g, "<="],
  [/\u2265/g, ">="],
  [/\u2260/g, "!="],
  [/\u00d7/g, "x"],
  [/[\u2022\u25cf\u25aa]/g, "-"],
  [/\u00a0/g, " "],
];

export function safePdfText(value: string): string {
  let result = value ?? "";
  for (const [pattern, replacement] of SYMBOL_REPLACEMENTS) result = result.replace(pattern, replacement);
  return result.replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF]/g, "?");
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

function summarizeCorrection(question: QuestionInput): string[] {
  const lines: string[] = [];
  switch (question.kind) {
    case "single_choice": {
      const option = question.fields.options.find((opt) => opt.id === question.correction.correctId);
      lines.push(`Gabarito: ${option ? option.text : question.correction.correctId}`);
      break;
    }
    case "multiple_choice": {
      const labels = question.correction.correct.map((entry) => {
        const option = question.fields.options.find((opt) => opt.id === entry.optionId);
        return `${option ? option.text : entry.optionId} (${formatUnits(entry.units)})`;
      });
      lines.push(`Gabarito (${question.correction.partial ? "parcial" : "tudo ou nada"}): ${labels.join("; ")}`);
      break;
    }
    case "true_false":
      lines.push(`Gabarito: ${question.correction.correct ? "Verdadeiro" : "Falso"}`);
      break;
    case "matching": {
      const pairs = question.correction.pairs.map((pair) => {
        const left = question.fields.left.find((l) => l.id === pair.leftId)?.text ?? pair.leftId;
        const right = question.fields.right.find((r) => r.id === pair.rightId)?.text ?? pair.rightId;
        return `${left} -> ${right} (${formatUnits(pair.units)})`;
      });
      lines.push(`Pares corretos: ${pairs.join("; ")}`);
      break;
    }
    case "ordering": {
      const ordered = question.correction.order.map((entry, idx) => {
        const label = question.fields.entries.find((e) => e.id === entry.entryId)?.text ?? entry.entryId;
        return `${idx + 1}. ${label}`;
      });
      lines.push(`Ordem correta: ${ordered.join(" | ")}`);
      break;
    }
    case "fill_blank": {
      const answers = question.correction.answers.map((entry) => {
        const blank = question.fields.blanks.find((b) => b.id === entry.blankId)?.text ?? entry.blankId;
        return `${blank}: ${entry.accepted.join(" / ")}`;
      });
      lines.push(`Lacunas aceitas: ${answers.join("; ")}`);
      break;
    }
    case "short_answer":
      lines.push(`Respostas aceitas: ${question.correction.accepted.join(" | ")}`);
      break;
    case "calculation":
      lines.push(
        `Valor esperado: ${question.correction.value}${question.fields.unit ? ` ${question.fields.unit}` : ""} (tolerância +/- ${question.correction.tolerance})`,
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

function formatParticipantFieldLines(item: PublishedExamItemSnapshot): string[] {
  const q = item.question;
  const lines: string[] = [];
  switch (q.kind) {
    case "single_choice":
    case "multiple_choice":
      q.fields.options.forEach((opt, i) => {
        const marker = String.fromCharCode(65 + i);
        lines.push(`(${marker}) ${opt.text}`);
      });
      break;
    case "true_false":
      lines.push("( ) Verdadeiro   ( ) Falso");
      break;
    case "matching":
      lines.push(`Coluna A: ${q.fields.left.map((l, i) => `${i + 1}. ${l.text}`).join(" | ")}`);
      lines.push(`Coluna B: ${q.fields.right.map((r, i) => `${String.fromCharCode(65 + i)}. ${r.text}`).join(" | ")}`);
      break;
    case "ordering":
      lines.push(`Itens para ordenar: ${q.fields.entries.map((e) => e.text).join(" | ")}`);
      break;
    case "fill_blank":
      lines.push(`Lacunas: ${q.fields.blanks.map((b) => `[${b.text}]`).join("  ")}`);
      break;
    case "short_answer":
    case "essay":
      if (q.fields.hint) lines.push(`Orientação: ${q.fields.hint}`);
      lines.push("Resposta: ________________________________________________________________");
      break;
    case "calculation":
      lines.push(`Resposta numérica${q.fields.unit ? ` (${q.fields.unit})` : ""}: ________________________`);
      break;
    case "programming":
      if (q.fields.language) lines.push(`Linguagem: ${q.fields.language}`);
      lines.push("Espaço para código:");
      break;
  }
  if (q.assets.length > 0) {
    lines.push(`Anexos: ${q.assets.map((a) => `[${a.kind}: ${a.alternative}]`).join(", ")}`);
  }
  if (q.justificationPrompt) {
    lines.push(`Justificativa solicitada: ${q.justificationPrompt}`);
  }
  return lines;
}

export function buildExportJsonPayload(version: PublishedExamVersionDetail, mode: ExamExportMode): Record<string, unknown> {
  const base = {
    schema: "studyai-exam-version/v1",
    mode,
    examId: version.examId,
    versionId: version.id,
    versionNumber: version.versionNumber,
    sourceRevision: version.sourceRevision,
    publishedAt: version.createdAt,
    contentHash: version.contentHash,
    title: version.title,
    instructions: version.instructions,
    totalUnits: version.totalUnits,
    questionCount: version.questionCount,
  };

  if (mode === "student") {
    return {
      ...base,
      items: version.items.map((item, idx) => ({
        number: idx + 1,
        id: item.id,
        maxUnits: item.maxUnits,
        question: item.question,
      })),
    };
  }

  return {
    ...base,
    releaseNotes: version.releaseNotes,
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

export function renderExportHtml(version: PublishedExamVersionDetail, mode: ExamExportMode): string {
  const editionLabel = mode === "student" ? "Caderno do Participante" : "Gabarito do Autor (Privado)";
  const itemsHtml = version.items
    .map((item, idx) => {
      const fieldLines = formatParticipantFieldLines(item)
        .map((line) => `<li>${escapeHtml(line)}</li>`)
        .join("");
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
        <p class="prompt">${escapeHtml(item.question.prompt)}</p>
        <ul class="fields">${fieldLines}</ul>
        ${answerBlock}
      </article>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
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
    .fields { margin: 0; padding-left: 20px; font-size: 14px; }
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
    <p class="summary">${version.questionCount} ${version.questionCount === 1 ? "questão" : "questões"} · ${escapeHtml(formatUnits(version.totalUnits))} · Revisão fonte ${version.sourceRevision}</p>
  </header>
  ${version.instructions.trim() ? `<section class="instructions"><strong>Instruções:</strong> ${escapeHtml(version.instructions)}</section>` : ""}
  <main>${itemsHtml}</main>
  <footer>Publicado em ${escapeHtml(version.createdAt)} · Hash SHA-256: ${escapeHtml(version.contentHash)}</footer>
</body>
</html>`;
}

function wrapPdfLine(
  text: string,
  font: { widthOfTextAtSize: (value: string, size: number) => number },
  size: number,
  maxWidth: number,
): string[] {
  const normalized = safePdfText(text).replace(/\r\n/g, "\n");
  const result: string[] = [];
  for (const rawParagraph of normalized.split("\n")) {
    const words = rawParagraph.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    if (words.length === 0) {
      result.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        result.push(current);
        current = word;
      }
    }
    if (current) result.push(current);
  }
  return result.length ? result : [""];
}

export async function renderExportPdf(
  version: PublishedExamVersionDetail,
  mode: ExamExportMode,
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const editionLabel = mode === "student" ? "Caderno do Participante" : "Gabarito do Autor";
  doc.setTitle(safePdfText(`${version.title} (v${version.versionNumber} - ${editionLabel})`));
  doc.setSubject(safePdfText(`StudyAI Exam Studio - ${editionLabel}`));
  doc.setCreator("StudyAI Exam Studio EX-1E");
  doc.setProducer("StudyAI");

  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 48;
  const marginTop = 52;
  const marginBottom = 52;
  const contentWidth = pageWidth - marginX * 2;
  const ink = rgb(0.09, 0.11, 0.14);
  const muted = rgb(0.35, 0.4, 0.46);
  const accent = rgb(0.08, 0.42, 0.28);
  const rule = rgb(0.84, 0.87, 0.9);

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - marginTop;

  const ensureSpace = (needed: number) => {
    if (y - needed < marginBottom) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - marginTop;
    }
  };

  const drawTextLines = (
    text: string,
    opts: { size?: number; font?: typeof regular; color?: typeof ink; indent?: number; gapAfter?: number } = {},
  ) => {
    const size = opts.size ?? 10.5;
    const font = opts.font ?? regular;
    const color = opts.color ?? ink;
    const indent = opts.indent ?? 0;
    const lineHeight = size * 1.42;
    const lines = wrapPdfLine(text, font, size, contentWidth - indent);
    for (const line of lines) {
      ensureSpace(lineHeight);
      if (line) {
        page.drawText(line, { x: marginX + indent, y, size, font, color });
      }
      y -= lineHeight;
    }
    if (opts.gapAfter) y -= opts.gapAfter;
  };

  drawTextLines(`STUDYAI EXAM STUDIO - ${editionLabel.toUpperCase()} - VERSAO ${version.versionNumber}`, {
    size: 8.5,
    font: bold,
    color: muted,
    gapAfter: 4,
  });
  drawTextLines(version.title, { size: 17, font: bold, color: ink, gapAfter: 4 });
  drawTextLines(
    `${version.questionCount} ${version.questionCount === 1 ? "questão" : "questões"} · ${formatUnits(version.totalUnits)} · Revisão ${version.sourceRevision}`,
    { size: 9.5, color: muted, gapAfter: 8 },
  );

  ensureSpace(8);
  page.drawLine({ start: { x: marginX, y }, end: { x: pageWidth - marginX, y }, thickness: 1, color: rule });
  y -= 14;

  if (version.instructions.trim()) {
    drawTextLines(`Instruções: ${version.instructions.trim()}`, { size: 10, color: ink, gapAfter: 12 });
  }

  for (let idx = 0; idx < version.items.length; idx += 1) {
    const item = version.items[idx];
    ensureSpace(56);
    drawTextLines(
      `Questão ${idx + 1} (${questionKindLabels[item.question.kind]} - ${formatUnits(item.maxUnits)})`,
      { size: 11, font: bold, color: ink, gapAfter: 3 },
    );
    drawTextLines(item.question.prompt, { size: 10.5, color: ink, gapAfter: 4 });

    for (const fieldLine of formatParticipantFieldLines(item)) {
      drawTextLines(fieldLine, { size: 9.8, color: muted, indent: 12, gapAfter: 2 });
    }

    if (mode === "answer_key" && item.authorQuestion) {
      for (const answerLine of summarizeCorrection(item.authorQuestion)) {
        drawTextLines(answerLine, { size: 9.5, font: bold, color: accent, indent: 12, gapAfter: 2 });
      }
    }

    y -= 8;
    ensureSpace(8);
    page.drawLine({ start: { x: marginX, y }, end: { x: pageWidth - marginX, y }, thickness: 0.5, color: rule });
    y -= 12;
  }

  const pages = doc.getPages();
  pages.forEach((p, idx) => {
    const footer = safePdfText(
      `Versão ${version.versionNumber} · Hash ${version.contentHash.slice(0, 16)} · Página ${idx + 1}/${pages.length}`,
    );
    p.drawText(footer, { x: marginX, y: 24, size: 8, font: regular, color: muted });
  });

  return doc.save();
}

export async function exportPublishedExam(
  version: PublishedExamVersionDetail,
  format: ExamExportFormat,
  mode: ExamExportMode,
): Promise<{ body: Uint8Array; contentType: string; fileName: string }> {
  const stem = examFileStem(version.title, version.versionNumber, mode);
  if (format === "pdf") {
    const body = await renderExportPdf(version, mode);
    return { body, contentType: "application/pdf", fileName: `${stem}.pdf` };
  }
  if (format === "html") {
    const html = renderExportHtml(version, mode);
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
