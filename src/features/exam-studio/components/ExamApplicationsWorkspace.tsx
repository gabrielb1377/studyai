"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { ExamSummary } from "../contracts";
import type { PublishedExamVersionSummary } from "../publish/contracts";
import { ExamStudioClient, runIdempotentIntent } from "../ExamStudioClient";
import { formatUnits } from "../labels";
import {
  answerKeyVisibilities,
  applicationStatuses,
  lateEntryPolicies,
  reconnectPolicies,
  scoreVisibilities,
  type AnswerKeyVisibility,
  type ExamApplicationStatus,
  type ExamApplicationSummary,
  type LateEntryPolicy,
  type ParticipantApplicationView,
  type ReconnectPolicy,
  type ScoreVisibility,
} from "../applications/contracts";
import { describeApplicationError, ExamApplicationClient } from "../applications/ExamApplicationClient";
import {
  answerKeyVisibilityLabels,
  applicationStatusLabels,
  formatDateTimeBr,
  formatScheduleWindow,
  fromLocalDateTimeInput,
  lateEntryPolicyLabels,
  reconnectPolicyLabels,
  scoreVisibilityLabels,
} from "../applications/labels";

type PublishedExamOption = {
  exam: ExamSummary;
  versions: PublishedExamVersionSummary[];
};

function statusBadgeVariant(status: ExamApplicationStatus): "default" | "secondary" | "outline" | "destructive" {
  switch (status) {
    case "open":
      return "default";
    case "scheduled":
    case "paused":
      return "secondary";
    case "archived":
    case "closed":
      return "outline";
    default:
      return "outline";
  }
}

