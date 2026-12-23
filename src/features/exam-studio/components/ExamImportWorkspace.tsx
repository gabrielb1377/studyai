"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  FileCode2,
  FileSpreadsheet,
  FileText,
  ImageIcon,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SessionChangedError, SessionOperationManager } from "@/features/account/SessionOperationManager";
import { difficulties, examStyles, type Difficulty, type ExamStyle } from "../contracts";
import type { QuestionInput } from "../authoring";
import { ExamStudioClient } from "../ExamStudioClient";
import { difficultyLabels, examStyleLabels, questionKindLabels } from "../labels";
import { matchKey } from "../import/externalKey";
import { QuestionEditorForm } from "./QuestionEditorForm";
import type {
  CandidateQuestion,
  DuplicateResolution,
  ExtractedDocument,
  ImportBatchDefaults,
  ImportBatchReport,
  ImportProgress,
  ImportSourceKind,
} from "../import/contracts";
import { DEFAULT_IMPORT_BATCH_DEFAULTS, applySuggestedAnswerKeyToDraft } from "../import/questionSegmenter";
import { CSV_IMPORT_TEMPLATE, JSON_IMPORT_TEMPLATE } from "../import/structuredImport";
import { runMaterialExtraction } from "../import/materialExtractor";
import {
  detectCandidateDuplicates,
  fingerprintAccountQuestions,
  hasUnresolvedExactDuplicate,
  isSkippedByDuplicate,
  type AccountQuestionSnapshot,
} from "../import/deduplication";
import { isSafeLocalPreviewDataUrl } from "../import/fileSecurity";
import { persistImportBatch } from "../import/batchPersister";

type WizardStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const STEPS: ReadonlyArray<{ id: WizardStep; label: string }> = [
  { id: 1, label: "Origem" },
  { id: 2, label: "Material" },
  { id: 3, label: "Extração" },
  { id: 4, label: "Revisão" },
  { id: 5, label: "Duplicatas" },
  { id: 6, label: "Confirmar" },
  { id: 7, label: "Relatório" },
];

const SOURCE_OPTIONS: ReadonlyArray<{
  kind: ImportSourceKind;
  title: string;
  description: string;
  accept?: string;
  capture?: "environment";
  icon: typeof FileText;
}> = [
  {
    kind: "pdf",
    title: "PDF (textual, escaneado ou misto)",
    description: "Inclui provas exportadas do Google Docs em PDF. OCR local por página quando necessário.",
    accept: ".pdf,application/pdf",
    icon: FileText,
  },
  {
    kind: "docx",
    title: "DOCX / Google Docs exportado",
    description: "Lê parágrafos, listas e tabelas localmente com verificação de segurança.",
    accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    icon: FileText,
  },
  {
    kind: "image",
    title: "Imagem (PNG, JPEG ou WebP)",
    description: "OCR local com Tesseract (Português e Inglês) sem envio externo.",
    accept: ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp",
    icon: ImageIcon,
  },
  {
    kind: "camera",
    title: "Captura pela câmera",
    description: "Fotografe uma página impressa diretamente no celular ou tablet.",
    accept: "image/*",
    capture: "environment",
    icon: Camera,
  },
  {
    kind: "paste",
    title: "Texto colado",
    description: "Cole enunciados, alternativas e bloco de gabarito diretamente.",
    icon: ClipboardPaste,
  },
  {
    kind: "json",
    title: "JSON estruturado",
    description: "Template documentado para os 10 formatos canônicos do Exam Studio.",
    accept: ".json,application/json",
    icon: FileCode2,
  },
  {
    kind: "csv",
    title: "CSV estruturado",
    description: "Planilha UTF-8 com cabeçalho e opções separadas por pipe (|).",
    accept: ".csv,text/csv",
    icon: FileSpreadsheet,
  },
];

