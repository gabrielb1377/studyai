"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  UserX,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { runIdempotentIntent } from "../ExamStudioClient";
import { formatUnits } from "../labels";
import { ExamAttemptWorkspace } from "../attempts/ExamAttemptWorkspace";
import { OrganizerIntegrity } from "../integrity/OrganizerIntegrity";
import { OrganizerGrading } from "../grading/OrganizerGrading";
import { OrganizerAnalytics } from "../analytics/OrganizerAnalytics";
import {
  allowedNextStatuses,
  answerKeyVisibilities,
  lateEntryPolicies,
  reconnectPolicies,
  scoreVisibilities,
  type AnswerKeyVisibility,
  type ApplicationInviteKind,
  type ExamApplicationDetailResponse,
  type ExamApplicationStatus,
  type LateEntryPolicy,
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
  inviteKindLabels,
  inviteStatusLabels,
  lateEntryPolicyLabels,
  participantStatusLabels,
  reconnectPolicyLabels,
  scoreVisibilityLabels,
  toLocalDateTimeInput,
} from "../applications/labels";

type ConfirmAction =
  | { kind: "status"; nextStatus: ExamApplicationStatus }
  | { kind: "revoke-invite"; inviteId: string; hint: string }
  | { kind: "revoke-participant"; participantId: string; label: string };

