import { expect, test } from "@playwright/test";
import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { SessionOperationManager } from "../src/features/account/SessionOperationManager";
import {
  ImportSecurityError,
  computeSha256Hex,
  isSafeLocalPreviewDataUrl,
  readSafeDocxZip,
  validateImportFileBytes,
} from "../src/features/exam-studio/import/fileSecurity";
import {
  DEFAULT_IMPORT_BATCH_DEFAULTS,
  applySuggestedAnswerKeyToDraft,
  segmentPagesToCandidates,
} from "../src/features/exam-studio/import/questionSegmenter";
import {
  CSV_IMPORT_TEMPLATE,
  JSON_IMPORT_TEMPLATE,
  parseStructuredCsv,
  parseStructuredJson,
} from "../src/features/exam-studio/import/structuredImport";
import { extractFromDocxBytes, runMaterialExtraction } from "../src/features/exam-studio/import/materialExtractor";
import {
  computeQuestionFingerprint,
  detectCandidateDuplicates,
  tokenJaccardSimilarity,
} from "../src/features/exam-studio/import/deduplication";
import { buildItemIdempotencyKey, persistImportBatch } from "../src/features/exam-studio/import/batchPersister";
import type { ExtractedSourcePage } from "../src/features/exam-studio/import/contracts";
import type { QuestionDraft } from "../src/features/exam-studio/authoring";
import { pdfMoneyRows, restoreDetachedChoiceLabels } from "../src/features/exam-studio/import/pdfChoiceLayout";
import { TopicDetector } from "../src/features/study-generator/services/TopicDetector";
import { SubjectDetector } from "../src/features/study-generator/services/SubjectDetector";

async function makeSyntheticDocx(documentXml: string, extras: Record<string, string | Uint8Array> = {}) {
  const zip = new JSZip();
  zip.file("word/document.xml", documentXml);
  for (const [name, content] of Object.entries(extras)) {
    zip.file(name, content);
  }
  return zip.generateAsync({ type: "uint8array" });
}

