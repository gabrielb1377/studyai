"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Archive, Copy, FileText, FolderOpen, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { ExamSummary, Page } from "../contracts";
import { ExamStudioClient, runIdempotentIntent } from "../ExamStudioClient";
import { describeExamStudioError, formatDateShort } from "../labels";

export function ExamListWorkspace({ ownerId }: { ownerId: string }) {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [reloadTick, setReloadTick] = useState(0);
  const [data, setData] = useState<Page<ExamSummary> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const pendingIntents = useRef(new Map<string, string>());

  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newInstructions, setNewInstructions] = useState("");
  const [createKey, setCreateKey] = useState(() => crypto.randomUUID());
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [archiveTarget, setArchiveTarget] = useState<ExamSummary | null>(null);

  useEffect(() => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try { op = SessionOperationManager.start(ownerId); } catch { return; }
    let active = true;
    setLoading(true);
    setError(null);
    void ExamStudioClient.listExams({ page, limit: 20, archived, search: appliedSearch || undefined }, op)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((cause) => {
        if (active && !op.signal.aborted) {
          setError(describeExamStudioError(cause));
          setData(null);
        }
      })
      .finally(() => {
        op.release();
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [ownerId, page, archived, appliedSearch, reloadTick]);

  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(search);
  };

  const openCreate = () => {
    setCreateError(null);
    setCreateKey(crypto.randomUUID());
    setCreateOpen(true);
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim() || creating) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setCreateError("Sessão alterada. Atualize a página.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await ExamStudioClient.createExam(
        { idempotencyKey: createKey, draft: { title: newTitle.trim(), instructions: newInstructions.trim(), items: [] } },
        op,
      );
      setCreateOpen(false);
      setNewTitle("");
      setNewInstructions("");
      setNotice(`Prova "${created.draft.title}" criada (revisão ${created.revision}).`);
      setArchived(false);
      setPage(1);
      setReloadTick((v) => v + 1);
    } catch (cause) {
      if (!op.signal.aborted) setCreateError(describeExamStudioError(cause));
    } finally {
      op.release();
      setCreating(false);
    }
  };

  const handleDuplicate = async (exam: ExamSummary) => {
    if (busyId) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sessão alterada.");
      return;
    }
    setBusyId(exam.id);
    setError(null);
    setNotice(null);
    try {
      const copy = await runIdempotentIntent(pendingIntents.current, `duplicate:${exam.id}:${exam.revision}`, (idempotencyKey) =>
        ExamStudioClient.duplicateExam(exam.id, { expectedRevision: exam.revision, idempotencyKey }, op),
      );
      setNotice(`Cópia "${copy.draft.title}" criada (revisão ${copy.revision}).`);
      setArchived(false);
      setReloadTick((v) => v + 1);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setBusyId(null);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget || busyId) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sessão alterada.");
      return;
    }
    setBusyId(archiveTarget.id);
    setError(null);
    setNotice(null);
    try {
      await ExamStudioClient.archiveExam(archiveTarget.id, { expectedRevision: archiveTarget.revision }, op);
      setNotice(`Prova "${archiveTarget.title}" arquivada.`);
      setArchiveTarget(null);
      setReloadTick((v) => v + 1);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleSearch} className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[12rem] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label="Buscar provas por título"
              placeholder="Buscar provas por título…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <Button type="submit" variant="outline" size="sm">Buscar</Button>
          <div role="group" aria-label="Filtro de estado" className="flex items-center gap-1 rounded-lg border p-0.5">
            <Button type="button" size="sm" variant={!archived ? "secondary" : "ghost"} onClick={() => { setPage(1); setArchived(false); }}>
              Ativas
            </Button>
            <Button type="button" size="sm" variant={archived ? "secondary" : "ghost"} onClick={() => { setPage(1); setArchived(true); }}>
              Arquivadas
            </Button>
          </div>
        </form>

        <Button type="button" size="sm" onClick={openCreate}>
          <Plus className="mr-1.5 size-4" aria-hidden="true" />
          Nova prova
        </Button>
      </div>

      {notice && <p role="status" aria-live="polite" className="rounded-lg border bg-accent/40 px-3 py-2 text-sm text-foreground">{notice}</p>}
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => setReloadTick((v) => v + 1)}>Tentar novamente</Button>
        </div>
      )}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Carregando provas">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={archived ? "Nenhuma prova arquivada" : "Nenhuma prova criada"}
          description={archived ? "As provas arquivadas aparecem aqui mantendo versões anteriores intactas." : "Crie seu primeiro rascunho de prova ou acesse o Banco de Questões."}
        >
          {!archived && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={openCreate}>
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                Nova prova
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/provas/studio/questoes">Abrir Banco de Questões</Link>
              </Button>
            </div>
          )}
        </EmptyState>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {data.items.map((exam) => (
            <div key={exam.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/provas/studio/${exam.id}`} className="font-medium hover:underline">
                    {exam.title}
                  </Link>
                  <Badge variant={exam.archived ? "secondary" : "outline"}>
                    {exam.archived ? "Arquivada" : `Rascunho · rev. ${exam.revision}`}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {exam.itemCount} {exam.itemCount === 1 ? "questão" : "questões"} · Atualizada em {formatDateShort(exam.updatedAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/provas/studio/${exam.id}`}>
                    <FolderOpen className="mr-1.5 size-3.5" aria-hidden="true" />
                    Abrir
                  </Link>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busyId === exam.id}
                  onClick={() => { void handleDuplicate(exam); }}
                >
                  <Copy className="mr-1.5 size-3.5" aria-hidden="true" />
                  Duplicar
                </Button>
                {!exam.archived && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busyId === exam.id}
                    onClick={() => setArchiveTarget(exam)}
                  >
                    <Archive className="mr-1.5 size-3.5" aria-hidden="true" />
                    Arquivar
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {data && (page > 1 || data.hasMore) && (
        <div className="flex items-center justify-between pt-2">
          <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Anterior
          </Button>
          <span className="text-xs text-muted-foreground">Página {data.page}</span>
          <Button type="button" size="sm" variant="outline" disabled={!data.hasMore} onClick={() => setPage((p) => p + 1)}>
            Próxima
          </Button>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova prova</DialogTitle>
            <DialogDescription>Crie um rascunho no servidor para organizar questões, pontos e prévia.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="new-exam-title" className="text-sm font-medium">Título da prova</label>
              <Input
                id="new-exam-title"
                required
                maxLength={160}
                placeholder="Ex.: Simulado de Álgebra Linear"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-exam-instructions" className="text-sm font-medium">Instruções aos participantes</label>
              <Textarea
                id="new-exam-instructions"
                rows={3}
                maxLength={12_000}
                placeholder="Orientações gerais, tempo sugerido ou regras…"
                value={newInstructions}
                onChange={(e) => setNewInstructions(e.target.value)}
              />
            </div>
            {createError && <p role="alert" className="text-sm text-destructive">{createError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={creating || !newTitle.trim()}>
                {creating ? "Criando…" : "Criar prova"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(archiveTarget)} onOpenChange={(open) => { if (!open) setArchiveTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Arquivar prova</DialogTitle>
            <DialogDescription>
              A prova &ldquo;{archiveTarget?.title}&rdquo; será movida para Arquivadas e não aceitará novas edições. Versões referenciadas permanecem preservadas.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setArchiveTarget(null)}>Cancelar</Button>
            <Button type="button" variant="destructive" disabled={Boolean(busyId)} onClick={() => { void confirmArchive(); }}>
              Confirmar arquivamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
