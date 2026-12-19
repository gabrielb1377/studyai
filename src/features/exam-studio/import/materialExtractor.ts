/**
 * EX-1C.2: Orquestrador de extração de materiais para o Exam Studio.
 * Reutiliza `inspectPdf`, `renderPdfPage`, `OCRService` (Tesseract local por/eng),
 * `uncertainExtractionLines` e `readSafeDocxZip`.
 */

import { uncertainExtractionLines } from "@/features/ocr/exercise-review";
import {
  IMPORT_LIMITS,
  type ExtractedDocument,
  type ExtractedSourcePage,
  type ImportBatchDefaults,
  type ImportProgress,
  type ImportSource,
  type ImportSourceKind,
  type ImportWarning,
} from "./contracts";
import { computeSha256Hex, readSafeDocxZip, validateImportFile } from "./fileSecurity";
import { DEFAULT_IMPORT_BATCH_DEFAULTS, segmentPagesToCandidates } from "./questionSegmenter";
import { parseStructuredCsv, parseStructuredJson } from "./structuredImport";

function isAbortErr(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export type ExtractProgressCallback = (progress: ImportProgress) => void;

export type MaterialExtractionOutput = {
  document: ExtractedDocument;
  candidates: ReturnType<typeof segmentPagesToCandidates>["candidates"];
  truncated: boolean;
};

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException("Importação cancelada pelo usuário.", "AbortError");
  }
}

function countFormulas(text: string): number {
  return uncertainExtractionLines(text).length;
}

/**
 * Parsing seguro de XML WordprocessingML (`word/document.xml` e headers/footers)
 * sem dependência de DOM quando executado em ambiente Node de testes.
 */
export function extractTextFromDocxXml(xml: string): { text: string; tableCount: number; listCount: number } {
  const tableMatches = xml.match(/<w:tbl\b/g) ?? [];
  const listMatches = xml.match(/<w:numPr\b/g) ?? [];

  // Replace paragraph and break tags with newlines, tab tags with tab, strip remaining XML tags
  const withBreaks = xml
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:br\b[^>]*\/>/g, "\n")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:p>/g, "\n");

  const stripped = withBreaks
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { text: stripped, tableCount: tableMatches.length, listCount: listMatches.length };
}

export async function extractFromDocxBytes(
  bytes: Uint8Array,
  fileName: string,
  sha256: string,
  exportedFrom: "google_docs" | "generic" = "generic",
): Promise<ExtractedDocument> {
  const payload = await readSafeDocxZip(bytes, fileName);
  const main = extractTextFromDocxXml(payload.documentXml);
  const warnings: ImportWarning[] = [];

  if (payload.embeddedImageCount > 0) {
    warnings.push({
      code: "IMAGE_NOT_EXTRACTED",
      message: `O documento contém ${payload.embeddedImageCount} imagem(ns) embutida(s). Revise e anexe manualmente se necessárias nas questões.`,
      page: 1,
    });
  }
  if (main.tableCount > 0) {
    warnings.push({
      code: "TABLE_SIMPLIFIED",
      message: `${main.tableCount} tabela(s) convertida(s) para texto linear. Confira o alinhamento na revisão.`,
      page: 1,
    });
  }

  const uncertain = uncertainExtractionLines(main.text);
  if (uncertain.length > 0) {
    warnings.push({
      code: "FORMULA_UNCERTAIN",
      message: `${uncertain.length} linha(s) com fórmulas ou símbolos especiais detectadas no DOCX.`,
      page: 1,
    });
  }

  const page: ExtractedSourcePage = {
    page: 1,
    method: "text",
    text: main.text,
    needsReview: warnings.length > 0,
    uncertainLines: uncertain,
    warnings,
    imageCount: payload.embeddedImageCount,
    tableCount: main.tableCount,
    formulaCount: uncertain.length,
  };

  return {
    source: {
      kind: "docx",
      fileName,
      sizeBytes: bytes.byteLength,
      sha256,
      exportedFrom,
    },
    pages: [page],
    warnings,
    truncated: false,
  };
}

