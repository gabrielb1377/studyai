"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, BookOpen, CheckCircle, Copy, Pencil, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { Difficulty, Page, QuestionKind } from "../contracts";
import { difficulties, questionKinds } from "../contracts";
import type { QuestionDraft, QuestionInput, QuestionSummary } from "../authoring";
import { ExamStudioApiError, ExamStudioClient, runIdempotentIntent } from "../ExamStudioClient";
import { describeExamStudioError, difficultyLabels, examStyleLabels, formatDateShort, formatUnits, questionKindLabels } from "../labels";
import { QuestionEditorForm } from "./QuestionEditorForm";

const selectCls = "h-9 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function QuestionBankWorkspace({
  ownerId,
  onPickApproved,
}: {
  ownerId: string;
  onPickApproved?: (summary: QuestionSummary, versionId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [discipline, setDiscipline] = useState("");
  const [appliedDiscipline, setAppliedDiscipline] = useState("");
  const [topic, setTopic] = useState("");
  const [appliedTopic, setAppliedTopic] = useState("");
  const [kind, setKind] = useState<QuestionKind | "">("");
  const [difficulty, setDifficulty] = useState<Difficulty | "">("");
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [reloadTick, setReloadTick] = useState(0);

  const [data, setData] = useState<Page<QuestionSummary> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const pendingIntents = useRef(new Map<string, string>());

  const [mode, setMode] = useState<"list" | "create" | "edit">("list");
  const [editing, setEditing] = useState<QuestionDraft | null>(null);
  const [createKey, setCreateKey] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflictServer, setConflictServer] = useState<QuestionDraft | null>(null);
  const [pendingInput, setPendingInput] = useState<QuestionInput | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<QuestionSummary | null>(null);

  useEffect(() => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try { op = SessionOperationManager.start(ownerId); } catch { return; }
    let active = true;
    setLoading(true);
    setError(null);
    void ExamStudioClient.listQuestions(
      {
        page, limit: 20, archived,
        search: appliedSearch || undefined,
        discipline: appliedDiscipline || undefined,
        topic: appliedTopic || undefined,
        kind: kind || undefined,
        difficulty: difficulty || undefined,
      },
      op,
    )
      .then((res) => { if (active) setData(res); })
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
  }, [ownerId, page, archived, appliedSearch, appliedDiscipline, appliedTopic, kind, difficulty, reloadTick]);

  const applyFilters = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(search);
    setAppliedDiscipline(discipline);
    setAppliedTopic(topic);
  };

  const openEdit = async (summary: QuestionSummary) => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sessão alterada.");
      return;
    }
    setBusyId(summary.id);
    setError(null);
    setFormError(null);
    setConflictServer(null);
    try {
      const full = await ExamStudioClient.getQuestion(summary.id, op);
      setEditing(full);
      setMode("edit");
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setBusyId(null);
    }
  };

  const handleSave = async (input: QuestionInput) => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setFormError("Sessão alterada.");
      return;
    }
    setSaving(true);
    setFormError(null);
    setConflictServer(null);
    try {
      if (mode === "create") {
        const created = await ExamStudioClient.createQuestion({ idempotencyKey: createKey, draft: input }, op);
        setNotice(`Questão "${created.draft.title}" criada (revisão ${created.revision}).`);
        setMode("list");
        setReloadTick((v) => v + 1);
      } else if (editing) {
        const saved = await ExamStudioClient.saveQuestion(editing.id, { ...input, expectedRevision: editing.revision }, op);
        setEditing(saved);
        setNotice(`Questão "${saved.draft.title}" salva na revisão ${saved.revision}.`);
        setMode("list");
        setReloadTick((v) => v + 1);
      }
    } catch (cause) {
      if (op.signal.aborted) return;
      if (cause instanceof ExamStudioApiError && cause.code === "REVISION_CONFLICT" && editing) {
        setPendingInput(input);
        setFormError(describeExamStudioError(cause));
        const reloadOp = SessionOperationManager.start(ownerId);
        try {
          const latest = await ExamStudioClient.getQuestion(editing.id, reloadOp);
          setConflictServer(latest);
        } catch {
          // Mantém o aviso mesmo se a leitura falhar
        } finally {
          reloadOp.release();
        }
      } else {
        setFormError(describeExamStudioError(cause));
      }
    } finally {
      op.release();
      setSaving(false);
    }
  };

  const handleApprove = async (summary: QuestionSummary) => {
    if (busyId) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sessão alterada.");
      return;
    }
    setBusyId(summary.id);
    setError(null);
    setNotice(null);
    try {
      const version = await runIdempotentIntent(pendingIntents.current, `approve:${summary.id}:${summary.revision}`, (idempotencyKey) =>
        ExamStudioClient.approveQuestionVersion(summary.id, { expectedRevision: summary.revision, idempotencyKey }, op),
      );
      setNotice(`Questão "${summary.title}" aprovada (versão ${version.id.slice(0, 8)}).`);
      setReloadTick((v) => v + 1);
      if (onPickApproved) onPickApproved(summary, version.id);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setBusyId(null);
    }
  };

  const handleDuplicate = async (summary: QuestionSummary) => {
    if (busyId) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sessão alterada.");
      return;
    }
    setBusyId(summary.id);
    setError(null);
    setNotice(null);
    try {
      const copy = await runIdempotentIntent(pendingIntents.current, `duplicate:${summary.id}:${summary.revision}`, (idempotencyKey) =>
        ExamStudioClient.duplicateQuestion(summary.id, { expectedRevision: summary.revision, idempotencyKey }, op),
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
      await ExamStudioClient.archiveQuestion(archiveTarget.id, { expectedRevision: archiveTarget.revision }, op);
      setNotice(`Questão "${archiveTarget.title}" arquivada.`);
      setArchiveTarget(null);
      setReloadTick((v) => v + 1);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setBusyId(null);
    }
  };

  if (mode === "create" || (mode === "edit" && editing)) {
    return (
      <div className="space-y-3">
        {conflictServer && (
          <div role="alert" className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
            <p className="font-medium">
              Conflito de revisão: o servidor está na revisão {conflictServer.revision} (título atual: &ldquo;{conflictServer.draft.title}&rdquo;).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(conflictServer); setConflictServer(null); setFormError(null); }}>
                Carregar revisão do servidor
              </Button>
              {pendingInput && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const updated = { ...editing!, revision: conflictServer.revision };
                    setEditing(updated);
                    void handleSave(pendingInput);
                  }}
                >
                  Reenviar minha edição sobre rev. {conflictServer.revision}
                </Button>
              )}
            </div>
          </div>
        )}
        <QuestionEditorForm
          key={mode === "create" ? createKey : `${editing?.id}:${editing?.revision}`}
          ownerId={ownerId}
          initialValue={mode === "edit" ? editing?.draft : undefined}
          isEditing={mode === "edit"}
          archived={mode === "edit" ? editing?.archived : false}
          saving={saving}
          error={formError}
          onCancel={() => { setMode("list"); setEditing(null); setFormError(null); setConflictServer(null); }}
          onSave={(input) => { void handleSave(input); }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form onSubmit={applyFilters} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden="true" />
          <Input aria-label="Buscar questões por título" placeholder="Buscar questões por título…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-8" />
        </div>
        <Input aria-label="Filtrar por disciplina" placeholder="Disciplina…" value={discipline} onChange={(e) => setDiscipline(e.target.value)} />
        <Input aria-label="Filtrar por tema" placeholder="Tema…" value={topic} onChange={(e) => setTopic(e.target.value)} />
        <select aria-label="Filtrar por formato" className={selectCls} value={kind} onChange={(e) => { setPage(1); setKind(e.target.value as QuestionKind | ""); }}>
          <option value="">Todos os formatos</option>
          {questionKinds.map((k) => <option key={k} value={k}>{questionKindLabels[k]}</option>)}
        </select>
        <select aria-label="Filtrar por dificuldade" className={selectCls} value={difficulty} onChange={(e) => { setPage(1); setDifficulty(e.target.value as Difficulty | ""); }}>
          <option value="">Todas dificuldades</option>
          {difficulties.map((d) => <option key={d} value={d}>{difficultyLabels[d]}</option>)}
        </select>
        <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 lg:col-span-6">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" variant="outline">Aplicar filtros</Button>
            <div role="group" aria-label="Estado das questões" className="flex items-center gap-1 rounded-lg border p-0.5">
              <Button type="button" size="sm" variant={!archived ? "secondary" : "ghost"} onClick={() => { setPage(1); setArchived(false); }}>Ativas</Button>
              <Button type="button" size="sm" variant={archived ? "secondary" : "ghost"} onClick={() => { setPage(1); setArchived(true); }}>Arquivadas</Button>
            </div>
          </div>
          <Button type="button" size="sm" onClick={() => { setCreateKey(crypto.randomUUID()); setFormError(null); setMode("create"); }}>
            <Plus className="mr-1.5 size-4" aria-hidden="true" />
            Nova questão
          </Button>
        </div>
      </form>

      {notice && <p role="status" aria-live="polite" className="rounded-lg border bg-accent/40 px-3 py-2 text-sm">{notice}</p>}
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => setReloadTick((v) => v + 1)}>Tentar novamente</Button>
        </div>
      )}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Carregando banco de questões">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={archived ? "Nenhuma questão arquivada" : "Nenhuma questão encontrada"}
          description="Crie questões nos 10 formatos suportados e aprove uma versão para utilizá-las nas provas."
        >
          {!archived && (
            <Button type="button" size="sm" onClick={() => { setCreateKey(crypto.randomUUID()); setMode("create"); }}>
              <Plus className="mr-1.5 size-4" aria-hidden="true" />
              Nova questão
            </Button>
          )}
        </EmptyState>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {data.items.map((item) => (
            <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.title}</span>
                  <Badge variant="outline">{questionKindLabels[item.kind]}</Badge>
                  <Badge variant={item.latestVersionId ? "secondary" : "outline"}>
                    {item.latestVersionId ? "Aprovada" : `Rascunho · rev. ${item.revision}`}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {item.discipline} · {difficultyLabels[item.difficulty]} · {examStyleLabels[item.style]} · {formatUnits(item.maxUnits)} · {formatDateShort(item.updatedAt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {onPickApproved && item.latestVersionId && !item.archived && (
                  <Button type="button" size="sm" onClick={() => onPickApproved(item, item.latestVersionId!)}>
                    Inserir na prova
                  </Button>
                )}
                {!item.archived && (
                  <Button type="button" size="sm" variant="outline" disabled={busyId === item.id} onClick={() => { void handleApprove(item); }}>
                    <CheckCircle className="mr-1 size-3.5" aria-hidden="true" />
                    Aprovar
                  </Button>
                )}
                <Button type="button" size="sm" variant="outline" disabled={busyId === item.id} onClick={() => { void openEdit(item); }}>
                  <Pencil className="mr-1 size-3.5" aria-hidden="true" />
                  Editar
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={busyId === item.id} onClick={() => { void handleDuplicate(item); }}>
                  <Copy className="mr-1 size-3.5" aria-hidden="true" />
                  Duplicar
                </Button>
                {!item.archived && (
                  <Button type="button" size="sm" variant="ghost" disabled={busyId === item.id} onClick={() => setArchiveTarget(item)}>
                    <Archive className="mr-1 size-3.5" aria-hidden="true" />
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
          <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Anterior</Button>
          <span className="text-xs text-muted-foreground">Página {data.page}</span>
          <Button type="button" size="sm" variant="outline" disabled={!data.hasMore} onClick={() => setPage((p) => p + 1)}>Próxima</Button>
        </div>
      )}

      <Dialog open={Boolean(archiveTarget)} onOpenChange={(open) => { if (!open) setArchiveTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Arquivar questão</DialogTitle>
            <DialogDescription>
              A questão &ldquo;{archiveTarget?.title}&rdquo; será arquivada. Versões já aprovadas e usadas em provas continuam preservadas.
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
