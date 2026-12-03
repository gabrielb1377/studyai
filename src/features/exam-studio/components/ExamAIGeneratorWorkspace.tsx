"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SessionChangedError, SessionOperationManager } from "@/features/account/SessionOperationManager";
import { difficulties, examStyles, questionKinds, type Difficulty, type ExamStyle, type QuestionKind } from "../contracts";
import type { QuestionInput } from "../authoring";
import { ExamStudioClient } from "../ExamStudioClient";
import { createDefaultQuestion, difficultyLabels, examStyleLabels, questionKindLabels } from "../labels";
import { QuestionEditorForm } from "./QuestionEditorForm";
import {
  EX1D_LIMITS,
  academicLevelLabels,
  academicLevels,
  estimateExamGenerationConsumption,
  type AcademicLevel,
  type AuthorizedReferenceSource,
  type GeneratedQuestionCandidate,
  type GenerationScope,
  type GradeAssistMode,
  type GradeAssistResult,
  type SyntheticAnswerPayload,
  type TopicAllocation,
} from "../ai/contracts";
import { buildManualGradeResult, evaluateDeterministically, suggestDeterministicRubric } from "../ai/deterministicGrader";
import { ExamAIApiError, ExamAIClient } from "../ai/ExamAIClient";

const selectCls =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ExamAIGeneratorWorkspace({ ownerId }: { ownerId: string }) {
  // 1. Configuração de geração
  const [scope, setScope] = useState<GenerationScope>("question_set");
  const [discipline, setDiscipline] = useState("Matemática");
  const [topics, setTopics] = useState<TopicAllocation[]>([{ topic: "Funções", count: 2 }]);
  const [formats, setFormats] = useState<QuestionKind[]>(["single_choice", "essay"]);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [academicLevel, setAcademicLevel] = useState<AcademicLevel>("enem");
  const [style, setStyle] = useState<ExamStyle>("enem");
  const [learningObjectives, setLearningObjectives] = useState("");
  const [totalUnits, setTotalUnits] = useState(200);
  const [includeJustifications, setIncludeJustifications] = useState(false);
  const [includeRubrics, setIncludeRubrics] = useState(true);
  const [referenceUseConfirmed, setReferenceUseConfirmed] = useState(false);
  const [referenceSources, setReferenceSources] = useState<AuthorizedReferenceSource[]>([]);
  const [examTitle, setExamTitle] = useState("");

  // 2. Estado de geração, revisão e persistência
  const [generating, setGenerating] = useState(false);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<GeneratedQuestionCandidate[]>([]);
  const [editingTempId, setEditingTempId] = useState<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [operationId, setOperationId] = useState<string>(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [savedIds, setSavedIds] = useState<Record<string, string>>({});

  // 3. Testador de correção com resposta sintética + comparação manual
  const [gradingTempId, setGradingTempId] = useState<string | null>(null);
  const [gradeMode, setGradeMode] = useState<GradeAssistMode>("auto");
  const [syntheticText, setSyntheticText] = useState("");
  const [syntheticOption, setSyntheticOption] = useState("a");
  const [syntheticBool, setSyntheticBool] = useState(true);
  const [syntheticNumeric, setSyntheticNumeric] = useState("");
  const [syntheticUnit, setSyntheticUnit] = useState("");
  const [manualScoreInput, setManualScoreInput] = useState("");
  const [manualNoteInput, setManualNoteInput] = useState("");
  const [gradingBusy, setGradingBusy] = useState(false);
  const [gradeResult, setGradeResult] = useState<GradeAssistResult | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const mountedSessionRef = useRef(SessionOperationManager.current());

  useEffect(() => {
    mountedSessionRef.current = SessionOperationManager.current();
    return () => {
      abortRef.current?.abort();
    };
  }, [ownerId]);

  const isCurrentSession = () => {
    const cur = SessionOperationManager.current();
    return !cur.suspended && cur.userId === ownerId && cur.generation === mountedSessionRef.current.generation;
  };

  const totalCount = useMemo(
    () => (scope === "single_question" ? 1 : topics.reduce((acc, t) => acc + Math.max(1, t.count), 0)),
    [scope, topics],
  );

  const estimate = useMemo(
    () =>
      estimateExamGenerationConsumption({
        totalCount,
        referenceSources,
        includeJustifications,
        includeRubrics,
        batchSize: EX1D_LIMITS.maxBatchSize,
      }),
    [totalCount, referenceSources, includeJustifications, includeRubrics],
  );

  const acceptedCandidates = useMemo(() => candidates.filter((c) => c.status === "accepted"), [candidates]);

  const activeGradingCandidate = useMemo(
    () => candidates.find((c) => c.tempId === gradingTempId) ?? null,
    [candidates, gradingTempId],
  );

  const toggleFormat = (kind: QuestionKind) => {
    setFormats((prev) => {
      if (prev.includes(kind)) {
        return prev.length > 1 ? prev.filter((k) => k !== kind) : prev;
      }
      return [...prev, kind];
    });
  };

  const handleAddManualCandidate = () => {
    const fresh = createDefaultQuestion(formats[0] ?? "essay");
    const manual: GeneratedQuestionCandidate = {
      tempId: `manual-${crypto.randomUUID().slice(0, 8)}`,
      topic: topics[0]?.topic || "Geral",
      draft: {
        ...fresh,
        discipline: discipline.trim() || "Geral",
        topics: [topics[0]?.topic || "Geral"],
        difficulty,
        style,
        maxUnits: Math.max(1, Math.round(totalUnits / Math.max(1, totalCount))),
        provenance: { kind: "manual", reference: "Autoria manual no Exam Studio" },
      },
      maxUnits: Math.max(1, Math.round(totalUnits / Math.max(1, totalCount))),
      citedSourceIds: [],
      status: "pending_review",
      reviewWarnings: ["Criada manualmente (sem provedor de IA)."],
      repaired: false,
      cached: false,
    };
    setCandidates((prev) => [...prev, manual]);
    setEditingTempId(manual.tempId);
    setStatusNotice("Questão adicionada para edição manual sem depender de provedor de IA.");
  };

  const handleGenerate = async () => {
    setErrorMessage(null);
    setStatusNotice(null);
    if (!discipline.trim()) {
      setErrorMessage("Informe a disciplina antes de gerar.");
      return;
    }
    const cleanTopics =
      scope === "single_question"
        ? [{ topic: topics[0]?.topic.trim() || "Geral", count: 1 }]
        : topics.map((t) => ({ topic: t.topic.trim(), count: Math.max(1, Math.round(t.count)) })).filter((t) => t.topic);
    if (cleanTopics.length === 0) {
      setErrorMessage("Informe ao menos um tema válido.");
      return;
    }

    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setErrorMessage("Sessão alterada. Entre novamente na sua conta.");
      return;
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const newOpId = crypto.randomUUID();
    setOperationId(newOpId);
    setGenerating(true);
    setCandidates([]);
    setSavedIds({});
    setGradeResult(null);

    const batchSize = EX1D_LIMITS.maxBatchSize;
    const totalBatches = Math.ceil(totalCount / batchSize);
    const collected: GeneratedQuestionCandidate[] = [];

    try {
      for (let b = 0; b < totalBatches; b += 1) {
        if (ctrl.signal.aborted || !isCurrentSession()) break;
        setBatchStatus(`Gerando lote ${b + 1} de ${totalBatches}…`);
        const res = await ExamAIClient.generate(
          {
            requestId: `${newOpId}_b${b}`,
            scope,
            discipline: discipline.trim(),
            topics: cleanTopics,
            totalCount,
            formats,
            difficulty,
            academicLevel,
            learningObjectives: learningObjectives.trim() || undefined,
            style,
            totalUnits: Math.max(totalCount, Math.round(totalUnits)),
            includeJustifications,
            includeRubrics,
            referenceUseConfirmed,
            referenceSources: referenceSources.filter((s) => s.excerpt.trim()),
            examTitle: examTitle.trim() || undefined,
            batchIndex: b,
            batchSize,
          },
          op,
          ctrl.signal,
        );
        if (!isCurrentSession()) return;
        collected.push(...res.candidates);
        setCandidates([...collected]);
        if (res.suggestedExamTitle && !examTitle.trim()) setExamTitle(res.suggestedExamTitle);
      }

      if (isCurrentSession()) {
        setStatusNotice(
          `${collected.length} questão(ões) gerada(s) para revisão humana. Nenhuma foi gravada ou aprovada automaticamente.`,
        );
      }
    } catch (err) {
      if (!isCurrentSession()) return;
      if (err instanceof SessionChangedError) {
        setErrorMessage("A sessão foi alterada; a geração foi descartada com segurança.");
      } else if (err instanceof DOMException && err.name === "AbortError") {
        setStatusNotice(
          collected.length > 0
            ? `Geração cancelada. ${collected.length} questão(ões) já recebida(s) permanecem editáveis abaixo.`
            : "Geração cancelada com segurança.",
        );
      } else if (err instanceof ExamAIApiError) {
        setErrorMessage(
          `${err.message}${err.suggestion ? ` ${err.suggestion}` : ""} Você ainda pode criar ou corrigir questões manualmente abaixo.`,
        );
      } else {
        setErrorMessage("Provedor de IA indisponível no momento. A autoria e correção manual continuam disponíveis.");
      }
    } finally {
      op.release();
      abortRef.current = null;
      if (isCurrentSession()) {
        setGenerating(false);
        setBatchStatus(null);
      }
    }
  };

  const handleRegenerateSingle = async (cand: GeneratedQuestionCandidate) => {
    setErrorMessage(null);
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setErrorMessage("Sessão alterada.");
      return;
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRegeneratingId(cand.tempId);
    try {
      const res = await ExamAIClient.generate(
        {
          requestId: crypto.randomUUID(),
          scope: "single_question",
          discipline: discipline.trim() || cand.draft.discipline,
          topics: [{ topic: cand.topic, count: 1 }],
          totalCount: 1,
          formats: [cand.draft.kind],
          difficulty: cand.draft.difficulty,
          academicLevel,
          learningObjectives: learningObjectives.trim() || undefined,
          style: cand.draft.style,
          totalUnits: cand.maxUnits,
          includeJustifications,
          includeRubrics,
          referenceUseConfirmed,
          referenceSources: referenceSources.filter((s) => s.excerpt.trim()),
          regenerateTopic: cand.topic,
          regenerateKind: cand.draft.kind,
          regenerateMaxUnits: cand.maxUnits,
          skipCache: true,
        },
        op,
        ctrl.signal,
      );
      if (!isCurrentSession()) return;
      const replacement = res.candidates[0];
      if (replacement) {
        setCandidates((prev) =>
          prev.map((c) => (c.tempId === cand.tempId ? { ...replacement, tempId: cand.tempId } : c)),
        );
        setStatusNotice(`Questão "${cand.topic}" regenerada individualmente sem refazer itens já aceitos.`);
      }
    } catch (err) {
      if (!isCurrentSession()) return;
      setErrorMessage(err instanceof Error ? err.message : "Falha ao regenerar questão.");
    } finally {
      op.release();
      abortRef.current = null;
      if (isCurrentSession()) setRegeneratingId(null);
    }
  };

  const handleSuggestRubric = (cand: GeneratedQuestionCandidate) => {
    const suggestion = suggestDeterministicRubric(cand.draft.kind, cand.draft.maxUnits);
    if (cand.draft.kind === "essay" || cand.draft.kind === "programming") {
      setCandidates((prev) =>
        prev.map((c) =>
          c.tempId === cand.tempId
            ? {
                ...c,
                draft: {
                  ...c.draft,
                  correction: { ...c.draft.correction, rubric: suggestion.criteria },
                } as QuestionInput,
              }
            : c,
        ),
      );
      setStatusNotice(`Rubrica sugerida aplicada à questão (${suggestion.criteria.length} critérios, soma ${suggestion.totalUnits} unid.).`);
    }
  };

  const handleRunGradeTest = async (cand: GeneratedQuestionCandidate) => {
    setErrorMessage(null);
    setGradeResult(null);

    const payloadAnswer: SyntheticAnswerPayload = {
      selectedOptionId: syntheticOption,
      selectedOptionIds: [syntheticOption],
      booleanValue: syntheticBool,
      textAnswer: syntheticText,
      codeText: cand.draft.kind === "programming" ? syntheticText : undefined,
      numericValue: syntheticNumeric.trim() ? Number(syntheticNumeric.replace(",", ".")) : undefined,
      unit: syntheticUnit.trim() || undefined,
      justificationText: cand.draft.correction.justification ? syntheticText : undefined,
    };
    const parsedManual = manualScoreInput.trim() ? Number(manualScoreInput) : undefined;

    // Pure manual or purely deterministic fallback works locally with zero network/provider
    if (gradeMode === "manual_only") {
      setGradeResult(buildManualGradeResult(cand.draft, parsedManual ?? 0, manualNoteInput));
      return;
    }

    const det = evaluateDeterministically(cand.draft, payloadAnswer);
    if (gradeMode === "deterministic_only" || det.canFinalizeDeterministically) {
      setGradeResult(
        parsedManual !== undefined
          ? {
              ...det.result,
              manualComparison: {
                manualUnits: Math.max(0, Math.min(cand.draft.maxUnits, Math.round(parsedManual))),
                deltaUnits: Math.max(0, Math.min(cand.draft.maxUnits, Math.round(parsedManual))) - det.result.suggestedUnits,
                note: manualNoteInput.trim() || undefined,
              },
            }
          : det.result,
      );
      return;
    }

    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setErrorMessage("Sessão alterada.");
      return;
    }

    setGradingBusy(true);
    try {
      const res = await ExamAIClient.gradeAssist(
        {
          requestId: `grade_${cand.tempId}_${Date.now()}`,
          question: cand.draft,
          answer: payloadAnswer,
          mode: gradeMode,
          manualScoreUnits: parsedManual,
          manualNote: manualNoteInput.trim() || undefined,
        },
        op,
      );
      if (isCurrentSession()) setGradeResult(res);
    } catch (err) {
      if (!isCurrentSession()) return;
      setErrorMessage(
        `${err instanceof Error ? err.message : "Falha na correção assistida."} Use o modo "Somente manual" para pontuar sem IA.`,
      );
    } finally {
      op.release();
      if (isCurrentSession()) setGradingBusy(false);
    }
  };

  const handlePersistAccepted = async () => {
    setErrorMessage(null);
    if (acceptedCandidates.length === 0) {
      setErrorMessage("Aceite ao menos uma questão revisada antes de salvar rascunhos.");
      return;
    }
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setErrorMessage("Sessão alterada.");
      return;
    }

    setSaving(true);
    let createdCount = 0;
    const nextSaved = { ...savedIds };
    try {
      for (const cand of acceptedCandidates) {
        if (nextSaved[cand.tempId]) continue;
        op.assertCurrent();
        const key = `ex1d_${operationId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 32)}_${cand.tempId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32)}`;
        const created = await ExamStudioClient.createQuestion(
          { idempotencyKey: key, draft: cand.draft },
          op,
        );
        op.assertCurrent();
        nextSaved[cand.tempId] = created.id;
        createdCount += 1;
      }
      if (isCurrentSession()) {
        setSavedIds(nextSaved);
        setStatusNotice(
          `${createdCount} questão(ões) salva(s) como RASCUNHO no Banco de Questões (nenhuma aprovada automaticamente).`,
        );
      }
    } catch (err) {
      if (!isCurrentSession()) return;
      setSavedIds(nextSaved);
      setErrorMessage(
        err instanceof Error
          ? `${err.message} (${createdCount} rascunho(s) já confirmado(s) permanecem salvos).`
          : "Falha ao salvar rascunhos.",
      );
    } finally {
      op.release();
      if (isCurrentSession()) setSaving(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {errorMessage && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {statusNotice && (
        <div role="status" className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* 1. Configuração de Geração */}
      <section aria-labelledby="ex1d-config-title" className="space-y-4 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="ex1d-config-title" className="flex items-center gap-2 text-base font-semibold">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              Gerar com IA — Configuração da Prova
            </h2>
            <p className="text-xs text-muted-foreground">
              Geração estruturada nos 10 formatos canônicos. Toda questão passa por revisão humana e entra somente como rascunho.
            </p>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={handleAddManualCandidate}>
            <Plus className="mr-1 size-3.5" aria-hidden="true" />
            Criar questão manual (sem IA)
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="ex1d-scope" className="text-xs font-medium">Escopo</label>
            <select
              id="ex1d-scope"
              className={selectCls}
              value={scope}
              onChange={(e) => setScope(e.target.value as GenerationScope)}
            >
              <option value="single_question">Uma questão</option>
              <option value="question_set">Conjunto de questões</option>
              <option value="full_exam">Estrutura completa de prova</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="ex1d-disc" className="text-xs font-medium">Disciplina</label>
            <Input id="ex1d-disc" value={discipline} onChange={(e) => setDiscipline(e.target.value)} />
          </div>

          <div className="space-y-1">
            <label htmlFor="ex1d-level" className="text-xs font-medium">Nível acadêmico</label>
            <select
              id="ex1d-level"
              className={selectCls}
              value={academicLevel}
              onChange={(e) => setAcademicLevel(e.target.value as AcademicLevel)}
            >
              {academicLevels.map((lv) => (
                <option key={lv} value={lv}>{academicLevelLabels[lv]}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="ex1d-style" className="text-xs font-medium">Estilo</label>
            <select id="ex1d-style" className={selectCls} value={style} onChange={(e) => setStyle(e.target.value as ExamStyle)}>
              {examStyles.map((s) => (
                <option key={s} value={s}>{examStyleLabels[s]}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="ex1d-diff" className="text-xs font-medium">Dificuldade</label>
            <select id="ex1d-diff" className={selectCls} value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)}>
              {difficulties.map((d) => (
                <option key={d} value={d}>{difficultyLabels[d]}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="ex1d-units" className="text-xs font-medium">Pontuação total (unidades inteiras)</label>
            <Input
              id="ex1d-units"
              type="number"
              min={1}
              max={100000}
              value={totalUnits}
              onChange={(e) => setTotalUnits(Math.max(1, Number(e.target.value) || 100))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-5 sm:col-span-2">
            <label className="inline-flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={includeJustifications}
                onChange={(e) => setIncludeJustifications(e.target.checked)}
              />
              Incluir justificativas
            </label>
            <label className="inline-flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={includeRubrics}
                onChange={(e) => setIncludeRubrics(e.target.checked)}
              />
              Incluir rubricas
            </label>
          </div>
        </div>

        {/* Temas e distribuição */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Temas e quantidade (total: {totalCount})</span>
            {scope !== "single_question" && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={topics.length >= EX1D_LIMITS.maxTopics}
                onClick={() => setTopics((prev) => [...prev, { topic: "", count: 1 }])}
              >
                <Plus className="mr-1 size-3" aria-hidden="true" />
                Tema
              </Button>
            )}
          </div>
          {topics.map((t, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_auto]">
              <Input
                aria-label={`Tema ${idx + 1}`}
                placeholder="Ex.: Funções quadráticas"
                value={t.topic}
                onChange={(e) =>
                  setTopics((prev) => prev.map((row, i) => (i === idx ? { ...row, topic: e.target.value } : row)))
                }
              />
              {scope !== "single_question" && (
                <Input
                  type="number"
                  min={1}
                  max={EX1D_LIMITS.maxTotalQuestions}
                  aria-label={`Quantidade do tema ${idx + 1}`}
                  value={t.count}
                  onChange={(e) =>
                    setTopics((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, count: Math.max(1, Number(e.target.value) || 1) } : row)),
                    )
                  }
                />
              )}
              {topics.length > 1 && (
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remover tema ${idx + 1}`}
                  onClick={() => setTopics((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          ))}
        </div>

        {/* Formatos canônicos (10) */}
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium">Formatos de questão (10 formatos EX-1A)</legend>
          <div className="flex flex-wrap gap-1.5">
            {questionKinds.map((kind) => {
              const active = formats.includes(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleFormat(kind)}
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted"
                  }`}
                >
                  {questionKindLabels[kind]}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Objetivos + Materiais de referência */}
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="ex1d-obj" className="text-xs font-medium">Objetivos de aprendizagem (opcional)</label>
            <Textarea
              id="ex1d-obj"
              rows={3}
              placeholder="Ex.: Avaliar interpretação gráfica e resolução de problemas contextualizados."
              value={learningObjectives}
              onChange={(e) => setLearningObjectives(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">Trechos colados ({referenceSources.length})</span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={referenceSources.length >= EX1D_LIMITS.maxReferenceSources}
                onClick={() =>
                  setReferenceSources((prev) => [
                    ...prev,
                    { id: crypto.randomUUID(), title: `Fonte ${prev.length + 1}`, excerpt: "" },
                  ])
                }
              >
                <Plus className="mr-1 size-3" aria-hidden="true" />
                Fonte
              </Button>
            </div>
            {referenceSources.length > 0 && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={referenceUseConfirmed} onChange={(event) => setReferenceUseConfirmed(event.target.checked)} />
                Tenho autorização para enviar estes trechos ao provedor de IA selecionado.
              </label>
            )}
            {referenceSources.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhuma fonte anexada. A IA será instruída a não inventar citações nem alegar fidelidade a materiais ausentes.
              </p>
            ) : (
              referenceSources.map((src, idx) => (
                <div key={src.id} className="space-y-1 rounded-md border p-2">
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={`Título da fonte ${idx + 1}`}
                      className="h-7 text-xs"
                      value={src.title}
                      onChange={(e) =>
                        setReferenceSources((prev) => prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)))
                      }
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remover fonte ${idx + 1}`}
                      onClick={() => setReferenceSources((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                  <Textarea
                    rows={2}
                    aria-label={`Trecho da fonte ${idx + 1}`}
                    placeholder="Cole o trecho autorizado (tratado como dado não confiável)…"
                    value={src.excerpt}
                    onChange={(e) =>
                      setReferenceSources((prev) => prev.map((s, i) => (i === idx ? { ...s, excerpt: e.target.value } : s)))
                    }
                  />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Estimativa de consumo antes de executar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3 text-xs">
          <div>
            <p className="font-medium">
              Estimativa de consumo: ~{estimate.estimatedTotalTokens} tokens ({estimate.batchCount} lote(s), {estimate.questionCount} questão(ões))
            </p>
            <p className="text-muted-foreground">{estimate.disclaimer}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {generating ? (
              <Button type="button" size="sm" variant="destructive" onClick={() => abortRef.current?.abort()}>
                Cancelar geração
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={handleGenerate}>
                <Sparkles className="mr-1.5 size-4" aria-hidden="true" />
                Gerar com IA
              </Button>
            )}
          </div>
        </div>

        {batchStatus && (
          <p role="status" className="text-xs font-medium text-primary">{batchStatus}</p>
        )}
      </section>

      {/* 2. Revisão humana das questões geradas */}
      {candidates.length > 0 && (
        <section aria-labelledby="ex1d-review-title" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="ex1d-review-title" className="text-base font-semibold">
                Revisão humana ({acceptedCandidates.length} aceita(s) de {candidates.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Revise, edite, teste correções e aceite explicitamente antes de salvar como rascunho.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={saving || acceptedCandidates.length === 0}
                onClick={handlePersistAccepted}
              >
                Confirmar e salvar {acceptedCandidates.length} rascunho(s)
              </Button>
              {Object.keys(savedIds).length > 0 && (
                <Button asChild size="sm" variant="outline">
                  <Link href="/provas/studio/questoes">Abrir Banco de Questões</Link>
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {candidates.map((cand) => {
              const isSaved = Boolean(savedIds[cand.tempId]);
              return (
                <article key={cand.tempId} className="space-y-3 rounded-xl border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                    <div className="min-w-0">
                      <p className="font-medium text-sm">{cand.draft.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {questionKindLabels[cand.draft.kind]} • Tema: {cand.topic} • {cand.draft.maxUnits} unid. •{" "}
                        {isSaved
                          ? "Salva como rascunho"
                          : cand.status === "accepted"
                            ? "Aceita para salvar"
                            : cand.status === "rejected"
                              ? "Rejeitada"
                              : "Pendente de revisão"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant={cand.status === "accepted" ? "default" : "outline"}
                        disabled={isSaved}
                        onClick={() =>
                          setCandidates((prev) =>
                            prev.map((c) => (c.tempId === cand.tempId ? { ...c, status: "accepted" } : c)),
                          )
                        }
                      >
                        <Check className="mr-1 size-3" aria-hidden="true" />
                        Aceitar
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant={cand.status === "rejected" ? "destructive" : "outline"}
                        disabled={isSaved}
                        onClick={() =>
                          setCandidates((prev) =>
                            prev.map((c) => (c.tempId === cand.tempId ? { ...c, status: "rejected" } : c)),
                          )
                        }
                      >
                        <X className="mr-1 size-3" aria-hidden="true" />
                        Rejeitar
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setEditingTempId(editingTempId === cand.tempId ? null : cand.tempId)}
                      >
                        <Pencil className="mr-1 size-3" aria-hidden="true" />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          const nextOpen = gradingTempId === cand.tempId ? null : cand.tempId;
                          setGradingTempId(nextOpen);
                          if (nextOpen && (cand.draft.kind === "single_choice" || cand.draft.kind === "multiple_choice")) {
                            setSyntheticOption(cand.draft.fields.options[0]?.id ?? "a");
                          }
                          setGradeResult(null);
                        }}
                      >
                        <ClipboardCheck className="mr-1 size-3" aria-hidden="true" />
                        Testar correção
                      </Button>
                      {(cand.draft.kind === "essay" || cand.draft.kind === "programming") && (
                        <Button type="button" size="xs" variant="outline" onClick={() => handleSuggestRubric(cand)}>
                          Sugerir rubrica
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={isSaved || regeneratingId === cand.tempId}
                        onClick={() => handleRegenerateSingle(cand)}
                      >
                        <RefreshCw className="mr-1 size-3" aria-hidden="true" />
                        Regenerar
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label="Excluir candidata"
                        disabled={isSaved}
                        onClick={() => setCandidates((prev) => prev.filter((c) => c.tempId !== cand.tempId))}
                      >
                        <Trash2 className="size-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  {cand.reviewWarnings.length > 0 && (
                    <ul className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
                      {cand.reviewWarnings.map((w, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Comparação com fontes autorizadas */}
                  {cand.citedSourceIds.length > 0 && (
                    <div className="rounded-md border bg-muted/20 p-2.5 text-xs">
                      <p className="font-semibold">Fontes autorizadas citadas:</p>
                      {cand.citedSourceIds.map((sid) => {
                        const found = referenceSources.find((s) => s.id === sid);
                        return (
                          <p key={sid} className="mt-1 text-muted-foreground">
                            <strong>{found?.title ?? sid}:</strong> {found?.excerpt.slice(0, 220) ?? ""}
                          </p>
                        );
                      })}
                    </div>
                  )}

                  {editingTempId === cand.tempId ? (
                    <QuestionEditorForm
                      key={cand.tempId}
                      ownerId={ownerId}
                      initialValue={cand.draft}
                      isEditing
                      onCancel={() => setEditingTempId(null)}
                      onSave={(updated) => {
                        setCandidates((prev) =>
                          prev.map((c) => (c.tempId === cand.tempId ? { ...c, draft: updated, maxUnits: updated.maxUnits } : c)),
                        );
                        setEditingTempId(null);
                      }}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap text-sm">{cand.draft.prompt}</p>
                  )}

                  {/* Painel de Teste de Correção com Resposta Sintética + Comparação Manual */}
                  {gradingTempId === cand.tempId && activeGradingCandidate && (
                    <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">Teste de correção com resposta sintética</p>
                        <select
                          aria-label="Modo de correção"
                          className="h-8 rounded border bg-background px-2 text-xs"
                          value={gradeMode}
                          onChange={(e) => setGradeMode(e.target.value as GradeAssistMode)}
                        >
                          <option value="auto">Automático (Determinístico / IA)</option>
                          <option value="deterministic_only">Somente determinístico (sem IA)</option>
                          <option value="manual_only">Somente manual (sem IA)</option>
                        </select>
                      </div>

                      {cand.draft.kind === "single_choice" || cand.draft.kind === "multiple_choice" ? (
                        <div className="space-y-1">
                          <label htmlFor={`opt-${cand.tempId}`} className="font-medium">Alternativa sintética</label>
                          <select
                            id={`opt-${cand.tempId}`}
                            className={selectCls}
                            value={syntheticOption}
                            onChange={(e) => setSyntheticOption(e.target.value)}
                          >
                            {cand.draft.fields.options.map((o) => (
                              <option key={o.id} value={o.id}>{o.id.toUpperCase()}) {o.text}</option>
                            ))}
                          </select>
                        </div>
                      ) : cand.draft.kind === "true_false" ? (
                        <div className="flex gap-3">
                          <label className="inline-flex items-center gap-1.5">
                            <input type="radio" checked={syntheticBool} onChange={() => setSyntheticBool(true)} /> Verdadeiro
                          </label>
                          <label className="inline-flex items-center gap-1.5">
                            <input type="radio" checked={!syntheticBool} onChange={() => setSyntheticBool(false)} /> Falso
                          </label>
                        </div>
                      ) : cand.draft.kind === "calculation" ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Input
                            aria-label="Valor numérico sintético"
                            placeholder="Valor numérico (ex.: 20)"
                            value={syntheticNumeric}
                            onChange={(e) => setSyntheticNumeric(e.target.value)}
                          />
                          <Input
                            aria-label="Unidade sintética"
                            placeholder="Unidade (ex.: m/s)"
                            value={syntheticUnit}
                            onChange={(e) => setSyntheticUnit(e.target.value)}
                          />
                        </div>
                      ) : (
                        <Textarea
                          aria-label="Resposta sintética"
                          rows={3}
                          placeholder="Digite uma resposta sintética para testar a rubrica (código nunca é executado)…"
                          value={syntheticText}
                          onChange={(e) => setSyntheticText(e.target.value)}
                        />
                      )}

                      <div className="grid gap-2 sm:grid-cols-2">
                        <Input
                          type="number"
                          min={0}
                          max={cand.draft.maxUnits}
                          aria-label="Pontuação manual para comparação"
                          placeholder={`Pontuação manual (0..${cand.draft.maxUnits})`}
                          value={manualScoreInput}
                          onChange={(e) => setManualScoreInput(e.target.value)}
                        />
                        <Input
                          aria-label="Observação da correção manual"
                          placeholder="Nota manual (opcional)"
                          value={manualNoteInput}
                          onChange={(e) => setManualNoteInput(e.target.value)}
                        />
                      </div>

                      <Button
                        type="button"
                        size="xs"
                        disabled={gradingBusy}
                        onClick={() => handleRunGradeTest(cand)}
                      >
                        {gradingBusy ? "Avaliando…" : "Executar teste de correção"}
                      </Button>

                      {gradeResult && (
                        <div className="space-y-2 rounded-md border bg-background p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              Sugerida: {gradeResult.suggestedUnits}/{gradeResult.maxUnits} unid. ({gradeResult.rubricFitPercent}% de adequação)
                            </span>
                            <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px]">{gradeResult.method}</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">{gradeResult.rubricFitDisclaimer}</p>
                          {gradeResult.manualComparison && (
                            <p className="font-medium">
                              Comparação manual: {gradeResult.manualComparison.manualUnits}/{gradeResult.maxUnits} unid. (diferença:{" "}
                              {gradeResult.manualComparison.deltaUnits >= 0 ? "+" : ""}
                              {gradeResult.manualComparison.deltaUnits})
                            </p>
                          )}
                          <p><strong>Justificativa:</strong> {gradeResult.justification}</p>
                          <p><strong>Feedback pedagógico:</strong> {gradeResult.pedagogicalFeedback}</p>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
