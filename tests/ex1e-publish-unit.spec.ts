import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import type { QuestionInput } from "../src/features/exam-studio/authoring";
import type { ExamInput } from "../src/features/exam-studio/contracts";
import type { PublishedExamVersionDetail, RetainedAssetStatus } from "../src/features/exam-studio/publish/contracts";
import { computeExamVersionDiff, evaluatePublicationChecklist, type DiffSnapshot } from "../src/features/exam-studio/publish/diff";
import { buildExportJsonPayload, exportPublishedExam, renderExportHtml } from "../src/features/exam-studio/publish/exporter";

const sampleEssay: QuestionInput = {
  kind: "essay",
  title: "Teorema Fundamental do Cálculo",
  discipline: "Cálculo",
  topics: ["Integrais"],
  tags: ["prova"],
  difficulty: "hard",
  style: "college",
  maxUnits: 300,
  prompt: "Enuncie e aplique o Teorema Fundamental do Cálculo em <script>alert('xss')</script>.",
  assets: [{ fileId: "file-img-1", hash: "hash-img-1", kind: "image", alternative: "Gráfico de área sob a curva" }],
  provenance: { kind: "manual" },
  fields: {},
  correction: {
    reference: "SEGREDO_REFERENCIA_AUTOR_XYZ",
    rubric: [{ id: "r1", description: "SEGREDO_RUBRICA_CRITERIO_1", maxUnits: 300 }],
    explanation: "SEGREDO_EXPLICACAO_PRIVADA",
  },
};

const sampleChoice: QuestionInput = {
  kind: "single_choice",
  title: "Derivada de seno",
  discipline: "Cálculo",
  topics: ["Derivadas"],
  tags: ["prova"],
  difficulty: "easy",
  style: "college",
  maxUnits: 200,
  prompt: "Qual é a derivada de sen(x)?",
  assets: [],
  provenance: { kind: "manual" },
  fields: {
    options: [
      { id: "a", text: "cos(x)" },
      { id: "b", text: "-sen(x)" },
    ],
  },
  correction: {
    correctId: "a",
    explanation: "SEGREDO_EXPLICACAO_CHOICE",
  },
};