test.describe("EX-1C.2 — Segurança de arquivos, PDF, DOCX, Imagens, JSON e CSV", () => {
  test("valida assinaturas reais (PDF, PNG, JPEG, WebP) e rejeita arquivos malformados ou ativos", async () => {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([400, 400]);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    page.drawText("Questao 1. Qual e a raiz de 2x - 6 = 0?", { x: 40, y: 350, font, size: 12 });
    const pdfBytes = await pdfDoc.save();

    const validPdf = await validateImportFileBytes("prova.pdf", "application/pdf", pdfBytes, "pdf");
    expect(validPdf.sha256).toMatch(/^[a-f0-9]{64}$/);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const validPng = await validateImportFileBytes("foto.png", "image/png", pngBytes, "image");
    expect(validPng.detectedKind).toBe("image");

    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const validJpeg = await validateImportFileBytes("camera.jpg", "image/jpeg", jpegBytes, "camera");
    expect(validJpeg.detectedKind).toBe("camera");

    const webpBytes = new TextEncoder().encode("RIFF\x24\x00\x00\x00WEBPVP8 ");
    const validWebp = await validateImportFileBytes("pagina.webp", "image/webp", webpBytes, "image");
    expect(validWebp.detectedKind).toBe("image");

    // Empty file rejected
    await expect(
      validateImportFileBytes("vazio.pdf", "application/pdf", new Uint8Array(), "pdf"),
    ).rejects.toMatchObject({ code: "EMPTY_FILE" });

    // HTML/SVG/EXE masquerading as PDF or image rejected
    await expect(
      validateImportFileBytes("fake.pdf", "application/pdf", new TextEncoder().encode("<script>alert(1)</script>"), "pdf"),
    ).rejects.toMatchObject({ code: "DANGEROUS_CONTENT" });

    await expect(
      validateImportFileBytes("fake.png", "image/svg+xml", new TextEncoder().encode("<svg></svg>"), "image"),
    ).rejects.toMatchObject({ code: "BLOCKED_MIME" });

    await expect(
      validateImportFileBytes("exe.jpg", "image/jpeg", new Uint8Array([0x4d, 0x5a, 0x90, 0x00]), "image"),
    ).rejects.toMatchObject({ code: "DANGEROUS_CONTENT" });

    await expect(
      validateImportFileBytes("falso.pdf", "application/pdf", new TextEncoder().encode("nao e pdf"), "pdf"),
    ).rejects.toMatchObject({ code: "SIGNATURE_MISMATCH" });
  });

  test("DOCX com listas, tabela e imagem embutida extrai conteúdo e sinaliza perdas; rejeita XXE, macro e traversal", async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>Questão 1. Calcule √16 + 2 em m/s.</w:t></w:r></w:p>
          <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Tempo</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2s</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
        </w:body>
      </w:document>`;
    const docxBytes = await makeSyntheticDocx(xml, {
      "word/media/figura1.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    const sha = await computeSha256Hex(docxBytes);
    const extracted = await extractFromDocxBytes(docxBytes, "prova-gdocs.docx", sha, "google_docs");

    expect(extracted.source.exportedFrom).toBe("google_docs");
    expect(extracted.pages[0].imageCount).toBe(1);
    expect(extracted.pages[0].tableCount).toBe(1);
    expect(extracted.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["IMAGE_NOT_EXTRACTED", "TABLE_SIMPLIFIED", "FORMULA_UNCERTAIN"]),
    );

    // XXE rejected
    const xxeBytes = await makeSyntheticDocx(
      `<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document><w:body/></w:document>`,
    );
    await expect(readSafeDocxZip(xxeBytes, "xxe.docx")).rejects.toBeInstanceOf(ImportSecurityError);

    // Macro / active entry rejected
    const macroBytes = await makeSyntheticDocx("<w:document><w:body/></w:document>", {
      "word/vbaProject.bin": new Uint8Array([1, 2, 3]),
    });
    await expect(readSafeDocxZip(macroBytes, "macro.docx")).rejects.toMatchObject({ code: "ACTIVE_ZIP_ENTRY" });

    // Path traversal rejected
    const traversalBytes = await makeSyntheticDocx("<w:document><w:body/></w:document>", {
      "../escape.txt": "bad",
    });
    await expect(readSafeDocxZip(traversalBytes, "traversal.docx")).rejects.toMatchObject({ code: "ZIP_TRAVERSAL" });

    // Real compressed ZIP bomb (high compression ratio) aborted mid-stream
    const bombZip = new JSZip();
    bombZip.file("word/document.xml", `<w:document><w:body><w:p><w:r><w:t>${"A".repeat(1_500_000)}</w:t></w:r></w:p></w:body></w:document>`);
    const bombBytes = await bombZip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 9 } });
    await expect(readSafeDocxZip(bombBytes, "bomb.docx")).rejects.toMatchObject({ code: "ZIP_BOMB" });

    // Local preview data URL allowlist rejects external URLs, SVG, and javascript:
    expect(isSafeLocalPreviewDataUrl("data:image/jpeg;base64,/9j/4AAQ")).toBe(true);
    expect(isSafeLocalPreviewDataUrl("https://evil.example/x.png")).toBe(false);
    expect(isSafeLocalPreviewDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isSafeLocalPreviewDataUrl("javascript:alert(1)")).toBe(false);
  });

  test("JSON e CSV válidos e inválidos respeitam os templates documentados sem inventar gabarito", () => {
    const jsonRes = parseStructuredJson(JSON_IMPORT_TEMPLATE);
    expect(jsonRes.candidates).toHaveLength(2);
    expect(jsonRes.candidates[0].draft.kind).toBe("single_choice");
    expect(jsonRes.candidates[0].incomplete).toBe(false);
    expect(jsonRes.candidates[1].draft.kind).toBe("true_false");
    expect(jsonRes.candidates[0].draft.provenance.kind).toBe("import");

    const csvRes = parseStructuredCsv(CSV_IMPORT_TEMPLATE);
    expect(csvRes.candidates).toHaveLength(2);
    expect(csvRes.candidates[0].draft.kind).toBe("single_choice");
    expect(csvRes.candidates[0].incomplete).toBe(false);

    // Incomplete JSON question stays editable and flagged
    const incompleteJson = parseStructuredJson(JSON.stringify({ questions: [{ kind: "single_choice", prompt: "Sem opcoes?" }] }));
    expect(incompleteJson.candidates[0].incomplete).toBe(true);
    expect(incompleteJson.candidates[0].missingFields.length).toBeGreaterThan(0);

    // Invalid JSON and CSV fail cleanly
    expect(() => parseStructuredJson("{not-json")).toThrow(/JSON inválido/i);
    expect(() => parseStructuredJson(JSON.stringify({ foo: 1 }))).toThrow(/questions/i);
    expect(() => parseStructuredCsv("colA,colB\n1,2")).toThrow(/prompt/i);
    expect(() => parseStructuredCsv("prompt")).toThrow(/ao menos uma linha/i);
  });
});

test.describe("EX-1C.3 — Segmentação determinística (10 formatos), gabarito sugerido e PDF misto", () => {
  test("preserva limites e opções ao repor uma linha monetária deslocada no PDF", () => {
    const item = (str: string, x: number, y: number) => ({ str, transform: [1, 0, 0, 1, x, y], hasEOL: true });
    const moneyRows = pdfMoneyRows([
      item("400,00 e R$ 500,00", 80, 690),
      item("e R", 128, 708), item("100, 00", 80, 706),
    ]);
    const page: ExtractedSourcePage = {
      page: 1, method: "text", text: "Questão 1. Custos em R\n400,00 e R$ 500,00\nQual o lucro?\ne R 100, 00\nA) Sim\nB) Não\nQuestão 2. Outra questão\nA) Sim\nB) Não",
      needsReview: false, uncertainLines: [], warnings: [], imageCount: 0, tableCount: 0, formulaCount: 0,
    };
    const before = segmentPagesToCandidates([page]).candidates;
    const after = segmentPagesToCandidates([{ ...page, moneyRows }]).candidates;
    expect(after).toHaveLength(2);
    expect(after[0].draft.prompt).toContain("100,00 e R\n400,00 e R$ 500,00");
    expect(after.map(c => [c.sourceExcerpt, c.draft.fields])).toEqual(before.map(c => [c.sourceExcerpt, c.draft.fields]));
  });

  test("avisa quando uma candidata atravessa página com imagem não extraída", () => {
    const pages: ExtractedSourcePage[] = [
      { page: 1, method: "text", text: "Questão 1. Consulte a tabela", needsReview: false, uncertainLines: [], warnings: [], imageCount: 0, tableCount: 0, formulaCount: 0 },
      { page: 2, method: "text", text: "A) Uma\nB) Outra\nQuestão 2. Outra pergunta\nA) Sim\nB) Não", needsReview: true, uncertainLines: [], warnings: [{ code: "IMAGE_NOT_EXTRACTED", message: "Imagem", page: 2 }], imageCount: 1, tableCount: 0, formulaCount: 0 },
    ];
    const result = segmentPagesToCandidates(pages);
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[1].warnings.some(w => w.code === "IMAGE_NOT_EXTRACTED")).toBe(false);
    expect(result.candidates[0].warnings).toEqual(expect.arrayContaining([expect.objectContaining({ code: "IMAGE_NOT_EXTRACTED", page: 2 })]));
  });
  test("reordena marcadores visuais sem inventar alternativas isoladas", () => {
    const item = (str: string, x: number, y: number) => ({ str, transform: [1, 0, 0, 1, x, y], hasEOL: true });
    const text = restoreDetachedChoiceLabels([
      item("A", 100, 500), item("B", 100, 450), item("C", 100, 400),
      item("primeira", 125, 499), item("segunda", 125, 449), item("terceira", 125, 399),
      item("A", 300, 250), item("outra palavra", 320, 249),
    ]);
    expect(text).toContain("A) primeira");
    expect(text).toContain("B) segunda");
    expect(text).toContain("C) terceira");
    expect(text).not.toContain("A) outra palavra");
  });
  test("descarta fragmentos e preserva o título do arquivo para metadados incertos", () => {
    for (const fragment of ["R$ 10", "B III"]) {
      const result = TopicDetector.detect("Tema 3 - Aplicações da Programação Linear.pdf", fragment, [{ type: "heading", text: fragment }]);
      expect(result.title).toBe("Tema 3 Aplicações da Programação Linear");
      expect(result.topic).toBe(result.title);
    }
    expect(SubjectDetector.detect("Pesquisa Operacional e programação linear: dados e tabela")).toBe("Pesquisa Operacional");
    expect(SubjectDetector.detect("dados tabela")).toBe("Banco de Dados");
  });
  test("separa questões de PDF com marcador Marcar para revisão", () => {
    const pages: ExtractedSourcePage[] = [{ page: 1, method: "text", needsReview: false, uncertainLines: [], warnings: [], imageCount: 0, tableCount: 0, formulaCount: 0, text: Array.from({ length: 10 }, (_, index) => `${index + 1} Marcar para revisão\nEnunciado ${index + 1}\nA) Primeira\nB) Segunda`).join(" ") }];
    const { candidates } = segmentPagesToCandidates(pages);
    expect(candidates.map((candidate) => candidate.questionNumber)).toEqual(Array.from({ length: 10 }, (_, index) => String(index + 1)));
    expect(candidates.every((candidate) => candidate.draft.kind === "single_choice")).toBe(true);
  });
  test("segmenta os 10 formatos canônicos com proveniência por página e gabaritos não aprovados", () => {
    const pages: ExtractedSourcePage[] = [
      {
        page: 1,
        method: "text",
        needsReview: false,
        uncertainLines: [],
        warnings: [],
        imageCount: 0,
        tableCount: 0,
        formulaCount: 0,
        text: [
          "Questão 1. Qual planeta é conhecido como Planeta Vermelho?",
          "A) Vênus",
          "B) Marte",
          "C) Júpiter",
          "",
          "Questão 2. Marque todas as alternativas corretas sobre números primos:",
          "A) 2 é primo",
          "B) 4 é primo",
          "C) 7 é primo",
          "",
          "Questão 3. Julgue o item (Verdadeiro ou Falso): A água ferve a 100 °C ao nível do mar.",
          "",
          "Questão 4. Associe a Coluna A à Coluna B:",
          "1) H2O",
          "2) CO2",
          "a) Dióxido de carbono",
          "b) Água",
          "",
          "Questão 5. Coloque em ordem cronológica os eventos:",
          "1) Revolução Francesa",
          "2) Primeira Guerra Mundial",
          "3) Queda do Muro de Berlim",
        ].join("\n"),
      },
      {
        page: 2,
        method: "ocr",
        confidence: 58,
        needsReview: true,
        uncertainLines: [3],
        warnings: [],
        imageCount: 1,
        tableCount: 0,
        formulaCount: 1,
        text: [
          "Questão 6. Complete a lacuna: A fotossíntese ocorre nos ____ das células vegetais.",
          "",
          "Questão 7. Calcule a velocidade média em m/s de um corpo que percorre 100 m em 5 s (v = Δs/Δt).",
          "",
          "Questão 8. Escreva uma função em Python que retorne o fatorial de n.",
          "",
          "Questão 9. Resposta curta: qual é o nome da capital do Japão?",
          "",
          "Questão 10. Disserte sobre os impactos da Revolução Industrial no trabalho urbano.",
          "",
          "Gabarito:",
          "1-B; 2-A,C; 3-V; 7-20; 1-A",
        ].join("\n"),
      },
    ];

    const { candidates } = segmentPagesToCandidates(pages, DEFAULT_IMPORT_BATCH_DEFAULTS, "file-pdf-mixed");
    expect(candidates).toHaveLength(10);
    expect(candidates.map((c) => c.draft.kind)).toEqual([
      "single_choice",
      "multiple_choice",
      "true_false",
      "matching",
      "ordering",
      "fill_blank",
      "calculation",
      "programming",
      "short_answer",
      "essay",
    ]);

    // Provenance preserved per page
    expect(candidates[0].draft.provenance).toMatchObject({ kind: "import", fileId: "file-pdf-mixed", page: 1 });
    expect(candidates[5].draft.provenance).toMatchObject({ kind: "import", fileId: "file-pdf-mixed", page: 2 });

    // Low OCR confidence & formula warnings preserved on page 2
    expect(candidates[6].warnings.some((w) => w.code === "OCR_LOW_CONFIDENCE")).toBe(true);
    expect(candidates[6].warnings.some((w) => w.code === "FORMULA_UNCERTAIN")).toBe(true);

    // Ambiguous answer key on Q1 (1-B vs 1-A) cannot be auto-applied and is never approved
    expect(candidates[0].suggestedAnswerKey?.approved).toBe(false);
    expect(candidates[0].suggestedAnswerKey?.ambiguous).toBe(true);
    const blockedApply = applySuggestedAnswerKeyToDraft(candidates[0].draft, candidates[0].suggestedAnswerKey!);
    expect(blockedApply.applied).toBe(false);

    // Non-ambiguous suggestion on Q2/Q3/Q7 stays approved: false until explicitly applied
    expect(candidates[1].suggestedAnswerKey?.approved).toBe(false);
    expect(candidates[1].suggestedAnswerKey?.ambiguous).toBe(false);
    const appliedQ2 = applySuggestedAnswerKeyToDraft(candidates[1].draft, candidates[1].suggestedAnswerKey!);
    expect(appliedQ2.applied).toBe(true);
    expect(appliedQ2.draft.kind === "multiple_choice" && appliedQ2.draft.correction.correct.length).toBe(2);
  });
});

test.describe("EX-1C.5 — Deduplicação, cancelamento, idempotência e isolamento de sessão", () => {
  test("detecta duplicatas exatas no lote e no banco da conta, diferenciando similaridade textual informativa", async () => {
    const parsed = parseStructuredJson(
      JSON.stringify({
        questions: [
          {
            title: "Q1 original",
            kind: "single_choice",
            prompt: "Qual é a derivada primeira da função polinomial x ao quadrado em relação à variável real x?",
            options: ["2x", "x", "x^2", "1"],
            correct: "A",
          },
          {
            title: "Q2 duplicada no lote",
            kind: "single_choice",
            prompt: "  Qual e a derivada primeira da funcao polinomial x ao quadrado em relacao a variavel real x? ",
            options: ["1", "2x", "x", "x^2"],
            correct: "B",
          },
          {
            title: "Q3 similar mas distinta",
            kind: "single_choice",
            prompt: "Qual é a derivada primeira da função polinomial x ao cubo em relação à variável real x?",
            options: ["3x^2", "2x", "x^3", "3"],
            correct: "A",
          },
        ],
      }),
    );

    const existingDraft = parsed.candidates[0].draft;
    const existingFp = await computeQuestionFingerprint(existingDraft);
    const sim = tokenJaccardSimilarity(parsed.candidates[0].draft.prompt, parsed.candidates[2].draft.prompt);
    expect(sim).toBeGreaterThanOrEqual(0.72);

    const deduped = await detectCandidateDuplicates(parsed.candidates, [
      { id: "acc-q-1", title: "Derivada já no banco", draft: existingDraft, fingerprint: existingFp },
    ]);

    // Q1 matches account DB exact fingerprint
    expect(deduped[0].duplicates.some((d) => d.scope === "account" && d.matchType === "exact_fingerprint")).toBe(true);
    // Q2 matches both account DB and batch exact fingerprint
    expect(deduped[1].duplicates.some((d) => d.scope === "batch" && d.matchType === "exact_fingerprint")).toBe(true);
    // Q3 has advisory similar_text ONLY — NOT exact_fingerprint
    expect(deduped[2].duplicates.some((d) => d.matchType === "similar_text")).toBe(true);
    expect(deduped[2].duplicates.some((d) => d.matchType === "exact_fingerprint")).toBe(false);
  });

  test("cancelamento durante persistência, reenvio idempotente, cancelamento de OCR e descarte de resposta tardia", async () => {
    // 1. Cancelamento de extração antes de concluir
    const extractAbort = new AbortController();
    extractAbort.abort();
    await expect(
      runMaterialExtraction({ sourceKind: "paste", pastedText: "Questão 1. Teste", signal: extractAbort.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });

    // 2. Persistência com cancelamento após item 1 + reenvio idempotente
    const parsed = parseStructuredJson(JSON_IMPORT_TEMPLATE);
    const candidates = parsed.candidates;
    SessionOperationManager.activate("user-a");
    const opA = SessionOperationManager.start("user-a");
    const cancelCtrl = new AbortController();
    const seenKeys: string[] = [];
    let callCount = 0;

    const firstReport = await persistImportBatch({
      operationId: "op-stable-01",
      operation: opA,
      candidates,
      cancelSignal: cancelCtrl.signal,
      createQuestion: async (payload) => {
        callCount += 1;
        seenKeys.push(payload.idempotencyKey);
        if (callCount === 1) {
          cancelCtrl.abort();
        }
        return {
          id: `draft-${callCount}`,
          revision: 1,
          archived: false,
          updatedAt: new Date().toISOString(),
          latestVersionId: null, // NEVER auto-approved!
          draft: payload.draft,
        } satisfies QuestionDraft;
      },
    });
    opA.release();

    expect(firstReport.created).toBe(1);
    expect(firstReport.cancelled).toBe(1);
    expect(firstReport.alreadyConfirmedNotice).toBe(true);
    expect(firstReport.items[0].idempotencyKey).toBe(buildItemIdempotencyKey("op-stable-01", candidates[0].tempId));

    // Retry idempotently: item 1 is NOT re-sent, item 2 is created with deterministic key
    const opA2 = SessionOperationManager.start("user-a");
    const retryReport = await persistImportBatch({
      operationId: "op-stable-01",
      operation: opA2,
      candidates,
      previousReport: firstReport,
      createQuestion: async (payload) => {
        callCount += 1;
        seenKeys.push(payload.idempotencyKey);
        return {
          id: `draft-${callCount}`,
          revision: 1,
          archived: false,
          updatedAt: new Date().toISOString(),
          latestVersionId: null,
          draft: payload.draft,
        };
      },
    });
    opA2.release();

    expect(callCount).toBe(2);
    expect(retryReport.created).toBe(2);
    expect(retryReport.cancelled).toBe(0);
    expect(seenKeys[1]).toBe(buildItemIdempotencyKey("op-stable-01", candidates[1].tempId));

    // 3. Troca de sessão A -> B durante requisição em voo descarta resposta tardia
    SessionOperationManager.activate("user-a");
    const opLate = SessionOperationManager.start("user-a");
    const lateReport = await persistImportBatch({
      operationId: "op-late-02",
      operation: opLate,
      candidates: [candidates[0]],
      createQuestion: async (payload) => {
        // Simulate account switch to B while request is in flight
        SessionOperationManager.activate("user-b");
        return {
          id: "late-draft",
          revision: 1,
          archived: false,
          updatedAt: new Date().toISOString(),
          latestVersionId: null,
          draft: payload.draft,
        };
      },
    });
    opLate.release();

    expect(lateReport.created).toBe(0);
    expect(lateReport.cancelled).toBe(1);
    expect(lateReport.items[0].errorCode).toBe("SESSION_CHANGED");
  });
});