export async function extractFromPdfFile(
  file: File,
  sha256: string,
  options: {
    signal?: AbortSignal;
    onProgress?: ExtractProgressCallback;
    exportedFrom?: "google_docs" | "generic";
  } = {},
): Promise<ExtractedDocument> {
  throwIfAborted(options.signal);
  const deadline = Date.now() + IMPORT_LIMITS.maxJobDurationMs;

  options.onProgress?.({
    phase: "extracting",
    percent: 10,
    message: "Inspecionando páginas do PDF…",
  });

  const [{ inspectPdf, renderPdfPage }, { OCRService }] = await Promise.all([
    import("@/features/ocr/pdf"),
    import("@/features/extraction/OCRService"),
  ]);

  const inspection = await inspectPdf(file, {
    shouldContinue: () => !options.signal?.aborted && Date.now() < deadline,
    examLayout: true,
  });
  throwIfAborted(options.signal);

  const totalPages = Math.min(inspection.numPages, IMPORT_LIMITS.maxPdfPages);
  const truncated = inspection.numPages > IMPORT_LIMITS.maxPdfPages;
  const docWarnings: ImportWarning[] = [];

  if (truncated) {
    docWarnings.push({
      code: "TRUNCATED_SOURCE",
      message: `PDF com ${inspection.numPages} páginas truncado no limite seguro de ${IMPORT_LIMITS.maxPdfPages} páginas.`,
    });
  }

  const pages: ExtractedSourcePage[] = [];

  for (let i = 0; i < totalPages; i += 1) {
    throwIfAborted(options.signal);
    if (Date.now() > deadline) {
      docWarnings.push({
        code: "TRUNCATED_SOURCE",
        message: "Tempo máximo de extração (5 min) atingido; páginas restantes foram omitidas.",
      });
      break;
    }

    const p = inspection.pages[i];
    const isScannedPage = p.letters < IMPORT_LIMITS.minTextLettersPerPage && p.hasImages;
    const isMixedPage = p.letters >= IMPORT_LIMITS.minTextLettersPerPage && p.hasImages && p.imageAreaRatio >= 0.45;
    const pageWarnings: ImportWarning[] = [];

    let text = p.text;
    let method: ExtractedSourcePage["method"] = "text";
    let confidence: number | undefined;
    let previewDataUrl: string | undefined;

    if (isScannedPage || isMixedPage) {
      options.onProgress?.({
        phase: "ocr",
        currentPage: p.page,
        totalPages,
        percent: Math.min(85, 15 + Math.round(((i + 0.3) / totalPages) * 70)),
        message: `Executando OCR local na página ${p.page} de ${totalPages}…`,
      });

      const renderedCanvas = await renderPdfPage(file, p.page, { maxWidth: 1600 });
      throwIfAborted(options.signal);
      try {
        previewDataUrl = renderedCanvas.toDataURL("image/jpeg", 0.72);
      } catch {
        // Optional preview
      }

      const ocrResult = await OCRService.recognizeCanvas(renderedCanvas, {
        signal: options.signal,
        onProgress: (ratio) => {
          options.onProgress?.({
            phase: "ocr",
            currentPage: p.page,
            totalPages,
            percent: Math.min(85, 15 + Math.round(((i + ratio) / totalPages) * 70)),
            message: `OCR local (pág. ${p.page}/${totalPages}): ${Math.round(ratio * 100)}%`,
          });
        },
      });
      throwIfAborted(options.signal);

      confidence = ocrResult.confidence;
      if (isScannedPage) {
        text = ocrResult.text;
        method = "ocr";
      } else {
        method = "mixed";
        // Preserve native text and append non-duplicate OCR supplement
        if (ocrResult.text && ocrResult.text.length > p.text.length * 1.2) {
          text = `${p.text}\n${ocrResult.text}`.trim();
        }
      }

      if (confidence !== undefined && confidence < IMPORT_LIMITS.lowOcrConfidenceThreshold) {
        pageWarnings.push({
          code: "OCR_LOW_CONFIDENCE",
          message: `OCR com confiança baixa (${Math.round(confidence)}%) na página ${p.page}.`,
          page: p.page,
        });
      }
    } else {
      options.onProgress?.({
        phase: "extracting",
        currentPage: p.page,
        totalPages,
        percent: Math.min(85, 15 + Math.round(((i + 1) / totalPages) * 70)),
        message: `Texto nativo extraído da página ${p.page} de ${totalPages}…`,
      });
      if (p.hasImages) {
        pageWarnings.push({
          code: "IMAGE_NOT_EXTRACTED",
          message: `A página ${p.page} contém imagens; revise e anexe figuras manualmente se necessário.`,
          page: p.page,
        });
      }
    }

    const uncertain = uncertainExtractionLines(text);
    if (uncertain.length > 0) {
      pageWarnings.push({
        code: "FORMULA_UNCERTAIN",
        message: `${uncertain.length} linha(s) com fórmulas/símbolos incertos na página ${p.page}.`,
        page: p.page,
      });
    }

    pages.push({
      page: p.page,
      method,
      text,
      confidence,
      needsReview: method !== "text" || pageWarnings.length > 0,
      uncertainLines: uncertain,
      warnings: pageWarnings,
      imageCount: p.hasImages ? 1 : 0,
      moneyRows: method === "text" ? p.moneyRows : undefined,
      tableCount: 0,
      formulaCount: countFormulas(text),
      previewDataUrl,
    });
  }

  return {
    source: {
      kind: "pdf",
      fileName: file.name,
      mimeType: file.type || "application/pdf",
      sizeBytes: file.size,
      sha256,
      exportedFrom: options.exportedFrom ?? "generic",
    },
    pages,
    warnings: [...docWarnings, ...pages.flatMap((p) => p.warnings)],
    truncated,
  };
}