export function ExamApplicationsWorkspace({ ownerId }: { ownerId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedExamId = searchParams.get("examId") ?? "";
  const preselectedVersionId = searchParams.get("versionId") ?? "";
  const initialTab = searchParams.get("tab") === "participant" ? "participant" : "organizer";

  const [tab, setTab] = useState<"organizer" | "participant">(initialTab);
  const [statusFilter, setStatusFilter] = useState<ExamApplicationStatus | "all">("all");
  const [applications, setApplications] = useState<ExamApplicationSummary[]>([]);
  const [participantApps, setParticipantApps] = useState<ParticipantApplicationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Guided creation flow
  const [creatingOpen, setCreatingOpen] = useState(Boolean(preselectedExamId));
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [publishedCatalog, setPublishedCatalog] = useState<PublishedExamOption[]>([]);
  const [selectedExamId, setSelectedExamId] = useState(preselectedExamId);
  const [selectedVersionId, setSelectedVersionId] = useState(preselectedVersionId);
  const [appName, setAppName] = useState("");
  const [appInstructions, setAppInstructions] = useState("");
  const [appInitialStatus, setAppInitialStatus] = useState<"draft" | "scheduled" | "open">("draft");
  const [opensAtLocal, setOpensAtLocal] = useState("");
  const [closesAtLocal, setClosesAtLocal] = useState("");
  const [durationMinutes, setDurationMinutes] = useState<string>("60");
  const [maxAttempts, setMaxAttempts] = useState<string>("1");
  const [lateEntryPolicy, setLateEntryPolicy] = useState<LateEntryPolicy>("block");
  const [reconnectPolicy, setReconnectPolicy] = useState<ReconnectPolicy>("allow_resume");
  const [reconnectGraceSeconds, setReconnectGraceSeconds] = useState<string>("300");
  const [scoreVisibility, setScoreVisibility] = useState<ScoreVisibility>("after_close");
  const [answerKeyVisibility, setAnswerKeyVisibility] = useState<AnswerKeyVisibility>("never");
  const [submitting, setSubmitting] = useState(false);

  // Participant join/decline flow
  const [inviteCode, setInviteCode] = useState("");
  const [responding, setResponding] = useState(false);

  const pendingIntents = useRef(new Map<string, string>());
  // Seleção corrente lida pelo carregamento do catálogo sem torná-la dependência do efeito.
  const selectionRef = useRef({ examId: selectedExamId, versionId: selectedVersionId, name: appName });
  selectionRef.current = { examId: selectedExamId, versionId: selectedVersionId, name: appName };

  const loadData = useCallback(async () => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [orgPage, partPage] = await Promise.all([
        ExamApplicationClient.listOrganizerApplications(
          { status: statusFilter === "all" ? undefined : statusFilter, limit: 50 },
          op,
        ),
        ExamApplicationClient.listParticipantApplications({ limit: 50 }, op),
      ]);
      op.assertCurrent();
      setApplications(orgPage.items);
      setParticipantApps(partPage.items);
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setLoading(false);
    }
  }, [ownerId, statusFilter]);

  const loadPublishedCatalog = useCallback(async () => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setCatalogLoading(true);
    try {
      const examsPage = await ExamStudioClient.listExams({ archived: false, limit: 50 }, op);
      op.assertCurrent();
      const versionLists = await Promise.all(
        examsPage.items.map(async (exam) => {
          const res = await ExamStudioClient.listExamVersions(exam.id, op);
          return { exam, versions: res.items };
        }),
      );
      op.assertCurrent();
      const publishedOnly = versionLists.filter((entry) => entry.versions.length > 0);
      setPublishedCatalog(publishedOnly);

      if (publishedOnly.length > 0) {
        const chosenExam =
          publishedOnly.find((entry) => entry.exam.id === selectionRef.current.examId) ?? publishedOnly[0];
        setSelectedExamId(chosenExam.exam.id);
        const chosenVersion =
          chosenExam.versions.find((v) => v.id === selectionRef.current.versionId) ?? chosenExam.versions[0];
        setSelectedVersionId(chosenVersion.id);
        if (!selectionRef.current.name.trim()) {
          setAppName(`${chosenExam.exam.title} — Turma`);
        }
      }
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setCatalogLoading(false);
    }
  }, [ownerId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (creatingOpen) {
      void loadPublishedCatalog();
    }
  }, [creatingOpen, loadPublishedCatalog]);

  const selectedExamEntry = useMemo(
    () => publishedCatalog.find((entry) => entry.exam.id === selectedExamId) ?? null,
    [publishedCatalog, selectedExamId],
  );

  const selectedVersion = useMemo(
    () => selectedExamEntry?.versions.find((v) => v.id === selectedVersionId) ?? null,
    [selectedExamEntry, selectedVersionId],
  );

  const handleSelectExam = (examId: string) => {
    setSelectedExamId(examId);
    const entry = publishedCatalog.find((item) => item.exam.id === examId);
    const latest = entry?.versions[0];
    setSelectedVersionId(latest?.id ?? "");
    if (entry) {
      setAppName(`${entry.exam.title} — Aplicação`);
    }
  };

  const validateStep2 = (): string | null => {
    const trimmedName = appName.trim();
    if (trimmedName.length < 3 || trimmedName.length > 140) {
      return "Informe um nome de aplicação entre 3 e 140 caracteres.";
    }
    const opensIso = fromLocalDateTimeInput(opensAtLocal);
    const closesIso = fromLocalDateTimeInput(closesAtLocal);
    if (appInitialStatus === "scheduled" && !opensIso) {
      return "Para criar como Agendada, defina a data e hora de abertura.";
    }
    if (opensIso && closesIso && Date.parse(closesIso) <= Date.parse(opensIso)) {
      return "O horário de encerramento precisa ser posterior ao horário de abertura.";
    }
    if (durationMinutes.trim() !== "") {
      const mins = Number(durationMinutes);
      if (!Number.isInteger(mins) || mins < 5 || mins > 480) {
        return "A duração máxima deve estar entre 5 e 480 minutos (ou em branco para sem limite).";
      }
    }
    const attempts = Number(maxAttempts);
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10) {
      return "A quantidade de tentativas deve estar entre 1 e 10.";
    }
    if (reconnectPolicy === "allow_resume_within_grace") {
      const grace = Number(reconnectGraceSeconds);
      if (!Number.isInteger(grace) || grace < 30 || grace > 1800) {
        return "A janela de reconexão deve estar entre 30 e 1800 segundos.";
      }
    }
    return null;
  };

  const handleCreateApplication = async () => {
    if (!selectedExamEntry || !selectedVersion) {
      setError("Selecione uma prova e uma versão publicada imutável.");
      return;
    }
    const validationErr = validateStep2();
    if (validationErr) {
      setError(validationErr);
      setStep(2);
      return;
    }
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await runIdempotentIntent(
        pendingIntents.current,
        `create-app:${selectedVersion.id}:${appName.trim()}`,
        (idempotencyKey) =>
          ExamApplicationClient.createApplication(
            {
              idempotencyKey,
              examId: selectedExamEntry.exam.id,
              examVersionId: selectedVersion.id,
              name: appName.trim(),
              instructions: appInstructions.trim(),
              status: appInitialStatus,
              schedule: {
                opensAt: fromLocalDateTimeInput(opensAtLocal),
                closesAt: fromLocalDateTimeInput(closesAtLocal),
              },
              policy: {
                durationMinutes: durationMinutes.trim() === "" ? null : Number(durationMinutes),
                maxAttempts: Number(maxAttempts),
                lateEntryPolicy,
                reconnectPolicy,
                reconnectGraceSeconds:
                  reconnectPolicy === "allow_resume_within_grace" ? Number(reconnectGraceSeconds) : 0,
              },
              resultRelease: {
                scoreVisibility,
                answerKeyVisibility,
              },
            },
            op,
          ),
      );
      op.assertCurrent();
      setCreatingOpen(false);
      setStep(1);
      setNotice(`Aplicação "${created.name}" criada com sucesso.`);
      router.push(`/provas/studio/aplicacoes/${created.id}`);
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setSubmitting(false);
    }
  };

  const handleRespondInvite = async (action: "accept" | "decline") => {
    const trimmedCode = inviteCode.trim();
    if (trimmedCode.length < 12) {
      setError("Informe o código completo de convite fornecido pelo organizador.");
      return;
    }
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setResponding(true);
    setError(null);
    setNotice(null);
    try {
      const response = await runIdempotentIntent(
        pendingIntents.current,
        `invite-respond:${action}:${trimmedCode.toUpperCase()}`,
        (idempotencyKey) =>
          ExamApplicationClient.respondToInvite(
            { idempotencyKey, code: trimmedCode, action },
            op,
          ),
      );
      op.assertCurrent();
      setInviteCode("");
      if (response.action === "accept") {
        setNotice(`Participação confirmada em "${response.application.name}".`);
      } else {
        setNotice(`Convite recusado para "${response.applicationName}".`);
      }
      await loadData();
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setResponding(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Visão de aplicações" className="inline-flex rounded-lg border bg-muted/40 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "organizer"}
            onClick={() => {
              setTab("organizer");
              setError(null);
            }}
            className={`rounded-md px-3 py-1.5 text-sm font-medium motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              tab === "organizer"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Minhas aplicações ({applications.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "participant"}
            onClick={() => {
              setTab("participant");
              setError(null);
            }}
            className={`rounded-md px-3 py-1.5 text-sm font-medium motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              tab === "participant"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Participar com código ({participantApps.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className="mr-1.5 size-4" aria-hidden="true" />
            Atualizar
          </Button>
          {tab === "organizer" && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setCreatingOpen((open) => !open);
                setStep(1);
                setError(null);
              }}
            >
              <Plus className="mr-1.5 size-4" aria-hidden="true" />
              {creatingOpen ? "Fechar assistente" : "Nova aplicação"}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" aria-live="polite" className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {tab === "organizer" ? (
        <div className="space-y-5">
          {creatingOpen && (
            <section
              aria-labelledby="ex2a-create-heading"
              className="space-y-4 rounded-xl border bg-card p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div>
                  <h2 id="ex2a-create-heading" className="text-base font-semibold">
                    Criar aplicação a partir de prova publicada
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Etapa {step} de 3 — vinculada a uma versão imutável publicada pelo Exam Studio.
                  </p>
                </div>
                <ol className="flex flex-wrap items-center gap-2 text-xs" aria-label="Etapas de criação">
                  <li className={step === 1 ? "font-semibold text-foreground" : "text-muted-foreground"}>
                    1. Prova publicada
                  </li>
                  <li aria-hidden="true" className="text-muted-foreground">/</li>
                  <li className={step === 2 ? "font-semibold text-foreground" : "text-muted-foreground"}>
                    2. Regras e horários
                  </li>
                  <li aria-hidden="true" className="text-muted-foreground">/</li>
                  <li className={step === 3 ? "font-semibold text-foreground" : "text-muted-foreground"}>
                    3. Revisão
                  </li>
                </ol>
              </div>

              {catalogLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-2/3" />
                </div>
              ) : publishedCatalog.length === 0 ? (
                <div className="space-y-3 rounded-lg border border-dashed p-4 text-sm">
                  <p className="font-medium">Nenhuma prova publicada disponível ainda.</p>
                  <p className="text-muted-foreground">
                    Para criar uma aplicação, publique primeiro uma versão imutável da sua prova na aba Publicação do Editor.
                  </p>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/provas/studio">Ir para Provas</Link>
                  </Button>
                </div>
              ) : step === 1 ? (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-exam-select" className="text-sm font-medium">
                        Prova publicada
                      </label>
                      <select
                        id="ex2a-exam-select"
                        value={selectedExamId}
                        onChange={(e) => handleSelectExam(e.target.value)}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {publishedCatalog.map((entry) => (
                          <option key={entry.exam.id} value={entry.exam.id}>
                            {entry.exam.title} ({entry.versions.length} versão{entry.versions.length > 1 ? "ões" : ""})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-version-select" className="text-sm font-medium">
                        Versão imutável
                      </label>
                      <select
                        id="ex2a-version-select"
                        value={selectedVersionId}
                        onChange={(e) => setSelectedVersionId(e.target.value)}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {(selectedExamEntry?.versions ?? []).map((version) => (
                          <option key={version.id} value={version.id}>
                            v{version.versionNumber} — {version.questionCount} questões ({formatUnits(version.totalUnits)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {selectedVersion && (
                    <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">Snapshot selecionado:</span>{" "}
                      v{selectedVersion.versionNumber} · {selectedVersion.questionCount} questões ·{" "}
                      {formatUnits(selectedVersion.totalUnits)} · publicada em {formatDateTimeBr(selectedVersion.createdAt)}.
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setCreatingOpen(false)}>
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!selectedVersion}
                      onClick={() => {
                        setError(null);
                        setStep(2);
                      }}
                    >
                      Configurar aplicação
                      <ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : step === 2 ? (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="ex2a-name" className="text-sm font-medium">
                        Nome da aplicação
                      </label>
                      <Input
                        id="ex2a-name"
                        value={appName}
                        onChange={(e) => setAppName(e.target.value)}
                        maxLength={140}
                        placeholder="Ex.: Simulado de Cálculo — Turma A"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="ex2a-instructions" className="text-sm font-medium">
                        Instruções da aplicação (opcional)
                      </label>
                      <Textarea
                        id="ex2a-instructions"
                        value={appInstructions}
                        onChange={(e) => setAppInstructions(e.target.value)}
                        maxLength={4000}
                        rows={3}
                        placeholder="Orientações específicas para esta turma ou horário..."
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-status" className="text-sm font-medium">
                        Estado inicial
                      </label>
                      <select
                        id="ex2a-status"
                        value={appInitialStatus}
                        onChange={(e) => setAppInitialStatus(e.target.value as "draft" | "scheduled" | "open")}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="draft">Rascunho (preparar convites antes de abrir)</option>
                        <option value="scheduled">Agendada (requer horário de abertura)</option>
                        <option value="open">Aberta imediatamente</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-duration" className="text-sm font-medium">
                        Tempo máximo por tentativa (min)
                      </label>
                      <Input
                        id="ex2a-duration"
                        type="number"
                        min={5}
                        max={480}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(e.target.value)}
                        placeholder="Vazio = sem limite"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-opens-at" className="text-sm font-medium">
                        Abertura (opcional)
                      </label>
                      <Input
                        id="ex2a-opens-at"
                        type="datetime-local"
                        value={opensAtLocal}
                        onChange={(e) => setOpensAtLocal(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-closes-at" className="text-sm font-medium">
                        Encerramento (opcional)
                      </label>
                      <Input
                        id="ex2a-closes-at"
                        type="datetime-local"
                        value={closesAtLocal}
                        onChange={(e) => setClosesAtLocal(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-max-attempts" className="text-sm font-medium">
                        Tentativas permitidas (1–10)
                      </label>
                      <Input
                        id="ex2a-max-attempts"
                        type="number"
                        min={1}
                        max={10}
                        value={maxAttempts}
                        onChange={(e) => setMaxAttempts(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-late-entry" className="text-sm font-medium">
                        Política de entrada tardia
                      </label>
                      <select
                        id="ex2a-late-entry"
                        value={lateEntryPolicy}
                        onChange={(e) => setLateEntryPolicy(e.target.value as LateEntryPolicy)}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {lateEntryPolicies.map((policy) => (
                          <option key={policy} value={policy}>
                            {lateEntryPolicyLabels[policy]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-reconnect" className="text-sm font-medium">
                        Política de reconexão
                      </label>
                      <select
                        id="ex2a-reconnect"
                        value={reconnectPolicy}
                        onChange={(e) => setReconnectPolicy(e.target.value as ReconnectPolicy)}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {reconnectPolicies.map((policy) => (
                          <option key={policy} value={policy}>
                            {reconnectPolicyLabels[policy]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {reconnectPolicy === "allow_resume_within_grace" && (
                      <div className="space-y-1.5">
                        <label htmlFor="ex2a-grace" className="text-sm font-medium">
                          Janela de tolerância (segundos, 30–1800)
                        </label>
                        <Input
                          id="ex2a-grace"
                          type="number"
                          min={30}
                          max={1800}
                          value={reconnectGraceSeconds}
                          onChange={(e) => setReconnectGraceSeconds(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-score-vis" className="text-sm font-medium">
                        Publicação de nota
                      </label>
                      <select
                        id="ex2a-score-vis"
                        value={scoreVisibility}
                        onChange={(e) => setScoreVisibility(e.target.value as ScoreVisibility)}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {scoreVisibilities.map((vis) => (
                          <option key={vis} value={vis}>
                            {scoreVisibilityLabels[vis]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="ex2a-key-vis" className="text-sm font-medium">
                        Publicação de gabarito
                      </label>
                      <select
                        id="ex2a-key-vis"
                        value={answerKeyVisibility}
                        onChange={(e) => setAnswerKeyVisibility(e.target.value as AnswerKeyVisibility)}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {answerKeyVisibilities.map((vis) => (
                          <option key={vis} value={vis}>
                            {answerKeyVisibilityLabels[vis]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-between gap-2 pt-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setStep(1)}>
                      Voltar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const err = validateStep2();
                        if (err) {
                          setError(err);
                          return;
                        }
                        setError(null);
                        setStep(3);
                      }}
                    >
                      Revisar configurações
                      <ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <dl className="grid gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-muted-foreground">Prova e versão imutável</dt>
                      <dd className="font-medium">
                        {selectedExamEntry?.exam.title} (v{selectedVersion?.versionNumber})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Nome da aplicação</dt>
                      <dd className="font-medium">{appName.trim()}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Estado inicial</dt>
                      <dd className="font-medium">{applicationStatusLabels[appInitialStatus]}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Tempo e tentativas</dt>
                      <dd className="font-medium">
                        {durationMinutes.trim() ? `${durationMinutes} min` : "Sem limite"} · {maxAttempts} tentativa(s)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Janela</dt>
                      <dd className="font-medium">
                        {formatScheduleWindow(fromLocalDateTimeInput(opensAtLocal), fromLocalDateTimeInput(closesAtLocal))}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Entrada tardia e reconexão</dt>
                      <dd className="font-medium">
                        {lateEntryPolicyLabels[lateEntryPolicy]} · {reconnectPolicyLabels[reconnectPolicy]}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Resultado e gabarito</dt>
                      <dd className="font-medium">
                        Nota: {scoreVisibilityLabels[scoreVisibility]} · Gabarito: {answerKeyVisibilityLabels[answerKeyVisibility]}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Participação</dt>
                      <dd className="font-medium">Somente contas autenticadas por convite privado ou código</dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap justify-between gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setStep(2)} disabled={submitting}>
                      Voltar e ajustar
                    </Button>
                    <Button type="button" size="sm" onClick={() => void handleCreateApplication()} disabled={submitting}>
                      <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
                      {submitting ? "Criando aplicação…" : "Confirmar criação"}
                    </Button>
                  </div>
                </div>
              )}
            </section>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="ex2a-status-filter" className="text-xs font-medium text-muted-foreground">
              Filtrar por estado:
            </label>
            <select
              id="ex2a-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ExamApplicationStatus | "all")}
              className="h-9 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Todos os estados</option>
              {applicationStatuses.map((status) => (
                <option key={status} value={status}>
                  {applicationStatusLabels[status]}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : applications.length === 0 ? (
            <section className="space-y-3 rounded-xl border border-dashed bg-card/50 p-6 text-center">
              <ClipboardList className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Nenhuma aplicação encontrada</h3>
                <p className="text-sm text-muted-foreground">
                  Crie uma aplicação a partir de uma prova publicada para emitir convites privados e gerenciar participantes.
                </p>
              </div>
              <div>
                <Button type="button" size="sm" onClick={() => setCreatingOpen(true)}>
                  <Plus className="mr-1.5 size-4" aria-hidden="true" />
                  Nova aplicação
                </Button>
              </div>
            </section>
          ) : (
            <section aria-label="Lista de aplicações do organizador" className="overflow-hidden rounded-xl border bg-card">
              {/* Desktop semantic table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b bg-muted/30 text-xs text-muted-foreground">
                      <th scope="col" className="px-4 py-3 font-medium">Aplicação</th>
                      <th scope="col" className="px-4 py-3 font-medium">Versão</th>
                      <th scope="col" className="px-4 py-3 font-medium">Estado</th>
                      <th scope="col" className="px-4 py-3 font-medium">Participantes</th>
                      <th scope="col" className="px-4 py-3 font-medium">Convites ativos</th>
                      <th scope="col" className="px-4 py-3 font-medium text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {applications.map((app) => (
                      <tr key={app.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <div className="font-medium text-foreground">{app.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {app.examTitle} · {app.questionCount} questões
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground">
                          v{app.examVersionNumber}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge variant={statusBadgeVariant(app.status)}>
                            {applicationStatusLabels[app.status]}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs">
                          <span className="inline-flex items-center gap-1">
                            <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            {app.counts.acceptedParticipants} autorizados
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground">
                          {app.counts.activeInvites} / {app.counts.totalInvites}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <Button asChild size="sm" variant="outline">
                            <Link href={`/provas/studio/aplicacoes/${app.id}`}>Gerenciar</Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile clean divider list (320px–767px, zero horizontal overflow) */}
              <ul className="divide-y md:hidden">
                {applications.map((app) => (
                  <li key={app.id} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words font-medium text-foreground">{app.name}</p>
                        <p className="break-words text-xs text-muted-foreground">
                          {app.examTitle} · v{app.examVersionNumber}
                        </p>
                      </div>
                      <Badge variant={statusBadgeVariant(app.status)}>
                        {applicationStatusLabels[app.status]}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {app.counts.acceptedParticipants} participantes · {app.counts.activeInvites} convites ativos
                      </span>
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/provas/studio/aplicacoes/${app.id}`}>Gerenciar</Link>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <section aria-labelledby="ex2a-join-heading" className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
            <div className="space-y-1">
              <h2 id="ex2a-join-heading" className="flex items-center gap-2 text-base font-semibold">
                <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
                Ingressar ou recusar convite
              </h2>
              <p className="text-sm text-muted-foreground">
                Informe o código de acesso ou convite privado enviado pelo organizador. O vínculo exige sua conta autenticada.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor="ex2a-invite-code-input" className="sr-only">
                Código de convite
              </label>
              <Input
                id="ex2a-invite-code-input"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="EX2-XXXX-XXXX-XXXX-XXXX-XXXX-XX"
                className="font-mono text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={responding}
                  onClick={() => void handleRespondInvite("accept")}
                >
                  {responding ? "Processando…" : "Aceitar convite"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={responding}
                  onClick={() => void handleRespondInvite("decline")}
                >
                  Recusar
                </Button>
              </div>
            </div>
          </section>

          <section aria-labelledby="ex2a-participant-list-heading" className="space-y-3">
            <h2 id="ex2a-participant-list-heading" className="text-sm font-semibold">
              Aplicações em que você está autorizado
            </h2>
            {loading ? (
              <Skeleton className="h-16 w-full" />
            ) : participantApps.length === 0 ? (
              <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
                Você ainda não aceitou convites de aplicação de prova nesta conta.
              </div>
            ) : (
              <ul className="divide-y rounded-xl border bg-card">
                {participantApps.map((app) => (
                  <li key={app.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-words font-medium">{app.name}</span>
                        <Badge variant={statusBadgeVariant(app.status)}>
                          {applicationStatusLabels[app.status]}
                        </Badge>
                      </div>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{app.examTitle} · v{app.examVersionNumber} · {app.questionCount} questões</span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="size-3.5" aria-hidden="true" />
                          {app.policy.durationMinutes ? `${app.policy.durationMinutes} min` : "Sem limite"}
                        </span>
                      </p>
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/provas/studio/aplicacoes/${app.id}`}>Ver detalhes</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