test.describe("EX-1E — Contratos de checklist, diff de versões e exportação", () => {
  test("checklist bloqueia prova vazia, arquivada, mídia quebrada ou revisão já publicada e aprova prova íntegra", () => {
    const resolved = new Map<string, QuestionInput>([
      ["qv-1", sampleEssay],
      ["qv-2", sampleChoice],
    ]);

    const empty = evaluatePublicationChecklist({
      archived: false,
      draft: { title: "P1", instructions: "", items: [] },
      resolvedQuestions: resolved,
      mediaAssets: [],
      alreadyPublishedCurrentRevision: false,
    });
    expect(empty.ready).toBe(false);
    expect(empty.checks.some((c) => c.id === "exam-title" && c.blocking)).toBe(true);
    expect(empty.checks.some((c) => c.id === "exam-items" && c.blocking)).toBe(true);

    const brokenMedia: RetainedAssetStatus[] = [{
      ...sampleEssay.assets[0],
      questionVersionId: "qv-1",
      questionTitle: sampleEssay.title,
      available: false,
      retainedByPublishedVersion: false,
      issue: "Hash SHA-256 divergente",
    }];
    const mediaBlocked = evaluatePublicationChecklist({
      archived: false,
      draft: {
        title: "Prova de Cálculo I",
        instructions: "Leia com atenção.",
        items: [{ id: "item-1", questionVersionId: "qv-1", maxUnits: 300 }],
      },
      resolvedQuestions: resolved,
      mediaAssets: brokenMedia,
      alreadyPublishedCurrentRevision: false,
    });
    expect(mediaBlocked.ready).toBe(false);
    expect(mediaBlocked.checks.some((c) => c.id === "media-retention" && c.blocking)).toBe(true);

    const validDraft: ExamInput = {
      title: "Prova de Cálculo I",
      instructions: "Resolva todas as questões.",
      items: [
        { id: "item-1", questionVersionId: "qv-1", maxUnits: 300 },
        { id: "item-2", questionVersionId: "qv-2", maxUnits: 200 },
      ],
    };
    const okMedia: RetainedAssetStatus[] = [{
      ...sampleEssay.assets[0],
      questionVersionId: "qv-1",
      questionTitle: sampleEssay.title,
      available: true,
      retainedByPublishedVersion: false,
    }];
    const ready = evaluatePublicationChecklist({
      archived: false,
      draft: validDraft,
      resolvedQuestions: resolved,
      mediaAssets: okMedia,
      alreadyPublishedCurrentRevision: false,
    });
    expect(ready.ready).toBe(true);
    expect(ready.blockingCount).toBe(0);

    const dupRevision = evaluatePublicationChecklist({
      archived: false,
      draft: validDraft,
      resolvedQuestions: resolved,
      mediaAssets: okMedia,
      alreadyPublishedCurrentRevision: true,
    });
    expect(dupRevision.ready).toBe(false);
    expect(dupRevision.checks.some((c) => c.id === "revision-already-published" && c.blocking)).toBe(true);
  });

  test("computeExamVersionDiff detecta adição, remoção, alteração de pontuação, reordenação, metadados e mídia", () => {
    const base: DiffSnapshot = {
      label: "Versão 1",
      title: "Prova v1",
      instructions: "Instrução 1",
      items: [
        { id: "i1", questionVersionId: "qv-1", maxUnits: 300, title: "Q1", kind: "essay", assets: sampleEssay.assets },
        { id: "i2", questionVersionId: "qv-2", maxUnits: 200, title: "Q2", kind: "single_choice", assets: [] },
        { id: "i3", questionVersionId: "qv-3", maxUnits: 100, title: "Q3", kind: "true_false", assets: [] },
      ],
    };
    const target: DiffSnapshot = {
      label: "Rascunho rev. 3",
      title: "Prova v2",
      instructions: "Instrução 2",
      items: [
        { id: "i2", questionVersionId: "qv-2", maxUnits: 200, title: "Q2", kind: "single_choice", assets: [] },
        { id: "i1", questionVersionId: "qv-1", maxUnits: 400, title: "Q1", kind: "essay", assets: sampleEssay.assets },
        { id: "i4", questionVersionId: "qv-4", maxUnits: 150, title: "Q4", kind: "calculation", assets: [] },
      ],
    };

    const diff = computeExamVersionDiff(base, target);
    expect(diff.hasChanges).toBe(true);
    expect(diff.titleChanged).toEqual({ before: "Prova v1", after: "Prova v2" });
    expect(diff.instructionsChanged).toEqual({ before: "Instrução 1", after: "Instrução 2" });
    expect(diff.totalUnitsBefore).toBe(600);
    expect(diff.totalUnitsAfter).toBe(750);
    expect(diff.summary.addedCount).toBe(1);
    expect(diff.summary.removedCount).toBe(1);
    expect(diff.summary.modifiedCount).toBe(1);
    expect(diff.summary.reorderedCount).toBe(1);
    expect(diff.mediaRetained).toHaveLength(1);
    expect(diff.mediaAdded).toHaveLength(0);
    expect(diff.mediaRemoved).toHaveLength(0);
  });

  test("exportador gera PDF válido, HTML sem XSS e JSON canônico sem vazar gabarito no modo participante", async () => {
    const version: PublishedExamVersionDetail = {
      id: "11111111-1111-4111-8111-111111111111",
      examId: "22222222-2222-4222-8222-222222222222",
      versionNumber: 1,
      sourceRevision: 2,
      createdAt: "2026-12-03T20:00:00.000Z",
      title: "Avaliação de Cálculo — Acentuação & Símbolos",
      instructions: "Sem consulta.",
      releaseNotes: "Versão final",
      contentHash: "abcdef1234567890abcdef1234567890",
      totalUnits: 500,
      questionCount: 2,
      mediaCount: 1,
      previousVersionId: null,
      changeSummary: null,
      mediaAssets: [{
        ...sampleEssay.assets[0],
        questionVersionId: "qv-1",
        questionTitle: sampleEssay.title,
        available: true,
        retainedByPublishedVersion: true,
      }],
      items: [
        {
          id: "item-1",
          questionVersionId: "qv-1",
          maxUnits: 300,
          question: {
            kind: "essay",
            prompt: sampleEssay.prompt,
            difficulty: sampleEssay.difficulty,
            assets: sampleEssay.assets,
            justificationPrompt: null,
            fields: {},
          },
          authorQuestion: sampleEssay,
        },
        {
          id: "item-2",
          questionVersionId: "qv-2",
          maxUnits: 200,
          question: {
            kind: "single_choice",
            prompt: sampleChoice.prompt,
            difficulty: sampleChoice.difficulty,
            assets: [],
            justificationPrompt: null,
            fields: sampleChoice.fields,
          },
          authorQuestion: sampleChoice,
        },
      ],
    };

    // JSON participante NÃO vaza gabarito/rubrica/explicação
    const studentJson = JSON.stringify(buildExportJsonPayload(version, "student"));
    expect(studentJson).toContain("studyai-exam-version/v1");
    expect(studentJson).not.toContain("SEGREDO_REFERENCIA_AUTOR_XYZ");
    expect(studentJson).not.toContain("SEGREDO_RUBRICA_CRITERIO_1");
    expect(studentJson).not.toContain("SEGREDO_EXPLICACAO_PRIVADA");
    expect(studentJson).not.toContain("SEGREDO_EXPLICACAO_CHOICE");

    // JSON gabarito inclui tudo
    const keyJson = JSON.stringify(buildExportJsonPayload(version, "answer_key"));
    expect(keyJson).toContain("SEGREDO_REFERENCIA_AUTOR_XYZ");
    expect(keyJson).toContain("SEGREDO_RUBRICA_CRITERIO_1");

    // HTML escapa XSS e omite gabarito no modo participante
    const studentHtml = renderExportHtml(version, "student");
    expect(studentHtml).not.toContain("<script>alert('xss')</script>");
    expect(studentHtml).toContain("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;");
    expect(studentHtml).not.toContain("SEGREDO_REFERENCIA_AUTOR_XYZ");

    const keyHtml = renderExportHtml(version, "answer_key");
    expect(keyHtml).toContain("SEGREDO_REFERENCIA_AUTOR_XYZ");
    expect(keyHtml).toContain("SEGREDO_RUBRICA_CRITERIO_1");

    // PDF válido em ambos os modos
    const studentPdf = await exportPublishedExam(version, "pdf", "student");
    expect(studentPdf.contentType).toBe("application/pdf");
    expect(studentPdf.fileName).toMatch(/-v1-participante\.pdf$/);
    const parsedStudent = await PDFDocument.load(studentPdf.body);
    expect(parsedStudent.getPageCount()).toBeGreaterThanOrEqual(1);

    const keyPdf = await exportPublishedExam(version, "pdf", "answer_key");
    expect(keyPdf.fileName).toMatch(/-v1-gabarito\.pdf$/);
    const parsedKey = await PDFDocument.load(keyPdf.body);
    expect(parsedKey.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(keyPdf.body.byteLength).toBeGreaterThan(studentPdf.body.byteLength);
  });
});