export async function extractFromImageFile(
  file: File,
  sha256: string,
  kind: "image" | "camera",
  options: { signal?: AbortSignal; onProgress?: ExtractProgressCallback } = {},
): Promise<ExtractedDocument> {
  throwIfAborted(options.signal);
  options.onProgress?.({
    phase: "ocr",
    currentPage: 1,
    totalPages: 1,
    percent: 20,
    message: "Executando OCR local na imagem (Português/Inglês)…",
  });

  const { OCRService } = await import("@/features/extraction/OCRService");
  const ocr = await OCRService.recognizeImage(file, {
    signal: options.signal,
    onProgress: (ratio) => {
      options.onProgress?.({
        phase: "ocr",
        currentPage: 1,
        totalPages: 1,
        percent: Math.min(85, 20 + Math.round(ratio * 65)),
        message: `OCR local na imagem: ${Math.round(ratio * 100)}%`,
      });
    },
  });
  throwIfAborted(options.signal);

  const warnings: ImportWarning[] = [];
  if (ocr.confidence < IMPORT_LIMITS.lowOcrConfidenceThreshold) {
    warnings.push({
      code: "OCR_LOW_CONFIDENCE",
      message: `Confiança de OCR baixa (${Math.round(ocr.confidence)}%). Revise todo o texto extraído.`,
      page: 1,
    });
  }
  const uncertain = uncertainExtractionLines(ocr.text);
  if (uncertain.length > 0) {
    warnings.push({
      code: "FORMULA_UNCERTAIN",
      message: `${uncertain.length} linha(s) com fórmulas ou símbolos incertos.`,
      page: 1,
    });
  }

  const page: ExtractedSourcePage = {
    page: 1,
    method: "ocr",
    text: ocr.text,
    confidence: ocr.confidence,
    needsReview: true,
    uncertainLines: uncertain,
    warnings,
    imageCount: 1,
    tableCount: 0,
    formulaCount: uncertain.length,
  };

  return {
    source: {
      kind,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      sha256,
    },
    pages: [page],
    warnings,
    truncated: false,
  };
}