const selectCls =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function downloadTextFile(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExamImportWorkspace({ ownerId }: { ownerId: string }) {
  const [step, setStep] = useState<WizardStep>(1);
  const stepperRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const stepper = stepperRef.current;
    const active = stepper?.querySelector('[aria-current="step"]');
    if (!stepper || !active) return;
    const rail = stepper.getBoundingClientRect();
    const button = active.getBoundingClientRect();
    if (button.right > rail.right) stepper.scrollLeft += button.right - rail.right;
    else if (button.left < rail.left) stepper.scrollLeft += button.left - rail.left;
  }, [step]);
  const [sourceKind, setSourceKind] = useState<ImportSourceKind>("paste");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [answerKey,setAnswerKey] = useState("");
  const [keyReport,setKeyReport] = useState("");
  const [board,setBoard] = useState("");
  const [pastedText, setPastedText] = useState("");
  const [defaults, setDefaults] = useState<ImportBatchDefaults>(DEFAULT_IMPORT_BATCH_DEFAULTS);
  const [progress, setProgress] = useState<ImportProgress>({
    phase: "idle",
    percent: 0,
    message: "Aguardando material.",
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [accountSnapshotWarning, setAccountSnapshotWarning] = useState<string | null>(null);

  const [document, setDocument] = useState<ExtractedDocument | null>(null);
  const [candidates, setCandidates] = useState<CandidateQuestion[]>([]);
  const [accountSnapshots, setAccountSnapshots] = useState<AccountQuestionSnapshot[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [mobilePane, setMobilePane] = useState<"source" | "editor">("editor");
  const [editingCandidateId, setEditingCandidateId] = useState<string | null>(null);

  const [operationId, setOperationId] = useState<string>(() => crypto.randomUUID());
  const [persisting, setPersisting] = useState(false);
  const [report, setReport] = useState<ImportBatchReport | null>(null);

  const extractAbortRef = useRef<AbortController | null>(null);
  const persistAbortRef = useRef<AbortController | null>(null);
  const mountedSessionRef = useRef(SessionOperationManager.current());

  useEffect(() => {
    mountedSessionRef.current = SessionOperationManager.current();
    return () => {
      extractAbortRef.current?.abort();
      persistAbortRef.current?.abort();
    };
  }, [ownerId]);

  const isCurrentSession = () => {
    const cur = SessionOperationManager.current();
    return (
      !cur.suspended &&
      cur.userId === ownerId &&
      cur.generation === mountedSessionRef.current.generation
    );
  };

  const activeCandidate = candidates[activeIndex] ?? null;

  const activeSourcePage = useMemo(() => {
    if (!document || document.pages.length === 0) return null;
    const targetPage = activeCandidate?.sourcePage ?? activePage;
    return document.pages.find((p) => p.page === targetPage) ?? document.pages[0];
  }, [document, activeCandidate, activePage]);

  const exactDuplicateCandidates = useMemo(
    () =>
      candidates.filter((c) =>
        c.duplicates.some((d) => d.matchType === "exact_fingerprint"),
      ),
    [candidates],
  );

  const similarNoticeCandidates = useMemo(
    () =>
      candidates.filter(
        (c) =>
          !c.duplicates.some((d) => d.matchType === "exact_fingerprint") &&
          c.duplicates.some((d) => d.matchType === "similar_text"),
      ),
    [candidates],
  );

  const summaryCounts = useMemo(() => {
    let readyToCreate = 0;
    let skipDuplicate = 0;
    let skipUnselected = 0;
    let skipIncomplete = 0;
    for (const c of candidates) {
      if (!c.selected) skipUnselected += 1;
      else if (isSkippedByDuplicate(c) || hasUnresolvedExactDuplicate(c)) skipDuplicate += 1;
      else if (c.incomplete) skipIncomplete += 1;
      else readyToCreate += 1;
    }
    return { readyToCreate, skipDuplicate, skipUnselected, skipIncomplete };
  }, [candidates]);

  const loadAccountSnapshots = async (): Promise<AccountQuestionSnapshot[]> => {
    const op = SessionOperationManager.start(ownerId);
    try {
      const page = await ExamStudioClient.listQuestions({ page: 1, limit: 50, archived: false }, op);
      op.assertCurrent();
      const drafts = await Promise.all(
        page.items.map((item) => ExamStudioClient.getQuestion(item.id, op)),
      );
      op.assertCurrent();
      return fingerprintAccountQuestions(drafts);
    } finally {
      op.release();
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setErrorMessage(null);
  };

  const handleStartExtraction = async () => {
    setErrorMessage(null);
    setStatusNotice(null);
    setAccountSnapshotWarning(null);
    setReport(null);

    if (sourceKind === "paste" && !pastedText.trim()) {
      setErrorMessage("Cole o texto das questões antes de continuar.");
      return;
    }
    if (sourceKind !== "paste" && !selectedFile) {
      setErrorMessage("Selecione ou capture um arquivo antes de continuar.");
      return;
    }

    let sessionOp: ReturnType<typeof SessionOperationManager.start>;
    try {
      sessionOp = SessionOperationManager.start(ownerId);
    } catch {
      setErrorMessage("Sessão alterada. Faça login novamente para importar.");
      return;
    }

    const abortController = new AbortController();
    extractAbortRef.current = abortController;
    const onSessionAbort = () => abortController.abort(new SessionChangedError());
    sessionOp.signal.addEventListener("abort", onSessionAbort, { once: true });

    setStep(3);
    setProgress({ phase: "validating", percent: 5, message: "Preparando extração local…" });

    try {
      const extracted = await runMaterialExtraction({
        sourceKind,
        file: selectedFile ?? undefined,
        pastedText,
        defaults,
        signal: abortController.signal,
        onProgress: (next) => {
          if (isCurrentSession()) setProgress(next);
        },
      });

      sessionOp.assertCurrent();
      if (!isCurrentSession()) return;

      setProgress({ phase: "deduplicating", percent: 94, message: "Verificando duplicatas no lote e no banco…" });

      let snapshots: AccountQuestionSnapshot[] = [];
      try {
        snapshots = await loadAccountSnapshots();
      } catch (err) {
        if (err instanceof SessionChangedError) throw err;
        setAccountSnapshotWarning("Banco de questões indisponível. A prévia permanece disponível, mas não foi possível verificar duplicatas com questões existentes. Confira a conexão e a configuração do PostgreSQL antes de importar.");
      }

      sessionOp.assertCurrent();
      if (!isCurrentSession()) return;

      const deduped = await detectCandidateDuplicates(extracted.candidates, snapshots);
      sessionOp.assertCurrent();
      if (!isCurrentSession()) return;

      setDocument(extracted.document);
      setAccountSnapshots(snapshots);
      setCandidates(deduped);
      setActiveIndex(0);
      setActivePage(extracted.document.pages[0]?.page ?? 1);
      setEditingCandidateId(null);
      setOperationId(crypto.randomUUID());
      setProgress({ phase: "reviewing", percent: 100, message: "Extração concluída." });
      setStep(4);
    } catch (error) {
      if (!isCurrentSession()) return;
      if (error instanceof SessionChangedError) {
        setErrorMessage("A sessão foi alterada durante a extração. Operação descartada com segurança.");
        setStep(2);
      } else if (error instanceof DOMException && error.name === "AbortError") {
        setStatusNotice("Extração cancelada com segurança. Nenhuma questão foi gravada.");
        setProgress({ phase: "cancelled", percent: 0, message: "Cancelado pelo usuário." });
        setStep(2);
      } else {
        setErrorMessage(error instanceof Error ? error.message : "Falha na extração do material.");
        setProgress({ phase: "failed", percent: 0, message: "Falha na extração." });
        setStep(2);
      }
    } finally {
      sessionOp.signal.removeEventListener("abort", onSessionAbort);
      sessionOp.release();
      extractAbortRef.current = null;
    }
  };

  const handleCancelExtraction = () => {
    extractAbortRef.current?.abort();
  };

  const recheckDuplicates = async (nextCandidates: CandidateQuestion[]) => {
    const updated = await detectCandidateDuplicates(nextCandidates, accountSnapshots);
    if (isCurrentSession()) setCandidates(updated);
  };

  const handleUpdateCandidateDraft = async (tempId: string, nextDraft: QuestionInput) => {
    const next = candidates.map((c) => {
      if (c.tempId !== tempId) return c;
      return {
        ...c,
        draft: { ...nextDraft, provenance: { ...nextDraft.provenance, kind: "import" as const } },
        incomplete: false,
        missingFields: [],
        reviewed: true,
        warnings: c.warnings.filter(
          (w) => w.code !== "INCOMPLETE_QUESTION" && w.code !== "MISSING_CORRECTION",
        ),
      };
    });
    setEditingCandidateId(null);
    setStatusNotice("Questão candidata atualizada na revisão (ainda não gravada no banco).");
    await recheckDuplicates(next);
  };

  const handleApplySuggestion = async (tempId: string) => {
    const target = candidates.find((c) => c.tempId === tempId);
    if (!target?.suggestedAnswerKey) return;
    const applied = applySuggestedAnswerKeyToDraft(target.draft, target.suggestedAnswerKey);
    if (!applied.applied) {
      setErrorMessage(applied.reason ?? "Não foi possível aplicar a sugestão automaticamente.");
      return;
    }
    setErrorMessage(null);
    const next = candidates.map((c) => {
      if (c.tempId !== tempId) return c;
      const remainingMissing = c.missingFields.filter((m) => !/gabarito|corret|valor/i.test(m));
      return {
        ...c,
        draft: applied.draft,
        incomplete: remainingMissing.length > 0,
        missingFields: remainingMissing,
        suggestedAnswerKey: c.suggestedAnswerKey
          ? { ...c.suggestedAnswerKey, applied: true, approved: false as const }
          : undefined,
        warnings: c.warnings.filter((w) => w.code !== "MISSING_CORRECTION"),
      };
    });
    setStatusNotice("Sugestão aplicada ao rascunho em revisão. Lembre-se de conferir no editor antes de importar.");
    await recheckDuplicates(next);
  };

  const handleRemoveCandidate = async (tempId: string) => {
    const next = candidates.filter((c) => c.tempId !== tempId);
    if (activeIndex >= next.length) setActiveIndex(Math.max(0, next.length - 1));
    if (editingCandidateId === tempId) setEditingCandidateId(null);
    await recheckDuplicates(next);
  };

  const handleBatchMetadataApply = () => {
    setCandidates((prev) =>
      prev.map((c) =>
        c.selected
          ? {
              ...c,
              draft: {
                ...c.draft,
                discipline: defaults.discipline.trim() || c.draft.discipline,
                topics: defaults.topic.trim() ? [defaults.topic.trim()] : c.draft.topics,
                difficulty: defaults.difficulty,
                style: defaults.style,
                tags: board.trim() ? [...c.draft.tags.filter(tag => !tag.startsWith("Banca · ")), "Banca · " + board.trim()] : c.draft.tags,
              },
            }
          : c,
      ),
    );
    setStatusNotice("Disciplina, tema, dificuldade e estilo aplicados às questões selecionadas.");
  };

  const handleDuplicateResolution = (tempId: string, resolution: DuplicateResolution) => {
    setCandidates((prev) =>
      prev.map((c) => {
        if (c.tempId !== tempId) return c;
        return {
          ...c,
          duplicates: c.duplicates.map((d) =>
            d.matchType === "exact_fingerprint" ? { ...d, resolution } : d,
          ),
        };
      }),
    );
    if (resolution === "review") {
      const idx = candidates.findIndex((c) => c.tempId === tempId);
      if (idx >= 0) {
        setActiveIndex(idx);
        setEditingCandidateId(tempId);
        setStep(4);
      }
    }
  };

  const handleConfirmPersist = async (retryPrevious = false) => {
    setErrorMessage(null);
    setStatusNotice(null);

    let sessionOp: ReturnType<typeof SessionOperationManager.start>;
    try {
      sessionOp = SessionOperationManager.start(ownerId);
    } catch {
      setErrorMessage("Sessão alterada. Faça login novamente antes de persistir.");
      return;
    }

    const cancelController = new AbortController();
    persistAbortRef.current = cancelController;
    setPersisting(true);

    try {
      const batchReport = await persistImportBatch({
        operationId,
        operation: sessionOp,
        candidates,
        previousReport: retryPrevious ? report : null,
        cancelSignal: cancelController.signal,
        onProgress: (next) => {
          if (isCurrentSession()) setProgress(next);
        },
        createQuestion: (payload, op) => ExamStudioClient.createQuestion(payload, op),
      });

      if (!isCurrentSession()) return;
      setReport(batchReport);
      setStep(7);
    } finally {
      sessionOp.release();
      persistAbortRef.current = null;
      if (isCurrentSession()) setPersisting(false);
    }
  };

  const handleCancelPersist = () => {
    persistAbortRef.current?.abort();
  };

  const handleResetAll = () => {
    extractAbortRef.current?.abort();
    persistAbortRef.current?.abort();
    setStep(1);
    setSelectedFile(null);
    setPastedText("");
    setDocument(null);
    setCandidates([]);
    setBoard(""); setAnswerKey(""); setKeyReport("");
    setReport(null);
    setErrorMessage(null);
    setStatusNotice(null);
    setAccountSnapshotWarning(null);
    setEditingCandidateId(null);
    setOperationId(crypto.randomUUID());
  };

  const currentSourceMeta = SOURCE_OPTIONS.find((s) => s.kind === sourceKind) ?? SOURCE_OPTIONS[0];

  return (
    <div className="space-y-5 pb-16">
      {/* Stepper */}
      <p role="status" className="text-xs font-medium text-muted-foreground sm:hidden">
        Etapa {step} de {STEPS.length} · {STEPS[step - 1].label}
      </p>
      <nav ref={stepperRef} aria-label="Etapas da importação de provas" className="overflow-x-auto pb-1">
        <ol className="flex min-w-max items-center gap-1.5 text-xs">
          {STEPS.map((item) => {
            const active = item.id === step;
            const done = item.id < step;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={item.id > step || persisting || step === 3}
                  aria-current={active ? "step" : undefined}
                  onClick={() => {
                    if (item.id < step && !persisting) setStep(item.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : done
                        ? "border-border bg-muted/60 text-foreground hover:bg-muted"
                        : "border-transparent bg-muted/20 text-muted-foreground opacity-70"
                  }`}
                >
                  <span className="font-mono text-[11px]">{item.id}.</span>
                  <span>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {errorMessage && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {statusNotice && (
        <div role="status" className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm text-foreground">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}
      {accountSnapshotWarning && (
        <div role="status" className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-foreground">
          {accountSnapshotWarning}
        </div>
      )}

      {/* ETAPA 1 — Selecionar origem */}
      {step === 1 && (
        <section aria-labelledby="ex1c-step1-title" className="space-y-4">
          <div>
            <h2 id="ex1c-step1-title" className="text-base font-semibold">
              1. Selecionar origem do material
            </h2>
            <p className="text-sm text-muted-foreground">
              Todo processamento ocorre localmente (custo R$ 0). Questões importadas sempre entram como rascunho após sua revisão.
            </p>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {SOURCE_OPTIONS.map((option) => {
              const Icon = option.icon;
              const selected = sourceKind === option.kind;
              return (
                <button
                  key={option.kind}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setSourceKind(option.kind);
                    setSelectedFile(null);
                    setErrorMessage(null);
                  }}
                  className={`flex flex-col items-start gap-1.5 rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:bg-muted/40"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium text-sm">
                    <Icon className="size-4 text-primary" aria-hidden="true" />
                    <span>{option.title}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{option.description}</p>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 max-lg:sticky max-lg:bottom-16 max-lg:z-10 max-lg:bg-card max-lg:pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadTextFile("template-ex1c.json", JSON_IMPORT_TEMPLATE, "application/json")}
              >
                <FileCode2 className="mr-1.5 size-3.5" aria-hidden="true" />
                Baixar template JSON
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadTextFile("template-ex1c.csv", CSV_IMPORT_TEMPLATE, "text/csv")}
              >
                <FileSpreadsheet className="mr-1.5 size-3.5" aria-hidden="true" />
                Baixar template CSV
              </Button>
            </div>
            <Button type="button" size="sm" onClick={() => setStep(2)}>
              Avançar para material
              <ChevronRight className="ml-1 size-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      )}

      {/* ETAPA 2 — Enviar ou capturar material */}
      {step === 2 && (
        <section aria-labelledby="ex1c-step2-title" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="ex1c-step2-title" className="text-base font-semibold">
                2. {currentSourceMeta.title}
              </h2>
              <p className="text-sm text-muted-foreground">{currentSourceMeta.description}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setStep(1)}>
              <ChevronLeft className="mr-1 size-4" aria-hidden="true" />
              Trocar origem
            </Button>
          </div>

          {sourceKind === "paste" ? (
            <div className="space-y-2">
              <label htmlFor="ex1c-paste-input" className="text-sm font-medium">
                Cole o texto das questões (com ou sem bloco de gabarito ao final)
              </label>
              <Textarea
                id="ex1c-paste-input"
                rows={10}
                placeholder={"Questão 1. Qual é a capital do Brasil?\nA) São Paulo\nB) Brasília\nC) Recife\n\nGabarito:\n1-B"}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border bg-card p-4">
              <label htmlFor="ex1c-file-input" className="block text-sm font-medium">
                {sourceKind === "camera" ? "Capturar foto pela câmera" : "Selecionar arquivo local"}
              </label>
              <Input
                id="ex1c-file-input"
                type="file"
                accept={currentSourceMeta.accept}
                capture={currentSourceMeta.capture}
                onChange={handleFileChange}
              />
              {selectedFile && (
                <p className="text-xs text-muted-foreground">
                  Selecionado: <strong>{selectedFile.name}</strong> ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                </p>
              )}
              {(sourceKind === "json" || sourceKind === "csv") && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      navigator.clipboard?.writeText(sourceKind === "json" ? JSON_IMPORT_TEMPLATE : CSV_IMPORT_TEMPLATE)
                    }
                  >
                    <Copy className="mr-1 size-3" aria-hidden="true" />
                    Copiar exemplo {sourceKind.toUpperCase()}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Metadados padrão do lote */}
          <fieldset className="grid gap-3 rounded-lg border bg-muted/20 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="px-1 text-xs font-semibold text-muted-foreground">
              Padrões iniciais do lote (editáveis depois)
            </legend>
            <div className="space-y-1">
              <label htmlFor="ex1c-def-disc" className="text-xs font-medium">Disciplina</label>
              <Input
                id="ex1c-def-disc"
                value={defaults.discipline}
                onChange={(e) => setDefaults({ ...defaults, discipline: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ex1c-def-topic" className="text-xs font-medium">Tema</label>
              <Input
                id="ex1c-def-topic"
                value={defaults.topic}
                onChange={(e) => setDefaults({ ...defaults, topic: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ex1c-def-diff" className="text-xs font-medium">Dificuldade</label>
              <select
                id="ex1c-def-diff"
                className={selectCls}
                value={defaults.difficulty}
                onChange={(e) => setDefaults({ ...defaults, difficulty: e.target.value as Difficulty })}
              >
                {difficulties.map((d) => (
                  <option key={d} value={d}>{difficultyLabels[d]}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="ex1c-def-style" className="text-xs font-medium">Estilo</label>
              <select
                id="ex1c-def-style"
                className={selectCls}
                value={defaults.style}
                onChange={(e) => setDefaults({ ...defaults, style: e.target.value as ExamStyle })}
              >
                {examStyles.map((s) => (
                  <option key={s} value={s}>{examStyleLabels[s]}</option>
                ))}
              </select>
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" onClick={handleStartExtraction}>
              <Upload className="mr-1.5 size-4" aria-hidden="true" />
              Extrair e segmentar questões
            </Button>
          </div>
        </section>
      )}

      {/* ETAPA 3 — Acompanhar extração */}
      {step === 3 && (
        <section aria-labelledby="ex1c-step3-title" className="space-y-4 rounded-lg border bg-card p-5">
          <h2 id="ex1c-step3-title" className="text-base font-semibold">
            3. Extraindo material localmente
          </h2>
          <p role="status" className="text-sm text-muted-foreground">{progress.message}</p>
          <div
            role="progressbar"
            aria-valuenow={progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso da extração"
            className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full bg-primary transition-[width] motion-reduce:transition-none"
              style={{ width: `${Math.max(4, progress.percent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {progress.totalPages ? `Página ${progress.currentPage ?? 1} de ${progress.totalPages}` : "Processamento local"}
            </span>
            <span>{progress.percent}%</span>
          </div>
          <Button type="button" size="sm" variant="destructive" onClick={handleCancelExtraction}>
            Cancelar extração
          </Button>
        </section>
      )}

      {/* ETAPA 4 — Revisar questões */}
      {step === 4 && (
        <section aria-labelledby="ex1c-step4-title" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="ex1c-step4-title" className="text-base font-semibold">
                4. Revisar questões candidatas ({candidates.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Nenhuma questão foi gravada ainda. Revise trechos incertos, gabaritos sugeridos e metadados.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setCandidates((prev) => prev.map((c) => ({ ...c, selected: true })))}
              >
                Selecionar todas
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setCandidates((prev) => prev.map((c) => ({ ...c, selected: false })))}
              >
                Desmarcar todas
              </Button>
              <Button type="button" size="xs" variant="ghost" onClick={handleResetAll}>
                Cancelar importação
              </Button>
            </div>
          </div>

          {/* Ajuste em lote */}
          <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/20 p-3">
            <div className="min-w-[8rem] flex-1 space-y-1">
              <label htmlFor="ex1c-batch-disc" className="text-[11px] font-medium">Disciplina (lote)</label>
              <Input
                id="ex1c-batch-disc"
                className="h-8 text-xs"
                value={defaults.discipline}
                onChange={(e) => setDefaults({ ...defaults, discipline: e.target.value })}
              />
            </div>
            <div className="min-w-[8rem] flex-1 space-y-1">
              <label htmlFor="ex1c-batch-topic" className="text-[11px] font-medium">Tema (lote)</label>
              <Input
                id="ex1c-batch-topic"
                className="h-8 text-xs"
                value={defaults.topic}
                onChange={(e) => setDefaults({ ...defaults, topic: e.target.value })}
              />
            </div>
            <div className="min-w-[7rem] space-y-1">
              <label htmlFor="ex1c-batch-diff" className="text-[11px] font-medium">Dificuldade</label>
              <select
                id="ex1c-batch-diff"
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={defaults.difficulty}
                onChange={(e) => setDefaults({ ...defaults, difficulty: e.target.value as Difficulty })}
              >
                {difficulties.map((d) => (
                  <option key={d} value={d}>{difficultyLabels[d]}</option>
                ))}
              </select>
            </div>
            <label className="grid min-w-0 gap-1 text-xs">Banca<input className="h-8 min-w-0 rounded border bg-background px-2" value={board} maxLength={35} onChange={e => setBoard(e.target.value)} /></label>
            <select aria-label="Estilo do lote" className="h-8 max-w-full rounded border bg-background px-2 text-xs" value={defaults.style} onChange={e => setDefaults({...defaults,style:e.target.value as ExamStyle})}>
              {examStyles.map(s => <option key={s} value={s}>{examStyleLabels[s]}</option>)}
            </select>
            <Button type="button" size="xs" variant="secondary" onClick={handleBatchMetadataApply}>
              Aplicar às selecionadas
            </Button>
          </div>

          {candidates.length === 0 ? (
            <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
              Nenhuma questão candidata restou na revisão.
            </div>
          ) : (
            <>
              <details className="rounded-xl bg-muted/40 p-3 text-sm">
                <summary className="cursor-pointer font-medium">Conferir gabarito separado e duplicatas</summary>
                <div className="studio-form mt-2 grid gap-2">
                  <label>Gabarito em texto ou tabela<textarea value={answerKey} maxLength={24000} onChange={e => setAnswerKey(e.target.value)} placeholder="1-A, 2-C, 3-B" /></label>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" type="button" disabled={!answerKey.trim()} onClick={() => {
                      const {next,issues,matched} = matchKey(answerKey,candidates);
                      setCandidates(next);setKeyReport(`${matched} ${matched === 1 ? "sugestão" : "sugestões"} para conferir. ${issues.join(" · ")}`);
                    }}>Cruzar gabarito</Button>
                    <Button size="sm" variant="outline" type="button" onClick={() => {
                      const keep = candidates.filter(c => !c.selected || !c.duplicates.some(d => d.matchType === "exact_fingerprint" &&
                        (d.scope === "account" || candidates.findIndex(k => k.fingerprint === c.fingerprint) < candidates.indexOf(c))));
                      const removed = candidates.length - keep.length;
                      if (!removed) {setKeyReport("Nenhuma duplicata exata selecionada.");return;}
                      if (!window.confirm(`Retirar ${removed} duplicatas selecionadas deste lote?`)) return;
                      setActiveIndex(0);setEditingCandidateId(null);void recheckDuplicates(keep);
                      setKeyReport(`${removed} duplicatas removidas do lote.`);
                    }}>Retirar duplicatas exatas</Button>
                  </div>
                  <p role="status">{keyReport}</p>
                </div>
              </details>
              {/* Navegação por página e questão + toggle mobile */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-y py-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={activeIndex <= 0}
                    onClick={() => {
                      const next = Math.max(0, activeIndex - 1);
                      setActiveIndex(next);
                      setEditingCandidateId(null);
                    }}
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                    Anterior
                  </Button>
                  <span className="px-1 text-xs font-medium">
                    Questão {activeIndex + 1} de {candidates.length}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={activeIndex >= candidates.length - 1}
                    onClick={() => {
                      const next = Math.min(candidates.length - 1, activeIndex + 1);
                      setActiveIndex(next);
                      setEditingCandidateId(null);
                    }}
                  >
                    Próxima
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </Button>
                  {document && document.pages.length > 1 && (
                    <label className="ml-2 inline-flex items-center gap-1 text-xs">
                      <span>Página:</span>
                      <select
                        aria-label="Navegar por página do documento original"
                        className="h-7 rounded border bg-background px-1.5 text-xs"
                        value={activeSourcePage?.page ?? 1}
                        onChange={(e) => setActivePage(Number(e.target.value))}
                      >
                        {document.pages.map((p) => (
                          <option key={p.page} value={p.page}>Pág. {p.page} ({p.method})</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {/* Alternância mobile Original <-> Editor */}
                <div className="flex items-center gap-1 lg:hidden" role="group" aria-label="Alternar painel em tela pequena">
                  <Button
                    type="button"
                    size="xs"
                    variant={mobilePane === "source" ? "default" : "outline"}
                    aria-pressed={mobilePane === "source"}
                    onClick={() => setMobilePane("source")}
                  >
                    Original
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={mobilePane === "editor" ? "default" : "outline"}
                    aria-pressed={mobilePane === "editor"}
                    onClick={() => setMobilePane("editor")}
                  >
                    Editor
                  </Button>
                </div>
              </div>

              {/* Split-pane desktop (Original | Questão/Editor) */}
              <div className="grid gap-4 lg:grid-cols-2">
                {/* Painel Original */}
                <div
                  className={`space-y-2 rounded-lg border bg-card p-3.5 ${
                    mobilePane === "source" ? "block" : "hidden lg:block"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Documento original {activeSourcePage ? `— Página ${activeSourcePage.page} (${activeSourcePage.method})` : ""}
                    </h3>
                    {activeSourcePage?.confidence !== undefined && (
                      <span className="text-xs text-muted-foreground">
                        OCR: {Math.round(activeSourcePage.confidence)}%
                      </span>
                    )}
                  </div>

                  {isSafeLocalPreviewDataUrl(activeSourcePage?.previewDataUrl) && (
                    <Image
                      src={activeSourcePage.previewDataUrl}
                      alt={`Prévia da página ${activeSourcePage.page}`}
                      width={800}
                      height={600}
                      unoptimized
                      className="max-h-56 w-full rounded border object-contain lg:max-h-[28rem]"
                    />
                  )}

                  <div className="max-h-[28rem] overflow-y-auto rounded bg-muted/30 p-2.5 font-mono text-xs leading-relaxed">
                    {(activeCandidate?.sourceExcerpt ?? activeSourcePage?.text ?? "")
                      .split(/\r?\n/)
                      .map((line, i) => {
                        const lineNum = (activeCandidate?.sourceLines?.start ?? 1) + i;
                        const uncertain = activeSourcePage?.uncertainLines.includes(lineNum);
                        return (
                          <div
                            key={`${lineNum}-${i}`}
                            className={`whitespace-pre-wrap break-words px-1 ${
                              uncertain ? "rounded bg-amber-500/20 text-foreground" : ""
                            }`}
                          >
                            <span className="mr-2 select-none text-[10px] text-muted-foreground">{lineNum}</span>
                            <span>{line || " "}</span>
                          </div>
                        );
                      })}
                  </div>
                </div>

                {/* Painel Questão / Editor */}
                <div
                  className={`space-y-3 rounded-lg border bg-card p-3.5 ${
                    mobilePane === "editor" ? "block" : "hidden lg:block"
                  }`}
                >
                  {activeCandidate && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                        <label className="inline-flex items-center gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={activeCandidate.selected}
                            onChange={(e) =>
                              setCandidates((prev) =>
                                prev.map((c) =>
                                  c.tempId === activeCandidate.tempId ? { ...c, selected: e.target.checked } : c,
                                ),
                              )
                            }
                          />
                          <span>Incluir no lote</span>
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-muted px-2 py-0.5 text-xs">
                            {questionKindLabels[activeCandidate.draft.kind]}
                          </span>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              setEditingCandidateId(
                                editingCandidateId === activeCandidate.tempId ? null : activeCandidate.tempId,
                              )
                            }
                          >
                            <Pencil className="mr-1 size-3" aria-hidden="true" />
                            {editingCandidateId === activeCandidate.tempId ? "Fechar editor" : "Editar questão"}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            aria-label="Remover candidata"
                            onClick={() => handleRemoveCandidate(activeCandidate.tempId)}
                          >
                            <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>

                      {/* Avisos da candidata */}
                      {activeCandidate.warnings.length > 0 && (
                        <ul className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                          {activeCandidate.warnings.map((w, idx) => (
                            <li key={`${w.code}-${idx}`} className="flex items-start gap-1.5">
                              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                              <span>{w.message}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {/* Gabarito sugerido (sempre não aprovado) */}
                      {activeCandidate.suggestedAnswerKey && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 p-2.5 text-xs">
                          <div>
                            <strong>Gabarito sugerido (não aprovado):</strong>{" "}
                            <span className="font-mono">{activeCandidate.suggestedAnswerKey.rawValue}</span>
                            {activeCandidate.suggestedAnswerKey.ambiguous && (
                              <span className="ml-1.5 font-semibold text-destructive">Ambíguo</span>
                            )}
                          </div>
                          {!activeCandidate.suggestedAnswerKey.ambiguous && !activeCandidate.suggestedAnswerKey.applied && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => handleApplySuggestion(activeCandidate.tempId)}
                            >
                              <Check className="mr-1 size-3" aria-hidden="true" />
                              Aplicar sugestão ao rascunho
                            </Button>
                          )}
                        </div>
                      )}

                      {editingCandidateId === activeCandidate.tempId ? (
                        <QuestionEditorForm
                          pdfSource={selectedFile?.type === "application/pdf" ? {file:selectedFile,page:activeSourcePage?.page ?? 1} : undefined}
                          key={activeCandidate.tempId}
                          ownerId={ownerId}
                          initialValue={activeCandidate.draft}
                          isEditing
                          onCancel={() => setEditingCandidateId(null)}
                          onSave={(updatedDraft) => handleUpdateCandidateDraft(activeCandidate.tempId, updatedDraft)}
                        />
                      ) : (
                        <div className="space-y-2 text-sm">
                          <p className="font-medium">{activeCandidate.draft.title}</p>
                          <p className="whitespace-pre-wrap text-muted-foreground">{activeCandidate.draft.prompt}</p>
                          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                            <span>Disciplina: {activeCandidate.draft.discipline}</span>
                            <span>•</span>
                            <span>Dificuldade: {difficultyLabels[activeCandidate.draft.difficulty]}</span>
                            <span>•</span>
                            <span>
                              Status: {activeCandidate.incomplete ? "Incompleta (requer edição)" : "Pronta para rascunho"}
                            </span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 max-lg:sticky max-lg:bottom-16 max-lg:z-10 max-lg:bg-card max-lg:pb-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setStep(2)}>
              <ChevronLeft className="mr-1 size-4" aria-hidden="true" />
              Voltar ao material
            </Button>
            <Button type="button" size="sm" disabled={candidates.length === 0} onClick={() => setStep(5)}>
              Avançar para duplicatas
              <ChevronRight className="ml-1 size-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      )}

      {/* ETAPA 5 — Resolver duplicatas */}
      {step === 5 && (
        <section aria-labelledby="ex1c-step5-title" className="space-y-4">
          <div>
            <h2 id="ex1c-step5-title" className="text-base font-semibold">
              5. Resolver duplicatas
            </h2>
            <p className="text-sm text-muted-foreground">
              Duplicatas exatas usam fingerprint canônico (SHA-256). Similaridade textual é apenas informativa e não comprova duplicidade. Nenhuma questão existente é sobrescrita.
            </p>
          </div>

          {exactDuplicateCandidates.length === 0 ? (
            <div className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
              Nenhuma duplicata exata encontrada no lote ou no banco da conta ativa.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {exactDuplicateCandidates.map((cand) => {
                const exact = cand.duplicates.find((d) => d.matchType === "exact_fingerprint")!;
                return (
                  <li key={cand.tempId} className="space-y-2 rounded-lg border bg-card p-3.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">{cand.draft.title}</p>
                        <p className="text-xs text-muted-foreground">
                          Fingerprint idêntico a: <strong>{exact.existingTitle}</strong> (
                          {exact.scope === "account" ? "Banco da conta" : "Mesmo lote"})
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant={exact.resolution === "skip" ? "default" : "outline"}
                          onClick={() => handleDuplicateResolution(cand.tempId, "skip")}
                        >
                          Ignorar
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => handleDuplicateResolution(cand.tempId, "review")}
                        >
                          Revisar
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant={exact.resolution === "keep_separate" ? "default" : "outline"}
                          onClick={() => handleDuplicateResolution(cand.tempId, "keep_separate")}
                        >
                          Importar separadamente
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {similarNoticeCandidates.length > 0 && (
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3.5 text-xs">
              <p className="font-semibold">Avisos informativos de similaridade textual ({similarNoticeCandidates.length})</p>
              <p className="text-muted-foreground">
                Estes itens têm texto parecido com questões existentes, mas não foram marcados como duplicatas exatas e seguem liberados para importação.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 max-lg:sticky max-lg:bottom-16 max-lg:z-10 max-lg:bg-card max-lg:pb-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setStep(4)}>
              <ChevronLeft className="mr-1 size-4" aria-hidden="true" />
              Voltar à revisão
            </Button>
            <Button type="button" size="sm" onClick={() => setStep(6)}>
              Avançar para confirmação
              <ChevronRight className="ml-1 size-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      )}

      {/* ETAPA 6 — Confirmar importação */}
      {step === 6 && (
        <section aria-labelledby="ex1c-step6-title" className="space-y-4 rounded-lg border bg-card p-5">
          <div>
            <h2 id="ex1c-step6-title" className="text-base font-semibold">
              6. Confirmar importação como rascunho
            </h2>
            <p className="text-sm text-muted-foreground">
              As questões selecionadas serão gravadas exclusivamente como <strong>rascunho</strong> na sua conta, preservando proveniência e sem aprovação automática.
            </p>
          </div>

          <dl className="grid gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Prontas para criar</dt>
              <dd className="text-lg font-semibold text-primary">{summaryCounts.readyToCreate}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Ignoradas (duplicatas)</dt>
              <dd className="text-lg font-semibold">{summaryCounts.skipDuplicate}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Incompletas</dt>
              <dd className="text-lg font-semibold">{summaryCounts.skipIncomplete}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Não selecionadas</dt>
              <dd className="text-lg font-semibold">{summaryCounts.skipUnselected}</dd>
            </div>
          </dl>

          {persisting && (
            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
              <p role="status" className="text-xs font-medium">{progress.message}</p>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-[width] motion-reduce:transition-none"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <Button type="button" size="xs" variant="destructive" onClick={handleCancelPersist}>
                Cancelar envio restante
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 max-lg:sticky max-lg:bottom-16 max-lg:z-10 max-lg:bg-card max-lg:pb-2">
            <Button type="button" size="sm" variant="outline" disabled={persisting} onClick={() => setStep(5)}>
              <ChevronLeft className="mr-1 size-4" aria-hidden="true" />
              Voltar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={persisting || summaryCounts.readyToCreate === 0}
              onClick={() => handleConfirmPersist(false)}
            >
              Confirmar e salvar {summaryCounts.readyToCreate} rascunho(s)
            </Button>
          </div>
        </section>
      )}

      {/* ETAPA 7 — Relatório final */}
      {step === 7 && report && (
        <section aria-labelledby="ex1c-step7-title" className="space-y-4 rounded-lg border bg-card p-5">
          <div>
            <h2 id="ex1c-step7-title" className="text-base font-semibold">
              7. Relatório final da importação
            </h2>
            <p className="text-sm text-muted-foreground">
              Operação <code className="text-xs">{report.operationId.slice(0, 8)}</code> — todas as questões criadas iniciam como rascunho.
            </p>
          </div>

          {report.alreadyConfirmedNotice && (
            <div role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <strong>Aviso de persistência parcial:</strong> {report.created} rascunho(s) já foram confirmados pelo servidor e permanecem salvos na sua conta (não há reversão automática do que já foi gravado).
            </div>
          )}

          <dl className="grid gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Criadas (rascunho)</dt>
              <dd className="text-lg font-semibold text-primary">{report.created}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Ignoradas</dt>
              <dd className="text-lg font-semibold">{report.skipped}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Falhas</dt>
              <dd className="text-lg font-semibold text-destructive">{report.failed}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">Canceladas</dt>
              <dd className="text-lg font-semibold">{report.cancelled}</dd>
            </div>
          </dl>

          <ul className="divide-y rounded-md border text-xs">
            {report.items.map((item) => (
              <li key={item.tempId} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{item.title}</p>
                  {item.errorMessage && <p className="text-destructive">{item.errorMessage}</p>}
                </div>
                <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px]">{item.status}</span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 max-lg:sticky max-lg:bottom-16 max-lg:z-10 max-lg:bg-card max-lg:pb-2">
            <div className="flex flex-wrap gap-2">
              {(report.failed > 0 || report.cancelled > 0) && (
                <Button type="button" size="sm" variant="outline" disabled={persisting} onClick={() => handleConfirmPersist(true)}>
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                  Reenviar pendentes (idempotente)
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={handleResetAll}>
                Nova importação
              </Button>
            </div>
            <Button asChild size="sm">
              <Link href="/provas/studio/questoes">Abrir Banco de Questões</Link>
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