export function ExamApplicationDetailWorkspace({
  applicationId,
  ownerId,
}: {
  applicationId: string;
  ownerId: string;
}) {
  const [detail, setDetail] = useState<ExamApplicationDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Organizer config editing state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editInstructions, setEditInstructions] = useState("");
  const [editOpensAt, setEditOpensAt] = useState("");
  const [editClosesAt, setEditClosesAt] = useState("");
  const [editDuration, setEditDuration] = useState("");
  const [editMaxAttempts, setEditMaxAttempts] = useState("1");
  const [editLateEntry, setEditLateEntry] = useState<LateEntryPolicy>("block");
  const [editReconnect, setEditReconnect] = useState<ReconnectPolicy>("allow_resume");
  const [editGrace, setEditGrace] = useState("300");
  const [editScoreVis, setEditScoreVis] = useState<ScoreVisibility>("after_close");
  const [editKeyVis, setEditKeyVis] = useState<AnswerKeyVisibility>("never");

  // Invite creation state
  const [inviteKind, setInviteKind] = useState<ApplicationInviteKind>("access_code");
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteMaxUses, setInviteMaxUses] = useState("25");
  const [inviteExpiryHours, setInviteExpiryHours] = useState("168");
  const [lastCreatedCode, setLastCreatedCode] = useState<{ code: string; hint: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [analyticsVersion, setAnalyticsVersion] = useState(0);

  // Destructive confirmation state (accessible inline confirmation, no window.confirm)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const pendingIntents = useRef(new Map<string, string>());
  const updateAttemptCount = useCallback((attemptsUsed: number) => {
    setDetail(current => {
      if (!current || current.viewerRole !== "participant" || current.participant.attemptsUsed === attemptsUsed) return current;
      return {...current, participant: {...current.participant, attemptsUsed, attemptsRemaining: Math.max(0, current.policy.maxAttempts - attemptsUsed)}};
    });
  }, []);

  const syncFormFromDetail = useCallback((data: ExamApplicationDetailResponse) => {
    if (data.viewerRole !== "organizer") return;
    setEditName(data.name);
    setEditInstructions(data.instructions);
    setEditOpensAt(toLocalDateTimeInput(data.schedule.opensAt));
    setEditClosesAt(toLocalDateTimeInput(data.schedule.closesAt));
    setEditDuration(data.policy.durationMinutes === null ? "" : String(data.policy.durationMinutes));
    setEditMaxAttempts(String(data.policy.maxAttempts));
    setEditLateEntry(data.policy.lateEntryPolicy);
    setEditReconnect(data.policy.reconnectPolicy);
    setEditGrace(String(data.policy.reconnectGraceSeconds));
    setEditScoreVis(data.resultRelease.scoreVisibility);
    setEditKeyVis(data.resultRelease.answerKeyVisibility);
  }, []);

  const loadDetail = useCallback(async () => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await ExamApplicationClient.getApplication(applicationId, op);
      op.assertCurrent();
      setDetail(data);
      syncFormFromDetail(data);
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setLoading(false);
    }
  }, [applicationId, ownerId, syncFormFromDetail]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleStatusTransition = async (nextStatus: ExamApplicationStatus) => {
    if (!detail || detail.viewerRole !== "organizer") return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await ExamApplicationClient.updateApplication(
        detail.id,
        { expectedRevision: detail.revision, status: nextStatus },
        op,
      );
      op.assertCurrent();
      setDetail(updated);
      syncFormFromDetail(updated);
      setConfirmAction(null);
      setNotice(`Estado alterado para "${applicationStatusLabels[updated.status]}".`);
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setBusy(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!detail || detail.viewerRole !== "organizer") return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const isLive = detail.status === "open" || detail.status === "paused";
      const updated = await ExamApplicationClient.updateApplication(
        detail.id,
        {
          expectedRevision: detail.revision,
          name: editName.trim(),
          instructions: editInstructions.trim(),
          schedule: isLive
            ? { closesAt: fromLocalDateTimeInput(editClosesAt) }
            : {
                opensAt: fromLocalDateTimeInput(editOpensAt),
                closesAt: fromLocalDateTimeInput(editClosesAt),
              },
          ...(isLive
            ? {
                policy: { maxAttempts: Number(editMaxAttempts) },
              }
            : {
                policy: {
                  durationMinutes: editDuration.trim() === "" ? null : Number(editDuration),
                  maxAttempts: Number(editMaxAttempts),
                  lateEntryPolicy: editLateEntry,
                  reconnectPolicy: editReconnect,
                  reconnectGraceSeconds:
                    editReconnect === "allow_resume_within_grace" ? Number(editGrace) : 0,
                },
              }),
          resultRelease: {
            scoreVisibility: editScoreVis,
            answerKeyVisibility: editKeyVis,
          },
        },
        op,
      );
      op.assertCurrent();
      setDetail(updated);
      syncFormFromDetail(updated);
      setEditing(false);
      setNotice("Configurações atualizadas com sucesso.");
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setBusy(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!detail || detail.viewerRole !== "organizer") return;
    const hours = Number(inviteExpiryHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 2160) {
      setError("Defina uma validade entre 1 e 2160 horas (até 90 dias).");
      return;
    }
    if (inviteKind === "private_invite" && !inviteEmail.trim().includes("@")) {
      setError("Informe um e-mail válido para o convite privado.");
      return;
    }
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
      const intentKey = `invite:${detail.id}:${inviteKind}:${inviteEmail.trim().toLowerCase()}:${inviteLabel.trim()}:${Date.now()}`;
      const result = await runIdempotentIntent(pendingIntents.current, intentKey, (idempotencyKey) =>
        ExamApplicationClient.createInvite(
          detail.id,
          {
            idempotencyKey,
            kind: inviteKind,
            label: inviteLabel.trim(),
            ...(inviteKind === "private_invite"
              ? { targetEmail: inviteEmail.trim().toLowerCase() }
              : { maxUses: Number(inviteMaxUses) || 25 }),
            expiresAt,
          },
          op,
        ),
      );
      op.assertCurrent();
      if (result.code) {
        setLastCreatedCode({ code: result.code, hint: result.invite.codeHint });
        setCopiedCode(false);
      }
      setInviteLabel("");
      setInviteEmail("");
      setNotice("Convite gerado com segurança. Copie o código exibido abaixo agora.");
      await loadDetail();
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setBusy(false);
    }
  };

  const handleConfirmDestructive = async () => {
    if (!confirmAction || !detail || detail.viewerRole !== "organizer") return;
    if (confirmAction.kind === "status") {
      await handleStatusTransition(confirmAction.nextStatus);
      return;
    }
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (confirmAction.kind === "revoke-invite") {
        await ExamApplicationClient.revokeInvite(detail.id, confirmAction.inviteId, op);
        setNotice(`Convite ${confirmAction.hint} revogado.`);
      } else {
        await ExamApplicationClient.revokeParticipant(detail.id, confirmAction.participantId, op);
        setNotice(`Acesso de ${confirmAction.label} revogado.`);
      }
      op.assertCurrent();
      setConfirmAction(null);
      await loadDetail();
    } catch (err) {
      if (!op.signal.aborted) setError(describeApplicationError(err));
    } finally {
      if (!op.signal.aborted) setBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!lastCreatedCode) return;
    try {
      await navigator.clipboard.writeText(lastCreatedCode.code);
      setCopiedCode(true);
    } catch {
      setCopiedCode(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  if (!detail) {
    return (
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <p className="text-sm text-destructive">{error ?? "Aplicação não encontrada."}</p>
        <Button asChild size="sm" variant="outline">
          <Link href="/provas/studio/aplicacoes">
            <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
            Voltar para Aplicações
          </Link>
        </Button>
      </section>
    );
  }

  // Strict participant view (zero organizer metadata, zero invite list, zero other participants, zero answer keys)
  if (detail.viewerRole === "participant") {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/provas/studio/aplicacoes?tab=participant">
              <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
              Minhas aplicações
            </Link>
          </Button>
          <Badge>{applicationStatusLabels[detail.status]}</Badge>
        </div>

        <section className="space-y-4 rounded-xl border bg-card p-5">
          <div>
            <h2 className="text-lg font-semibold">{detail.name}</h2>
            <p className="text-sm text-muted-foreground">
              {detail.examTitle} · Versão v{detail.examVersionNumber} · {detail.questionCount} questões (
              {formatUnits(detail.totalUnits)})
            </p>
          </div>

          {detail.instructions && (
            <div className="rounded-lg border bg-muted/20 p-3 text-sm whitespace-pre-wrap">
              {detail.instructions}
            </div>
          )}

          <dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Abertura e encerramento</dt>
              <dd className="font-medium">
                {formatScheduleWindow(detail.schedule.opensAt, detail.schedule.closesAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Tempo e tentativas</dt>
              <dd className="font-medium">
                {detail.policy.durationMinutes ? `${detail.policy.durationMinutes} min` : "Sem limite"} ·{" "}
                {detail.participant.attemptsRemaining} de {detail.policy.maxAttempts} restante(s)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Resultado</dt>
              <dd className="font-medium">{scoreVisibilityLabels[detail.resultRelease.scoreVisibility]}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Gabarito</dt>
              <dd className="font-medium">{answerKeyVisibilityLabels[detail.resultRelease.answerKeyVisibility]}</dd>
            </div>
          </dl>

          <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
            Participação confirmada em {formatDateTimeBr(detail.participant.acceptedAt)}.
          </div>
          <ExamAttemptWorkspace applicationId={applicationId} ownerId={ownerId} maxAttempts={detail.policy.maxAttempts} canStart={detail.status === "open"} onAttemptCountChange={updateAttemptCount} />
        </section>
      </div>
    );
  }

  // Organizer full view
  const nextStatuses = allowedNextStatuses(detail.status);
  const canEdit = detail.status !== "closed" && detail.status !== "archived";
  const canIssueInvites = detail.status !== "closed" && detail.status !== "archived";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href="/provas/studio/aplicacoes">
            <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
            Todas as aplicações
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{applicationStatusLabels[detail.status]}</Badge>
          <span className="text-xs text-muted-foreground">Rev. {detail.revision}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => void loadDetail()} disabled={busy}>
            <RefreshCw className="mr-1.5 size-4" aria-hidden="true" />
            Atualizar
          </Button>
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

      {confirmAction && (
        <section
          role="alertdialog"
          aria-labelledby="ex2a-confirm-title"
          className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <h3 id="ex2a-confirm-title" className="font-semibold">
                Confirmar operação sensível
              </h3>
              <p className="text-muted-foreground">
                {confirmAction.kind === "status"
                  ? `Alterar o estado desta aplicação para "${applicationStatusLabels[confirmAction.nextStatus]}"? Esta ação pode restringir futuras edições e novos acessos.`
                  : confirmAction.kind === "revoke-invite"
                    ? `Revogar o convite ${confirmAction.hint}? Novos participantes não poderão mais utilizá-lo.`
                    : `Revogar o acesso de ${confirmAction.label}? A conta perderá permissão nesta aplicação imediatamente.`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void handleConfirmDestructive()}>
              Confirmar
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirmAction(null)}>
              Cancelar
            </Button>
          </div>
        </section>
      )}

      {/* Header & Lifecycle */}
      <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="break-words text-lg font-semibold">{detail.name}</h2>
            <p className="text-xs text-muted-foreground">
              {detail.examTitle} · Versão imutável v{detail.examVersionNumber} · {detail.questionCount} questões (
              {formatUnits(detail.totalUnits)})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {nextStatuses.map((next) => {
              const destructive = next === "closed" || next === "archived";
              return (
                <Button
                  key={next}
                  type="button"
                  size="sm"
                  variant={destructive ? "outline" : "default"}
                  disabled={busy}
                  onClick={() =>
                    destructive ? setConfirmAction({ kind: "status", nextStatus: next }) : void handleStatusTransition(next)
                  }
                >
                  Mover para {applicationStatusLabels[next]}
                </Button>
              );
            })}
            {canEdit && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setEditing((value) => !value)}
              >
                {editing ? "Fechar edição" : "Editar regras"}
              </Button>
            )}
          </div>
        </div>

        {!editing ? (
          <dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Janela</dt>
              <dd className="font-medium">
                {formatScheduleWindow(detail.schedule.opensAt, detail.schedule.closesAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Tempo e tentativas</dt>
              <dd className="font-medium">
                {detail.policy.durationMinutes ? `${detail.policy.durationMinutes} min` : "Sem limite"} ·{" "}
                {detail.policy.maxAttempts} tentativa(s)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Resultado e gabarito</dt>
              <dd className="font-medium">
                {scoreVisibilityLabels[detail.resultRelease.scoreVisibility]} ·{" "}
                {answerKeyVisibilityLabels[detail.resultRelease.answerKeyVisibility]}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Entrada tardia</dt>
              <dd className="font-medium">{lateEntryPolicyLabels[detail.policy.lateEntryPolicy]}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Reconexão</dt>
              <dd className="font-medium">
                {reconnectPolicyLabels[detail.policy.reconnectPolicy]}
                {detail.policy.reconnectPolicy === "allow_resume_within_grace"
                  ? ` (${detail.policy.reconnectGraceSeconds}s)`
                  : ""}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Resumo</dt>
              <dd className="font-medium">
                {detail.counts.acceptedParticipants} autorizados · {detail.counts.activeInvites} convites ativos
              </dd>
            </div>
          </dl>
        ) : (
          <div className="space-y-4 border-t pt-4">
            {(detail.status === "open" || detail.status === "paused") && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Lock className="size-3.5" aria-hidden="true" />
                Aplicação ativa: duração, abertura e políticas de entrada estão bloqueadas contra alterações retroativas.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="ex2a-edit-name" className="text-sm font-medium">Nome</label>
                <Input id="ex2a-edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={140} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="ex2a-edit-instructions" className="text-sm font-medium">Instruções</label>
                <Textarea
                  id="ex2a-edit-instructions"
                  value={editInstructions}
                  onChange={(e) => setEditInstructions(e.target.value)}
                  rows={2}
                />
              </div>
              {detail.status !== "open" && detail.status !== "paused" && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="ex2a-edit-opens" className="text-sm font-medium">Abertura</label>
                    <Input id="ex2a-edit-opens" type="datetime-local" value={editOpensAt} onChange={(e) => setEditOpensAt(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ex2a-edit-duration" className="text-sm font-medium">Duração (min)</label>
                    <Input id="ex2a-edit-duration" type="number" min={5} max={480} value={editDuration} onChange={(e) => setEditDuration(e.target.value)} />
                  </div>
                </>
              )}
              <div className="space-y-1.5">
                <label htmlFor="ex2a-edit-closes" className="text-sm font-medium">Encerramento</label>
                <Input id="ex2a-edit-closes" type="datetime-local" value={editClosesAt} onChange={(e) => setEditClosesAt(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ex2a-edit-attempts" className="text-sm font-medium">Tentativas</label>
                <Input
                  id="ex2a-edit-attempts"
                  type="number"
                  min={detail.status === "open" || detail.status === "paused" ? detail.policy.maxAttempts : 1}
                  max={10}
                  value={editMaxAttempts}
                  onChange={(e) => setEditMaxAttempts(e.target.value)}
                />
              </div>
              {detail.status !== "open" && detail.status !== "paused" && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="ex2a-edit-late" className="text-sm font-medium">Entrada tardia</label>
                    <select
                      id="ex2a-edit-late"
                      value={editLateEntry}
                      onChange={(e) => setEditLateEntry(e.target.value as LateEntryPolicy)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      {lateEntryPolicies.map((p) => (
                        <option key={p} value={p}>{lateEntryPolicyLabels[p]}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ex2a-edit-reconnect" className="text-sm font-medium">Reconexão</label>
                    <select
                      id="ex2a-edit-reconnect"
                      value={editReconnect}
                      onChange={(e) => setEditReconnect(e.target.value as ReconnectPolicy)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      {reconnectPolicies.map((p) => (
                        <option key={p} value={p}>{reconnectPolicyLabels[p]}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <div className="space-y-1.5">
                <label htmlFor="ex2a-edit-score" className="text-sm font-medium">Nota</label>
                <select
                  id="ex2a-edit-score"
                  value={editScoreVis}
                  onChange={(e) => setEditScoreVis(e.target.value as ScoreVisibility)}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  {scoreVisibilities.map((v) => (
                    <option key={v} value={v}>{scoreVisibilityLabels[v]}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="ex2a-edit-key" className="text-sm font-medium">Gabarito</label>
                <select
                  id="ex2a-edit-key"
                  value={editKeyVis}
                  onChange={(e) => setEditKeyVis(e.target.value as AnswerKeyVisibility)}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  {answerKeyVisibilities.map((v) => (
                    <option key={v} value={v}>{answerKeyVisibilityLabels[v]}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
              <Button type="button" size="sm" disabled={busy} onClick={() => void handleSaveConfig()}>
                Salvar alterações
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* Invites section */}
      <section aria-labelledby="ex2a-invites-heading" className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="ex2a-invites-heading" className="flex items-center gap-2 text-base font-semibold">
              <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
              Convites e códigos de acesso ({detail.invites.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              Códigos de alta entropia armazenados com hash SHA-256. Somente contas autenticadas podem ingressar.
            </p>
          </div>
        </div>

        {lastCreatedCode && (
          <div
            role="status"
            aria-live="polite"
            className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                Código gerado (exibido apenas uma vez):
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyCode()}>
                {copiedCode ? <Check className="mr-1.5 size-3.5" aria-hidden="true" /> : <Copy className="mr-1.5 size-3.5" aria-hidden="true" />}
                {copiedCode ? "Copiado" : "Copiar código"}
              </Button>
            </div>
            <p data-testid="ex2a-generated-code" className="break-all font-mono text-sm font-semibold">
              {lastCreatedCode.code}
            </p>
            <p className="text-xs text-muted-foreground">
              Envie este código por canal privado. Após recarregar a página, apenas o identificador {lastCreatedCode.hint} fica visível.
            </p>
          </div>
        )}

        {canIssueInvites ? (
          <div className="grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <label htmlFor="ex2a-invite-kind" className="text-xs font-medium">Tipo</label>
              <select
                id="ex2a-invite-kind"
                value={inviteKind}
                onChange={(e) => setInviteKind(e.target.value as ApplicationInviteKind)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="access_code">Código de acesso</option>
                <option value="private_invite">Convite privado (e-mail)</option>
              </select>
            </div>

            {inviteKind === "private_invite" ? (
              <div className="space-y-1">
                <label htmlFor="ex2a-invite-email" className="text-xs font-medium">E-mail autorizado</label>
                <Input
                  id="ex2a-invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="aluno@exemplo.com"
                  className="h-9"
                />
              </div>
            ) : (
              <div className="space-y-1">
                <label htmlFor="ex2a-invite-max-uses" className="text-xs font-medium">Limite de usos</label>
                <Input
                  id="ex2a-invite-max-uses"
                  type="number"
                  min={1}
                  max={500}
                  value={inviteMaxUses}
                  onChange={(e) => setInviteMaxUses(e.target.value)}
                  className="h-9"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="ex2a-invite-label" className="text-xs font-medium">Rótulo (opcional)</label>
              <Input
                id="ex2a-invite-label"
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                maxLength={120}
                placeholder="Ex.: Turma Manhã"
                className="h-9"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="ex2a-invite-expiry" className="text-xs font-medium">Validade (horas)</label>
              <Input
                id="ex2a-invite-expiry"
                type="number"
                min={1}
                max={2160}
                value={inviteExpiryHours}
                onChange={(e) => setInviteExpiryHours(e.target.value)}
                className="h-9"
              />
            </div>

            <div className="flex items-end">
              <Button type="button" size="sm" className="h-9 w-full" disabled={busy} onClick={() => void handleCreateInvite()}>
                Emitir convite
              </Button>
            </div>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldAlert className="size-3.5" aria-hidden="true" />
            Aplicação {applicationStatusLabels[detail.status].toLowerCase()}: emissão de novos convites bloqueada.
          </p>
        )}

        {detail.invites.length === 0 ? (
          <p className="border-t pt-4 text-sm text-muted-foreground">Nenhum convite emitido ainda.</p>
        ) : (
          <>
            <ul className="divide-y border-t md:hidden" aria-label="Convites emitidos">
              {detail.invites.map((invite) => (
                <li key={invite.id} className="space-y-1.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs">{invite.codeHint}</span>
                    <Badge variant={invite.status === "active" ? "default" : "outline"}>
                      {inviteStatusLabels[invite.status]}
                    </Badge>
                  </div>
                  <p className="break-words text-xs text-muted-foreground">
                    {inviteKindLabels[invite.kind]} · {invite.targetEmail ?? (invite.label || "Sem rótulo")}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {invite.usedCount} / {invite.maxUses} usos · expira {formatDateTimeBr(invite.expiresAt)}
                    </span>
                    {invite.status === "active" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          setConfirmAction({ kind: "revoke-invite", inviteId: invite.id, hint: invite.codeHint })
                        }
                      >
                        Revogar
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          <div className="hidden overflow-x-auto border-t pt-3 md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Código parcial</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Tipo / Destino</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Estado</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Usos</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Expira em</th>
                  <th scope="col" className="py-2 text-right font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {detail.invites.map((invite) => (
                  <tr key={invite.id}>
                    <td className="py-2.5 pr-3 font-mono text-xs">{invite.codeHint}</td>
                    <td className="py-2.5 pr-3 text-xs">
                      <div className="font-medium text-foreground">{inviteKindLabels[invite.kind]}</div>
                      <div className="text-muted-foreground">
                        {invite.targetEmail ?? (invite.label || "Sem rótulo")}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={invite.status === "active" ? "default" : "outline"}>
                        {inviteStatusLabels[invite.status]}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-xs whitespace-nowrap">
                      {invite.usedCount} / {invite.maxUses}
                    </td>
                    <td className="py-2.5 pr-3 text-xs whitespace-nowrap text-muted-foreground">
                      {formatDateTimeBr(invite.expiresAt)}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      {invite.status === "active" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            setConfirmAction({ kind: "revoke-invite", inviteId: invite.id, hint: invite.codeHint })
                          }
                        >
                          Revogar
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      <OrganizerIntegrity
        key={`${ownerId}:${applicationId}`}
        ownerId={ownerId}
        applicationId={applicationId}
        onUpdated={() => setAnalyticsVersion((v) => v + 1)}
      />
      <OrganizerGrading
        key={`grading:${ownerId}:${applicationId}`}
        ownerId={ownerId}
        applicationId={applicationId}
        onUpdated={() => setAnalyticsVersion((v) => v + 1)}
      />
      <OrganizerAnalytics
        key={`analytics:${ownerId}:${applicationId}`}
        ownerId={ownerId}
        applicationId={applicationId}
        refreshKey={analyticsVersion}
      />
      {/* Participants section */}
      <section aria-labelledby="ex2a-participants-heading" className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="ex2a-participants-heading" className="flex items-center gap-2 text-base font-semibold">
              <Users className="size-4 text-muted-foreground" aria-hidden="true" />
              Participantes ({detail.participants.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              {detail.counts.acceptedParticipants} autorizados · {detail.counts.declinedParticipants} recusados ·{" "}
              {detail.counts.revokedParticipants} revogados. Lista privada visível apenas ao organizador.
            </p>
          </div>
        </div>

        {detail.participants.length === 0 ? (
          <p className="border-t pt-4 text-sm text-muted-foreground">
            Nenhum participante ingressou nesta aplicação ainda.
          </p>
        ) : (
          <>
            <ul className="divide-y border-t md:hidden" aria-label="Participantes da aplicação">
              {detail.participants.map((participant) => (
                <li key={participant.id} className="space-y-1.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-words font-medium">{participant.displayName}</span>
                    <Badge
                      variant={
                        participant.status === "accepted"
                          ? "default"
                          : participant.status === "revoked"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {participantStatusLabels[participant.status]}
                    </Badge>
                  </div>
                  <p className="break-all text-xs text-muted-foreground">{participant.email}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>Atualizado {formatDateTimeBr(participant.updatedAt)}</span>
                    {participant.status === "accepted" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          setConfirmAction({
                            kind: "revoke-participant",
                            participantId: participant.id,
                            label: participant.displayName,
                          })
                        }
                      >
                        <UserX className="mr-1 size-3.5" aria-hidden="true" />
                        Revogar acesso
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          <div className="hidden overflow-x-auto border-t pt-3 md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Participante</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Estado</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Atualizado em</th>
                  <th scope="col" className="py-2 text-right font-medium">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {detail.participants.map((participant) => (
                  <tr key={participant.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-foreground">{participant.displayName}</div>
                      <div className="text-xs text-muted-foreground">{participant.email}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={
                          participant.status === "accepted"
                            ? "default"
                            : participant.status === "revoked"
                              ? "destructive"
                              : "outline"
                        }
                      >
                        {participantStatusLabels[participant.status]}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 text-xs whitespace-nowrap text-muted-foreground">
                      {formatDateTimeBr(participant.updatedAt)}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      {participant.status === "accepted" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            setConfirmAction({
                              kind: "revoke-participant",
                              participantId: participant.id,
                              label: participant.displayName,
                            })
                          }
                        >
                          <UserX className="mr-1 size-3.5" aria-hidden="true" />
                          Revogar acesso
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}
