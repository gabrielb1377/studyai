"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  GitCompare,
  History,
  Lock,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type {
  ExamExportFormat,
  ExamExportMode,
  ExamPublicationReadiness,
  ExamVersionDiff,
  PublishedExamVersionDetail,
} from "../publish/contracts";
import { ExamStudioClient, runIdempotentIntent } from "../ExamStudioClient";
import { describeExamStudioError, formatDateShort, formatUnits, questionKindLabels } from "../labels";

function checkStatusBadge(status: "pass" | "warn" | "fail", blocking: boolean) {
  if (status === "pass") {
    return (
      <Badge variant="outline" className="gap-1 border-emerald-600/40 text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-3.5" aria-hidden="true" />
        Aprovado
      </Badge>
    );
  }
  if (status === "fail" || blocking) {
    return (
      <Badge variant="destructive" className="gap-1">
        <XCircle className="size-3.5" aria-hidden="true" />
        Bloqueante
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="gap-1">
      <AlertTriangle className="size-3.5" aria-hidden="true" />
      Aviso
    </Badge>
  );
}

const diffStatusLabels = {
  added: "Adicionada",
  removed: "Removida",
  modified: "Alterada",
  reordered: "Reordenada",
  unchanged: "Mantida",
} as const;

export function ExamPublishWorkspace({
  examId,
  ownerId,
  dirty,
  onPublished,
}: {
  examId: string;
  ownerId: string;
  dirty: boolean;
  onPublished?: (version: PublishedExamVersionDetail) => void;
}) {
  const [readiness, setReadiness] = useState<ExamPublicationReadiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pendingIntents = useRef(new Map<string, string>());

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [compareTarget, setCompareTarget] = useState<string>("draft");
  const [selectedDetail, setSelectedDetail] = useState<PublishedExamVersionDetail | null>(null);
  const [customDiff, setCustomDiff] = useState<ExamVersionDiff | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [exportMode, setExportMode] = useState<ExamExportMode>("student");

  const loadReadiness = useCallback(async () => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await ExamStudioClient.getPublishReadiness(examId, op);
      op.assertCurrent();
      setReadiness(data);
      setSelectedVersionId((current) => {
        if (current && data.versions.some((v) => v.id === current)) return current;
        return data.versions[0]?.id ?? null;
      });
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setLoading(false);
    }
  }, [examId, ownerId]);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness]);

  const loadVersionDetail = useCallback(async (versionId: string, compareTo: string) => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setDetailLoading(true);
    try {
      const { version, diff } = await ExamStudioClient.getExamVersion(
        examId,
        versionId,
        op,
        compareTo === versionId ? undefined : compareTo,
      );
      op.assertCurrent();
      setSelectedDetail(version);
      setCustomDiff(diff ?? null);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setDetailLoading(false);
    }
  }, [examId, ownerId]);

  useEffect(() => {
    if (!selectedVersionId) {
      setSelectedDetail(null);
      setCustomDiff(null);
      return;
    }
    void loadVersionDetail(selectedVersionId, compareTarget);
  }, [selectedVersionId, compareTarget, loadVersionDetail]);

  const handlePublish = async () => {
    if (!readiness || !readiness.ready || !approved || dirty || publishing) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sua sessão mudou. Recarregue antes de publicar.");
      return;
    }
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      const intentKey = `publish:${examId}:${readiness.revision}:${releaseNotes.trim()}`;
      const published = await runIdempotentIntent(pendingIntents.current, intentKey, (idempotencyKey) =>
        ExamStudioClient.publishExam(
          examId,
          {
            expectedRevision: readiness.revision,
            idempotencyKey,
            approved: true,
            releaseNotes: releaseNotes.trim(),
          },
          op,
        ),
      );
      op.assertCurrent();
      setApproved(false);
      setReleaseNotes("");
      setSelectedVersionId(published.id);
      setSelectedDetail(published);
      setNotice(
        `Versão ${published.versionNumber} publicada de forma imutável (hash ${published.contentHash.slice(0, 12)}…).`,
      );
      onPublished?.(published);
      await loadReadiness();
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setPublishing(false);
    }
  };

  const handleExport = async (format: ExamExportFormat) => {
    if (!selectedDetail || exporting) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sua sessão mudou. Recarregue antes de exportar.");
      return;
    }
    const label = `${format}:${exportMode}`;
    setExporting(label);
    setError(null);
    setNotice(null);
    try {
      const { blob, fileName } = await ExamStudioClient.downloadExamVersionExport(
        examId,
        selectedDetail.id,
        format,
        exportMode,
        op,
      );
      op.assertCurrent();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(
        `Exportação concluída: ${fileName} (${exportMode === "student" ? "Caderno do participante" : "Gabarito do autor"}).`,
      );
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setExporting(null);
    }
  };

  const activeDiff = useMemo(() => {
    if (customDiff) return customDiff;
    return readiness?.diffFromLatest ?? null;
  }, [customDiff, readiness]);

  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Carregando prontidão de publicação">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!readiness) {
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <p>{error ?? "Não foi possível verificar a prontidão para publicação."}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => { void loadReadiness(); }}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const canPublish = readiness.ready && approved && !dirty && !publishing;

  return (
    <div className="space-y-5">
      {notice && (
        <p role="status" aria-live="polite" className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-sm text-foreground">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {dirty && (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          Salve as alterações pendentes na aba Autoria antes de publicar uma nova versão imutável.
        </p>
      )}

      {/* 1. Checklist de publicação */}
      <section aria-labelledby="publish-checklist-heading" className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 id="publish-checklist-heading" className="flex items-center gap-2 text-base font-semibold">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              Checklist de publicação
            </h2>
            <p className="text-xs text-muted-foreground">
              Revisão {readiness.revision} · {readiness.questionCount} {readiness.questionCount === 1 ? "questão" : "questões"} · {formatUnits(readiness.totalUnits)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={readiness.ready ? "default" : "destructive"}>
              {readiness.ready
                ? "Pronta para publicar"
                : `${readiness.blockingCount} ${readiness.blockingCount === 1 ? "pendência bloqueante" : "pendências bloqueantes"}`}
            </Badge>
            <Button type="button" size="sm" variant="outline" onClick={() => { void loadReadiness(); }}>
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
              Revalidar
            </Button>
          </div>
        </div>

        <ul className="divide-y rounded-lg border">
          {readiness.checks.map((check) => (
            <li key={check.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{check.label}</p>
                <p className="break-words text-xs text-muted-foreground">{check.detail}</p>
              </div>
              <div className="shrink-0">{checkStatusBadge(check.status, check.blocking)}</div>
            </li>
          ))}
        </ul>

        {readiness.mediaAssets.length > 0 && (
          <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold">
              <Lock className="size-3.5" aria-hidden="true" />
              Retenção de mídia ({readiness.mediaAssets.length})
            </p>
            <ul className="space-y-1 text-xs">
              {readiness.mediaAssets.map((asset) => (
                <li key={`${asset.fileId}:${asset.hash}`} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    [{asset.kind}] {asset.alternative} · <span className="text-muted-foreground">{asset.questionTitle}</span>
                  </span>
                  <Badge variant={asset.available ? "outline" : "destructive"}>
                    {!asset.available
                      ? (asset.issue ?? "Indisponível")
                      : asset.retainedByPublishedVersion
                        ? "Retido em versão publicada"
                        : "Verificado (SHA-256)"}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(readiness.exportWarnings?.length ?? 0) > 0 && (
          <div role="note" className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              Limitações de exportação detectadas ({readiness.exportWarnings!.length})
            </p>
            <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
              {readiness.exportWarnings!.map((w, idx) => (
                <li key={`${w.code}:${w.fileId ?? idx}`}>{w.message}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 2. Comparação de versões */}
      {activeDiff && (
        <section aria-labelledby="publish-diff-heading" className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="publish-diff-heading" className="flex items-center gap-2 text-base font-semibold">
                <GitCompare className="size-4 text-primary" aria-hidden="true" />
                Comparação de versões
              </h2>
              <p className="text-xs text-muted-foreground">
                Base: {activeDiff.baseLabel} → Alvo: {activeDiff.targetLabel}
              </p>
            </div>
            {readiness.versions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label htmlFor="compare-base-select" className="sr-only">Versão base</label>
                <select
                  id="compare-base-select"
                  aria-label="Selecionar versão publicada para inspeção e comparação"
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                  value={selectedVersionId ?? ""}
                  onChange={(e) => setSelectedVersionId(e.target.value || null)}
                >
                  {readiness.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} (rev. {v.sourceRevision})
                    </option>
                  ))}
                </select>
                <span aria-hidden="true">vs</span>
                <label htmlFor="compare-target-select" className="sr-only">Alvo da comparação</label>
                <select
                  id="compare-target-select"
                  aria-label="Comparar com"
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                  value={compareTarget}
                  onChange={(e) => setCompareTarget(e.target.value)}
                >
                  <option value="draft">Rascunho atual (rev. {readiness.revision})</option>
                  {readiness.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.versionNumber} (rev. {v.sourceRevision})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="outline">Adicionadas: {activeDiff.summary.addedCount}</Badge>
            <Badge variant="outline">Removidas: {activeDiff.summary.removedCount}</Badge>
            <Badge variant="outline">Alteradas: {activeDiff.summary.modifiedCount}</Badge>
            <Badge variant="outline">Reordenadas: {activeDiff.summary.reorderedCount}</Badge>
            <Badge variant="secondary">
              Pontuação: {formatUnits(activeDiff.totalUnitsBefore)} → {formatUnits(activeDiff.totalUnitsAfter)}
            </Badge>
          </div>

          {activeDiff.titleChanged && (
            <p className="rounded-md border bg-muted/20 px-3 py-2 text-xs">
              <strong>Título alterado:</strong> &ldquo;{activeDiff.titleChanged.before}&rdquo; → &ldquo;{activeDiff.titleChanged.after}&rdquo;
            </p>
          )}
          {activeDiff.instructionsChanged && (
            <p className="rounded-md border bg-muted/20 px-3 py-2 text-xs">
              <strong>Instruções atualizadas</strong> entre as revisões comparadas.
            </p>
          )}

          {activeDiff.items.length > 0 && (
            <ul className="divide-y rounded-lg border text-xs">
              {activeDiff.items.map((item) => (
                <li key={`${item.status}:${item.itemId}:${item.questionVersionId}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <span className="font-medium">{item.title}</span>{" "}
                    <span className="text-muted-foreground">({questionKindLabels[item.kind]})</span>
                    <span className="ml-2 text-muted-foreground">
                      {item.positionBefore !== null ? `#${item.positionBefore}` : "novo"} → {item.positionAfter !== null ? `#${item.positionAfter}` : "removido"}
                      {item.maxUnitsBefore !== item.maxUnitsAfter
                        ? ` · ${item.maxUnitsBefore !== null ? formatUnits(item.maxUnitsBefore) : "—"} → ${item.maxUnitsAfter !== null ? formatUnits(item.maxUnitsAfter) : "—"}`
                        : ""}
                    </span>
                  </div>
                  <Badge variant={item.status === "removed" ? "destructive" : item.status === "unchanged" ? "secondary" : "outline"}>
                    {diffStatusLabels[item.status]}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 3. Aprovação explícita e publicação */}
      <section aria-labelledby="publish-approval-heading" className="space-y-3 rounded-xl border bg-card p-4">
        <div>
          <h2 id="publish-approval-heading" className="text-base font-semibold">
            Aprovação explícita e publicação definitiva
          </h2>
          <p className="text-xs text-muted-foreground">
            Ao publicar, um snapshot imutável (versão {readiness.latestVersionNumber + 1}) será gravado no PostgreSQL e todos os anexos vinculados serão protegidos contra exclusão ou sobrescrita.
          </p>
        </div>

        <div className="space-y-1">
          <label htmlFor="publish-release-notes" className="text-xs font-medium">
            Notas da versão (opcional)
          </label>
          <Textarea
            id="publish-release-notes"
            rows={2}
            maxLength={1000}
            disabled={!readiness.ready || dirty || publishing}
            placeholder="Ex.: Versão final revisada com critérios de correção e imagens validadas."
            value={releaseNotes}
            onChange={(e) => setReleaseNotes(e.target.value)}
          />
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors duration-150 hover:bg-accent/40 motion-reduce:transition-none">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            disabled={!readiness.ready || dirty || publishing}
            checked={approved}
            onChange={(e) => setApproved(e.target.checked)}
          />
          <span>
            Confirmo que revisei o checklist, a comparação de versões e autorizo publicar a revisão {readiness.revision} como versão imutável.
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {readiness.alreadyPublishedCurrentRevision
              ? "Revisão atual já publicada. Salve uma nova revisão em Autoria para publicar novamente."
              : "A versão publicada nunca pode ser editada; futuras alterações geram uma nova versão."}
          </span>
          <Button
            type="button"
            disabled={!canPublish}
            aria-busy={publishing}
            onClick={() => { void handlePublish(); }}
          >
            <Send className="mr-1.5 size-4" aria-hidden="true" />
            {publishing ? "Publicando versão…" : `Publicar versão ${readiness.latestVersionNumber + 1}`}
          </Button>
        </div>
      </section>

      {/* 4. Histórico de versões imutáveis, prévia e exportação */}
      <section aria-labelledby="publish-history-heading" className="space-y-4 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="publish-history-heading" className="flex items-center gap-2 text-base font-semibold">
            <History className="size-4 text-primary" aria-hidden="true" />
            Versões publicadas e exportação ({readiness.versions.length})
          </h2>
        </div>

        {readiness.versions.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            Nenhuma versão publicada ainda. Conclua o checklist e aprove acima para gerar a primeira versão imutável.
          </p>
        ) : (
          <div className="space-y-4">
            <ul className="divide-y rounded-lg border">
              {readiness.versions.map((v) => {
                const active = v.id === selectedVersionId;
                return (
                  <li key={v.id} className={`flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between ${active ? "bg-accent/30" : ""}`}>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">Versão {v.versionNumber}</span>
                        <Badge variant="outline">Rev. {v.sourceRevision}</Badge>
                        <Badge variant="secondary">{formatUnits(v.totalUnits)}</Badge>
                        {v.mediaCount > 0 && (
                          <Badge variant="outline" className="gap-1">
                            <Lock className="size-3" aria-hidden="true" />
                            {v.mediaCount} anexo(s) retido(s)
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Publicada em {formatDateShort(v.createdAt)} · Hash {v.contentHash.slice(0, 14)}…
                        {v.releaseNotes ? ` · "${v.releaseNotes}"` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/provas/studio/aplicacoes?examId=${encodeURIComponent(examId)}&versionId=${encodeURIComponent(v.id)}`}>
                          Criar aplicação
                        </Link>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={active ? "default" : "outline"}
                        aria-pressed={active}
                        onClick={() => setSelectedVersionId(v.id)}
                      >
                        {active ? "Selecionada" : "Inspecionar / Exportar"}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Prévia e exportação da versão selecionada */}
            {detailLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : selectedDetail && (
              <div className="space-y-3 rounded-lg border bg-muted/15 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">
                      Prévia de exportação — Versão {selectedDetail.versionNumber}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {exportMode === "student"
                        ? "Modo Participante: gabarito, rubricas e explicações são estritamente omitidos."
                        : "Modo Gabarito do Autor: inclui respostas esperadas, rubricas e hash de integridade."}
                    </p>
                  </div>

                  <div role="group" aria-label="Modo de exportação" className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={exportMode === "student" ? "default" : "outline"}
                      aria-pressed={exportMode === "student"}
                      onClick={() => setExportMode("student")}
                    >
                      Caderno do participante
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={exportMode === "answer_key" ? "default" : "outline"}
                      aria-pressed={exportMode === "answer_key"}
                      onClick={() => setExportMode("answer_key")}
                    >
                      Gabarito do autor
                    </Button>
                  </div>
                </div>

                {(selectedDetail.exportWarnings?.length ?? 0) > 0 && (
                  <div role="note" aria-label="Limitações conhecidas de exportação" className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                    <p className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                      Avisos antes da exportação ({selectedDetail.exportWarnings!.length})
                    </p>
                    <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                      {selectedDetail.exportWarnings!.map((w, idx) => (
                        <li key={`${w.code}:${w.fileId ?? idx}`}>{w.message}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Prévia estruturada antes do download */}
                <div
                  aria-label="Prévia do conteúdo exportado"
                  className="max-h-72 space-y-2 overflow-y-auto rounded-md border bg-background p-3 text-xs"
                >
                  <div className="border-b pb-2">
                    <p className="font-semibold text-sm">{selectedDetail.title}</p>
                    <p className="text-muted-foreground">
                      v{selectedDetail.versionNumber} · {selectedDetail.questionCount} {selectedDetail.questionCount === 1 ? "questão" : "questões"} · {formatUnits(selectedDetail.totalUnits)} · Hash {selectedDetail.contentHash.slice(0, 16)}
                    </p>
                    {selectedDetail.instructions && <p className="mt-1">{selectedDetail.instructions}</p>}
                  </div>
                  <ol className="space-y-2">
                    {selectedDetail.items.map((item, idx) => (
                      <li key={item.id} className="space-y-1 border-b pb-2 last:border-b-0">
                        <p className="font-medium">
                          {idx + 1}. {item.question.prompt}{" "}
                          <span className="font-normal text-muted-foreground">
                            ({questionKindLabels[item.question.kind]} · {formatUnits(item.maxUnits)})
                          </span>
                        </p>
                        {exportMode === "answer_key" && item.authorQuestion && (
                          <p className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-800 dark:text-emerald-300">
                            Gabarito privado incluído na exportação ({item.authorQuestion.kind}).
                            {item.authorQuestion.correction.explanation ? ` Explicação: ${item.authorQuestion.correction.explanation}` : ""}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={exporting !== null}
                    aria-busy={exporting === `pdf:${exportMode}`}
                    onClick={() => { void handleExport("pdf"); }}
                  >
                    <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                    {exporting === `pdf:${exportMode}` ? "Gerando PDF…" : "Exportar PDF"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={exporting !== null}
                    aria-busy={exporting === `html:${exportMode}`}
                    onClick={() => { void handleExport("html"); }}
                  >
                    <FileText className="mr-1.5 size-3.5" aria-hidden="true" />
                    {exporting === `html:${exportMode}` ? "Gerando HTML…" : "Exportar HTML imprimível"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={exporting !== null}
                    aria-busy={exporting === `json:${exportMode}`}
                    onClick={() => { void handleExport("json"); }}
                  >
                    <FileCode2 className="mr-1.5 size-3.5" aria-hidden="true" />
                    {exporting === `json:${exportMode}` ? "Gerando JSON…" : "Exportar JSON"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
