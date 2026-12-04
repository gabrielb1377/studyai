import { expect, test } from "@playwright/test";
import { PDFDocument, PDFName } from "pdf-lib";
import { extractPdfText } from "./helpers/pdf-text";
import type { QuestionInput } from "../src/features/exam-studio/authoring";
import type { ExamInput } from "../src/features/exam-studio/contracts";
import type { PublishedExamVersionDetail, RetainedAssetStatus } from "../src/features/exam-studio/publish/contracts";
import { computeExamVersionDiff, evaluatePublicationChecklist, type DiffSnapshot } from "../src/features/exam-studio/publish/diff";
import {
  analyzeExportLimitations,
  buildExportJsonPayload,
  exportPublishedExam,
  renderExportHtml,
  type ResolvedExportAsset,
} from "../src/features/exam-studio/publish/exporter";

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

  test("EX-1E.P: auditoria completa de fidelidade (10 formatos, acentos, símbolos matemáticos/científicos, PNG/JPEG, diagrama, paginação e isolamento absoluto)", async () => {
    const png1x1 = new Uint8Array(
      Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=", "base64"),
    );
    // JPEG 1x1 válido mínimo (SOI + APP0 + DQT + SOF0 + DHT + SOS + EOI)
    const jpeg1x1 = new Uint8Array(
      Buffer.from(
        "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
        "base64",
      ),
    );

    const makeQ = <T extends QuestionInput>(q: T) => q;
    const allTen: Array<{ id: string; qvId: string; maxUnits: number; author: QuestionInput }> = [
      {
        id: "i-1", qvId: "qv-1", maxUnits: 100,
        author: makeQ({
          kind: "single_choice", title: "Escolha única — Óptica", discipline: "Física", topics: ["Óptica"], tags: [], difficulty: "easy", style: "college", maxUnits: 100,
          prompt: "Calcule o ângulo θ quando sen(α) ≤ ½ e λ = 550 µm (equação n₁·sen(θ₁) = n₂·sen(θ₂)).",
          assets: [{ fileId: "f-png-priv-id", hash: "hash-png-priv", kind: "image", alternative: "Diagrama de refração PNG" }],
          provenance: { kind: "manual" },
          fields: { options: [{ id: "o1", text: "30° (π/6 rad)" }, { id: "o2", text: "45° (π/4 rad)" }] },
          correction: { correctId: "o1", explanation: "SEGREDO_EXP_1" },
        }),
      },
      {
        id: "i-2", qvId: "qv-2", maxUnits: 100,
        author: makeQ({
          kind: "multiple_choice", title: "Múltiplas corretas — Conjuntos", discipline: "Matemática", topics: ["Lógica"], tags: [], difficulty: "medium", style: "college", maxUnits: 100,
          prompt: "Se A ⊂ B e x ∈ (A ∩ B), então x ∈ A ∪ B ⇒ proposição verdadeira (∀x ∈ ℝ, x² ≥ 0).",
          assets: [{ fileId: "f-jpg-priv-id", hash: "hash-jpg-priv", kind: "image", alternative: "Diagrama de Venn JPEG" }],
          provenance: { kind: "manual" },
          fields: { options: [{ id: "m1", text: "A ∩ B = A" }, { id: "m2", text: "A ∪ B = B" }, { id: "m3", text: "A ≠ B sempre" }] },
          correction: { correct: [{ optionId: "m1", units: 50 }, { optionId: "m2", units: 50 }], partial: true, explanation: "SEGREDO_EXP_2" },
        }),
      },
      {
        id: "i-3", qvId: "qv-3", maxUnits: 100,
        author: makeQ({
          kind: "true_false", title: "Verdadeiro/Falso — Termodinâmica", discipline: "Física", topics: ["Calor"], tags: [], difficulty: "easy", style: "enem", maxUnits: 100,
          prompt: "A água (H₂O) entra em ebulição a 100°C ao nível do mar; variação ΔT = 25°C equivale a ΔT = 25 K.",
          assets: [{ fileId: "f-audio-priv-id", hash: "hash-audio-priv", kind: "audio", alternative: "Narração experimental" }],
          provenance: { kind: "manual" },
          fields: {},
          correction: { correct: true, explanation: "SEGREDO_EXP_3" },
        }),
      },
      {
        id: "i-4", qvId: "qv-4", maxUnits: 100,
        author: makeQ({
          kind: "matching", title: "Associação — Unidades SI", discipline: "Física", topics: ["Unidades"], tags: [], difficulty: "easy", style: "college", maxUnits: 100,
          prompt: "Associe cada grandeza física à sua unidade científica no SI.",
          assets: [], provenance: { kind: "manual" },
          fields: { left: [{ id: "l1", text: "Resistência elétrica" }, { id: "l2", text: "Aceleração" }], right: [{ id: "r1", text: "Ω (ohm)" }, { id: "r2", text: "m/s²" }] },
          correction: { pairs: [{ leftId: "l1", rightId: "r1", units: 50 }, { leftId: "l2", rightId: "r2", units: 50 }], partial: true },
        }),
      },
      {
        id: "i-5", qvId: "qv-5", maxUnits: 100,
        author: makeQ({
          kind: "ordering", title: "Ordenação — Complexidade", discipline: "Computação", topics: ["Algoritmos"], tags: [], difficulty: "medium", style: "college", maxUnits: 100,
          prompt: "Ordene as complexidades assintóticas da menor para a maior.",
          assets: [], provenance: { kind: "manual" },
          fields: { entries: [{ id: "e1", text: "O(n²)" }, { id: "e2", text: "O(log n)" }, { id: "e3", text: "O(n)" }] },
          correction: { order: [{ entryId: "e2", units: 34 }, { entryId: "e3", units: 33 }, { entryId: "e1", units: 33 }], partial: true },
        }),
      },
      {
        id: "i-6", qvId: "qv-6", maxUnits: 100,
        author: makeQ({
          kind: "fill_blank", title: "Lacunas — Cálculo", discipline: "Cálculo", topics: ["Integrais"], tags: [], difficulty: "medium", style: "college", maxUnits: 100,
          prompt: "O valor de ∫₀^π sen(x) dx ≈ 2 e a soma ∑ (1/2ⁿ) converge para 2.",
          assets: [], provenance: { kind: "manual" },
          fields: { blanks: [{ id: "b1", text: "Integral definida" }] },
          correction: { answers: [{ blankId: "b1", units: 100, accepted: ["SEGREDO_LACUNA_2"] }], partial: false },
        }),
      },
      {
        id: "i-7", qvId: "qv-7", maxUnits: 100,
        author: makeQ({
          kind: "short_answer", title: "Resposta curta — Química", discipline: "Química", topics: ["Soluções"], tags: [], difficulty: "easy", style: "college", maxUnits: 100,
          prompt: "Qual é o nome do fenômeno de passagem direta do sólido para o gasoso?",
          assets: [], provenance: { kind: "manual" },
          fields: { hint: "Responda em uma palavra." },
          correction: { accepted: ["SEGREDO_SUBLIMACAO"] },
        }),
      },
      {
        id: "i-8", qvId: "qv-8", maxUnits: 200,
        author: makeQ({
          kind: "essay", title: "Discursiva longa + Diagrama", discipline: "Engenharia", topics: ["Arquitetura"], tags: [], difficulty: "hard", style: "college", maxUnits: 200,
          prompt: [
            "Analise o fluxo de arquitetura abaixo e elabore uma argumentação completa considerando tolerância a falhas, consistência transacional e isolamento entre contas.",
            "```mermaid",
            "flowchart LR",
            "  Cliente --> API[Gateway CSRF]",
            "  API --> PG[(PostgreSQL 18)]",
            "```",
            "Texto longo complementar para validação de paginação e quebra de página: ".repeat(14),
          ].join("\n\n"),
          assets: [], provenance: { kind: "manual" },
          fields: { hint: "Estruture introdução, desenvolvimento e conclusão." },
          correction: {
            reference: "SEGREDO_REF_ESSAY_LONG",
            rubric: [{ id: "re1", description: "SEGREDO_RUBRICA_ESSAY", maxUnits: 150 }],
            justification: { prompt: "Justifique a escolha de transação ACID.", rubric: [{ id: "rj1", description: "SEGREDO_JUSTIF_RUBRIC", maxUnits: 50 }] },
          },
        }),
      },
      {
        id: "i-9", qvId: "qv-9", maxUnits: 100,
        author: makeQ({
          kind: "calculation", title: "Cálculo — Eletricidade", discipline: "Física", topics: ["Circuitos"], tags: [], difficulty: "medium", style: "college", maxUnits: 100,
          prompt: "Dado R = 470 Ω e I = 2×10⁻³ A, determine a tensão V = R·I (considere √4 = 2 e g ≈ 9,81 m/s²).",
          assets: [], provenance: { kind: "manual" },
          fields: { unit: "V" },
          correction: { value: 0.94, tolerance: 0.02, rubric: [{ id: "rc1", description: "SEGREDO_RUBRICA_CALC", maxUnits: 100 }] },
        }),
      },
      {
        id: "i-10", qvId: "qv-10", maxUnits: 200,
        author: makeQ({
          kind: "programming", title: "Programação — Soma segura", discipline: "Computação", topics: ["TypeScript"], tags: [], difficulty: "hard", style: "college", maxUnits: 200,
          prompt: "Implemente uma função pura que retorne ∑ xᵢ com validação de finitude e proteção contra XSS <img src=x onerror=alert(1)>.",
          assets: [], provenance: { kind: "manual" },
          fields: { language: "TypeScript" },
          correction: {
            reference: "SEGREDO_CODE_REF",
            rubric: [{ id: "rp1", description: "SEGREDO_RUBRICA_PROG", maxUnits: 200 }],
          },
        }),
      },
    ];

    const mediaAssets: RetainedAssetStatus[] = [
      { fileId: "f-png-priv-id", hash: "hash-png-priv", kind: "image", alternative: "Diagrama de refração PNG", questionVersionId: "qv-1", questionTitle: "Escolha única", available: true, retainedByPublishedVersion: true, mimeType: "image/png" },
      { fileId: "f-jpg-priv-id", hash: "hash-jpg-priv", kind: "image", alternative: "Diagrama de Venn JPEG", questionVersionId: "qv-2", questionTitle: "Múltiplas corretas", available: true, retainedByPublishedVersion: true, mimeType: "image/jpeg" },
      { fileId: "f-audio-priv-id", hash: "hash-audio-priv", kind: "audio", alternative: "Narração experimental", questionVersionId: "qv-3", questionTitle: "Verdadeiro/Falso", available: true, retainedByPublishedVersion: true, mimeType: "audio/mpeg" },
    ];

    const resolvedAssets = new Map<string, ResolvedExportAsset>([
      ["f-png-priv-id:hash-png-priv", { fileId: "f-png-priv-id", hash: "hash-png-priv", mimeType: "image/png", bytes: png1x1 }],
      ["f-jpg-priv-id:hash-jpg-priv", { fileId: "f-jpg-priv-id", hash: "hash-jpg-priv", mimeType: "image/jpeg", bytes: jpeg1x1 }],
    ]);

    const warnings = analyzeExportLimitations({
      title: "Avaliação Geral — Acentuação & Fórmulas",
      instructions: "Resolva com clareza.",
      texts: allTen.map((x) => x.author.prompt),
      mediaAssets,
    });
    // Áudio gera aviso explícito antes da exportação; PNG/JPEG não geram aviso
    expect(warnings.some((w) => w.code === "MEDIA_NOT_EMBEDDABLE_IN_PDF" && w.kind === "audio")).toBe(true);
    expect(warnings.some((w) => w.fileId === "f-png-priv-id")).toBe(false);
    expect(warnings.some((w) => w.fileId === "f-jpg-priv-id")).toBe(false);

    const version: PublishedExamVersionDetail = {
      id: "99999999-9999-4999-8999-999999999999",
      examId: "88888888-8888-4888-8888-888888888888",
      versionNumber: 3,
      sourceRevision: 7,
      createdAt: "2026-12-03T22:00:00.000Z",
      title: "Avaliação Geral — Acentuação & Fórmulas",
      instructions: "Resolva todas as 10 questões com clareza.",
      releaseNotes: "SEGREDO_RELEASE_NOTES_INTERNAS",
      contentHash: "SEGREDO_CONTENT_HASH_INTERNO_XYZ",
      totalUnits: 1200,
      questionCount: 10,
      mediaCount: 3,
      previousVersionId: null,
      changeSummary: null,
      mediaAssets,
      exportWarnings: warnings,
      items: allTen.map(({ id, qvId, maxUnits, author }) => ({
        id,
        questionVersionId: qvId,
        maxUnits,
        question: {
          kind: author.kind,
          prompt: author.prompt,
          difficulty: author.difficulty,
          assets: author.assets,
          justificationPrompt: author.correction.justification?.prompt ?? null,
          fields: author.fields,
        } as PublishedExamVersionDetail["items"][number]["question"],
        authorQuestion: author,
      })),
    };

    // 1. JSON participante: sem gabaritos, rubricas, IDs internos, hashes ou fileIds
    const studentJsonRaw = JSON.stringify(buildExportJsonPayload(version, "student"));
    for (const forbidden of [
      "SEGREDO_EXP_1", "SEGREDO_EXP_2", "SEGREDO_EXP_3", "SEGREDO_LACUNA_2", "SEGREDO_SUBLIMACAO",
      "SEGREDO_REF_ESSAY_LONG", "SEGREDO_RUBRICA_ESSAY", "SEGREDO_JUSTIF_RUBRIC", "SEGREDO_RUBRICA_CALC",
      "SEGREDO_CODE_REF", "SEGREDO_RUBRICA_PROG", "SEGREDO_RELEASE_NOTES_INTERNAS", "SEGREDO_CONTENT_HASH_INTERNO_XYZ",
      "99999999-9999-4999-8999-999999999999", "88888888-8888-4888-8888-888888888888",
      "f-png-priv-id", "f-jpg-priv-id", "f-audio-priv-id", "hash-png-priv", "sourceRevision", "questionVersionId",
    ]) {
      expect(studentJsonRaw, `JSON participante vazou: ${forbidden}`).not.toContain(forbidden);
    }

    // 2. HTML participante: PNG & JPEG embutidos, áudio sinalizado, XSS escapado, sem segredos/IDs internos
    const studentHtml = renderExportHtml(version, "student", resolvedAssets);
    expect(studentHtml).toContain("data:image/png;base64,");
    expect(studentHtml).toContain("data:image/jpeg;base64,");
    expect(studentHtml).toContain("Narração experimental");
    expect(studentHtml).not.toContain("<img src=x onerror=alert(1)>");
    expect(studentHtml).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(studentHtml).not.toContain("SEGREDO_");
    expect(studentHtml).not.toContain("f-png-priv-id");
    expect(studentHtml).not.toContain("Revisão fonte");

    // 3. PDF participante: extração determinística de texto, imagens XObject reais, >= 2 páginas, zero segredos
    const studentPdf = await exportPublishedExam(version, "pdf", "student", resolvedAssets);
    const pdfDoc = await PDFDocument.load(studentPdf.body);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(2);

    // Verificar incorporação real de 2 XObjects de imagem (PNG + JPEG) no catálogo de objetos do PDF
    let embeddedImageObjects = 0;
    for (const [, obj] of pdfDoc.context.enumerateIndirectObjects()) {
      const dict = (obj as { dict?: { get?: (k: unknown) => unknown } }).dict;
      if (dict?.get?.(PDFName.of("Subtype")) === PDFName.of("Image")) {
        embeddedImageObjects += 1;
      }
    }
    expect(embeddedImageObjects).toBe(2);

    // Extração determinística do conteúdo do PDF (WinAnsi + verificação de streams Symbol)
    const extractedStudent = extractPdfText(Buffer.from(studentPdf.body));
    expect(extractedStudent).toContain("Acentuação");
    expect(extractedStudent).toContain("Questão 1");
    expect(extractedStudent).toContain("Questão 10");
    expect(extractedStudent).toContain("flowchart LR");
    expect(extractedStudent).toContain("m/s²");
    expect(extractedStudent).toContain("µm");
    expect(extractedStudent).toContain("100°C");
    expect(extractedStudent).toContain("Anexo Áudio não incorporável em PDF");
    expect(extractedStudent).toContain("Justificativa obrigatória");
    expect(extractedStudent).toContain("Página 1/");
    expect(extractedStudent).toContain("Página 2/");
    // Verificar que símbolos matemáticos não foram silenciosamente corrompidos para "?"
    expect(extractedStudent).not.toContain("sen(?)");
    expect(extractedStudent).not.toContain("470 ?");
    expect(extractedStudent).not.toContain("SEGREDO_");
    expect(extractedStudent).not.toContain("f-png-priv-id");
    expect(extractedStudent).not.toContain("Revisão 7");

    // Verificar que a fonte Symbol foi efetivamente incorporada no catálogo de objetos do PDF
    let hasSymbolFont = false;
    for (const [, obj] of pdfDoc.context.enumerateIndirectObjects()) {
      const candidate = obj as { get?: (k: unknown) => unknown; dict?: { get?: (k: unknown) => unknown } };
      const lookup = typeof candidate.get === "function" ? candidate : candidate.dict;
      if (lookup?.get?.(PDFName.of("BaseFont")) === PDFName.of("Symbol")) {
        hasSymbolFont = true;
      }
    }
    expect(hasSymbolFont).toBe(true);
    expect(Buffer.from(studentPdf.body).toString("latin1")).not.toContain("SEGREDO_");

    // 4. PDF Gabarito: extração determinística confirma presença de gabarito, rubrica e hash
    const keyPdf = await exportPublishedExam(version, "pdf", "answer_key", resolvedAssets);
    const extractedKey = extractPdfText(Buffer.from(keyPdf.body));
    expect(extractedKey).toContain("SEGREDO_EXP_1");
    expect(extractedKey).toContain("SEGREDO_REF_ESSAY_LONG");
    expect(extractedKey).toContain("SEGREDO_RUBRICA_PROG");
    expect(extractedKey).toContain("SEGREDO_CONTENT_");
  });
});