export async function runMaterialExtraction(input: {
  sourceKind: ImportSourceKind;
  file?: File;
  pastedText?: string;
  exportedFrom?: "google_docs" | "generic";
  defaults?: ImportBatchDefaults;
  signal?: AbortSignal;
  onProgress?: ExtractProgressCallback;
}): Promise<MaterialExtractionOutput> {
  const defaults = input.defaults ?? DEFAULT_IMPORT_BATCH_DEFAULTS;
  throwIfAborted(input.signal);

  try {
    if (input.sourceKind === "paste") {
      const raw = (input.pastedText ?? "").trim();
      if (!raw) throw new Error("Cole o texto das questões antes de iniciar a extração.");
      const truncatedText = raw.length > IMPORT_LIMITS.maxPasteChars;
      const text = truncatedText ? raw.slice(0, IMPORT_LIMITS.maxPasteChars) : raw;
      const sha256 = await computeSha256Hex(text);
      const uncertain = uncertainExtractionLines(text);
      const warnings: ImportWarning[] = truncatedText
        ? [{ code: "TRUNCATED_SOURCE", message: `Texto colado limitado a ${IMPORT_LIMITS.maxPasteChars} caracteres.` }]
        : [];
      const page: ExtractedSourcePage = {
        page: 1,
        method: "text",
        text,
        needsReview: uncertain.length > 0,
        uncertainLines: uncertain,
        warnings,
        imageCount: 0,
        tableCount: 0,
        formulaCount: uncertain.length,
      };
      const segmented = segmentPagesToCandidates([page], defaults);
      return {
        document: {
          source: { kind: "paste", sizeBytes: text.length, sha256 },
          pages: [page],
          warnings,
          truncated: truncatedText || segmented.truncated,
        },
        candidates: segmented.candidates,
        truncated: truncatedText || segmented.truncated,
      };
    }

    if (!input.file) {
      throw new Error("Selecione um arquivo para continuar.");
    }

    input.onProgress?.({
      phase: "validating",
      percent: 5,
      message: `Validando integridade e assinatura de "${input.file.name}"…`,
    });

    const validated = await validateImportFile(input.file, input.sourceKind);
    throwIfAborted(input.signal);

    if (input.sourceKind === "json" || input.sourceKind === "csv") {
      const text = new TextDecoder("utf-8").decode(validated.bytes);
      const parsed =
        input.sourceKind === "json"
          ? parseStructuredJson(text, defaults)
          : parseStructuredCsv(text, defaults);
      const source: ImportSource = {
        kind: input.sourceKind,
        fileName: input.file.name,
        mimeType: input.file.type,
        sizeBytes: input.file.size,
        sha256: validated.sha256,
      };
      const page: ExtractedSourcePage = {
        page: 1,
        method: "structured",
        text: text.slice(0, 12_000),
        needsReview: parsed.candidates.some((c) => c.incomplete),
        uncertainLines: [],
        warnings: parsed.warnings,
        imageCount: 0,
        tableCount: 0,
        formulaCount: 0,
      };
      return {
        document: { source, pages: [page], warnings: parsed.warnings, truncated: parsed.truncated },
        candidates: parsed.candidates,
        truncated: parsed.truncated,
      };
    }

    let document: ExtractedDocument;
    if (input.sourceKind === "pdf") {
      document = await extractFromPdfFile(input.file, validated.sha256, {
        signal: input.signal,
        onProgress: input.onProgress,
        exportedFrom: input.exportedFrom,
      });
    } else if (input.sourceKind === "docx") {
      input.onProgress?.({ phase: "extracting", percent: 35, message: "Extraindo conteúdo do DOCX…" });
      document = await extractFromDocxBytes(
        validated.bytes,
        input.file.name,
        validated.sha256,
        input.exportedFrom,
      );
    } else {
      document = await extractFromImageFile(input.file, validated.sha256, input.sourceKind, {
        signal: input.signal,
        onProgress: input.onProgress,
      });
    }

    throwIfAborted(input.signal);
    input.onProgress?.({ phase: "segmenting", percent: 90, message: "Identificando questões e gabaritos…" });

    const segmented = segmentPagesToCandidates(document.pages, defaults);
    return {
      document: {
        ...document,
        truncated: document.truncated || segmented.truncated,
      },
      candidates: segmented.candidates,
      truncated: document.truncated || segmented.truncated,
    };
  } catch (error) {
    if (isAbortErr(error) || input.signal?.aborted) {
      throw new DOMException("Extração cancelada pelo usuário.", "AbortError");
    }
    throw error;
  }
}
