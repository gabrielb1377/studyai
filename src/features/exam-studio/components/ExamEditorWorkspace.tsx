"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArrowDown, ArrowLeft, ArrowUp, Copy, Eye, GripVertical, Pencil, Plus, Save, ShieldCheck, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { useUpdateGuard } from "@/features/platform/UpdateSafety";
import type { ExamDraft, ExamItem, ExamPreview } from "../contracts";
import type { QuestionSummary } from "../authoring";
import { ExamStudioApiError, ExamStudioClient, runIdempotentIntent } from "../ExamStudioClient";
import { describeExamStudioError, difficultyLabels, formatDateShort, formatUnits, questionKindLabels } from "../labels";
import { ExamParticipantPreview } from "./ExamParticipantPreview";
import { ExamPublishWorkspace } from "./ExamPublishWorkspace";
import { QuestionBankWorkspace } from "./QuestionBankWorkspace";

export function ExamEditorWorkspace({
  examId,
  ownerId,
}: {
  examId: string;
  ownerId: string;
}) {
  const router = useRouter();
  const [serverDraft, setServerDraft] = useState<ExamDraft | null>(null);
  const [preview, setPreview] = useState<ExamPreview | null>(null);
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [items, setItems] = useState<ExamItem[]>([]);
  const [questionMeta, setQuestionMeta] = useState<Record<string, { title: string; discipline: string; kind?: string; difficulty?: string }>>({});

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const pendingIntents = useRef(new Map<string, string>());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveMove, setLiveMove] = useState("");
  const [activeTab, setActiveTab] = useState<"edit" | "preview" | "publish">("edit");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [conflictServer, setConflictServer] = useState<ExamDraft | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const dirty = useMemo(() => {
    if (!serverDraft) return false;
    return (
      title !== serverDraft.draft.title ||
      instructions !== serverDraft.draft.instructions ||
      JSON.stringify(items) !== JSON.stringify(serverDraft.draft.items)
    );
  }, [serverDraft, title, instructions, items]);

  useUpdateGuard(dirty, `exam-studio-${examId}`, "Exam Studio");

  const applyServerState = useCallback((draft: ExamDraft, previewData: ExamPreview | null) => {
    setServerDraft(draft);
    setTitle(draft.draft.title);
    setInstructions(draft.draft.instructions);
    setItems(draft.draft.items);
    setPreview(previewData);
  }, []);

  const loadExam = useCallback(async () => {
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [draft, previewData] = await Promise.all([
        ExamStudioClient.getExam(examId, op),
        ExamStudioClient.getExamPreview(examId, op),
      ]);
      op.assertCurrent();
      applyServerState(draft, previewData);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setLoading(false);
    }
  }, [examId, ownerId, applyServerState]);

  useEffect(() => {
    void loadExam();
  }, [loadExam]);

  const handleSave = async (overrideRevision?: number) => {
    if (!serverDraft || saving || serverDraft.archived) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sua sessão mudou. Recarregue a página antes de salvar.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    setConflictServer(null);
    try {
      const submitted = { title: title.trim(), instructions: instructions.trim(), items };
      const saved = await ExamStudioClient.saveExam(
        examId,
        {
          expectedRevision: overrideRevision ?? serverDraft.revision,
          ...submitted,
        },
        op,
      );
      op.assertCurrent();
      setServerDraft(saved);
      setTitle((current) => current === title ? saved.draft.title : current);
      setInstructions((current) => current === instructions ? saved.draft.instructions : current);
      setItems((current) => current === submitted.items ? saved.draft.items : current);
      setNotice(`Alterações salvas na revisão ${saved.revision}.`);
      try {
        const nextPreview = await ExamStudioClient.getExamPreview(examId, op);
        op.assertCurrent();
        setPreview(nextPreview);
      } catch {
        if (!op.signal.aborted) setPreview(null);
      }
    } catch (cause) {
      if (op.signal.aborted) return;
      if (cause instanceof ExamStudioApiError && cause.code === "REVISION_CONFLICT") {
        setError(describeExamStudioError(cause));
        const reloadOp = SessionOperationManager.start(ownerId);
        try {
          const latest = await ExamStudioClient.getExam(examId, reloadOp);
          setConflictServer(latest);
        } catch {
          // Mantém o estado local intacto mesmo se a leitura falhar
        } finally {
          reloadOp.release();
        }
      } else {
        setError(describeExamStudioError(cause));
      }
    } finally {
      op.release();
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!serverDraft || saving) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sessão alterada.");
      return;
    }
    setSaving(true);
    try {
      const copy = await runIdempotentIntent(pendingIntents.current, `duplicate:${examId}:${serverDraft.revision}`, (idempotencyKey) =>
        ExamStudioClient.duplicateExam(examId, { expectedRevision: serverDraft.revision, idempotencyKey }, op),
      );
      router.push(`/provas/studio/${copy.id}`);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!serverDraft || saving) return;
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      setError("Sessão alterada.");
      return;
    }
    setSaving(true);
    try {
      const archived = await ExamStudioClient.archiveExam(examId, { expectedRevision: serverDraft.revision }, op);
      setServerDraft(archived);
      setArchiveOpen(false);
      setNotice("Prova arquivada.");
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
      setSaving(false);
    }
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    setItems(next);
    setLiveMove(`Questão ${index + 1} movida para posição ${target + 1}.`);
  };

  const totalUnits = items.reduce((sum, item) => sum + item.maxUnits, 0);

  const summaryStats = useMemo(() => {
    const byKind = new Map<string, number>();
    const byDifficulty = new Map<string, number>();
    items.forEach((item) => {
      const previewMatch = preview?.items.find((p) => p.id === item.id);
      const meta = questionMeta[item.questionVersionId];
      const kind = previewMatch?.question.kind ?? meta?.kind;
      const difficulty = previewMatch?.question.difficulty ?? meta?.difficulty;
      if (kind) byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
      if (difficulty) byDifficulty.set(difficulty, (byDifficulty.get(difficulty) ?? 0) + 1);
    });
    return { byKind: [...byKind.entries()], byDifficulty: [...byDifficulty.entries()] };
  }, [items, preview, questionMeta]);

  const openPreviewTab = async () => {
    setActiveTab("preview");
    setPreview(null);
    let op: ReturnType<typeof SessionOperationManager.start>;
    try {
      op = SessionOperationManager.start(ownerId);
    } catch {
      return;
    }
    try {
      const fresh = await ExamStudioClient.getExamPreview(examId, op);
      setPreview(fresh);
    } catch (cause) {
      if (!op.signal.aborted) setError(describeExamStudioError(cause));
    } finally {
      op.release();
    }
  };

  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Carregando prova">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!serverDraft) {
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <p>{error ?? "Não foi possível abrir esta prova."}</p>
        <div className="flex gap-2">
          <Button asChild size="sm" variant="outline"><Link href="/provas/studio">Voltar para Provas</Link></Button>
          <Button type="button" size="sm" onClick={() => { void loadExam(); }}>Tentar novamente</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Barra superior */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="ghost">
            <Link href="/provas/studio">
              <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
              Provas
            </Link>
          </Button>
          <Badge variant={serverDraft.archived ? "secondary" : "outline"}>
            {serverDraft.archived ? "Arquivada" : `Revisão ${serverDraft.revision}`}
          </Badge>
          {dirty && <Badge variant="secondary">Alterações não salvas</Badge>}
          <span className="text-xs text-muted-foreground">Total: {formatUnits(totalUnits)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!serverDraft.archived && (
            <Button type="button" size="sm" disabled={saving || !title.trim()} onClick={() => { void handleSave(); }}>
              <Save className="mr-1.5 size-4" aria-hidden="true" />
              {saving ? "Salvando…" : "Salvar"}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => { void handleDuplicate(); }}>
            <Copy className="mr-1.5 size-4" aria-hidden="true" />
            Duplicar
          </Button>
          {!serverDraft.archived && (
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setArchiveOpen(true)}>
              <Archive className="mr-1.5 size-4" aria-hidden="true" />
              Arquivar
            </Button>
          )}
        </div>
      </div>

      {notice && <p role="status" aria-live="polite" className="rounded-lg border bg-accent/40 px-3 py-2 text-sm">{notice}</p>}
      <p role="status" aria-live="polite" className="sr-only">{liveMove}</p>
      {error && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      {conflictServer && (
        <div role="alert" className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-semibold">
            Conflito de revisão detectado (local: rev. {serverDraft.revision} · servidor: rev. {conflictServer.revision}).
          </p>
          <p className="text-xs text-muted-foreground">
            No servidor: título &ldquo;{conflictServer.draft.title}&rdquo;, {conflictServer.draft.items.length} questões, atualizado em {formatDateShort(conflictServer.updatedAt)}. Sua edição local foi preservada.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => { applyServerState(conflictServer, null); setConflictServer(null); setError(null); }}>
              Recarregar revisão do servidor
            </Button>
            <Button type="button" size="sm" onClick={() => { void handleSave(conflictServer.revision); }}>
              Reenviar minha edição sobre rev. {conflictServer.revision}
            </Button>
          </div>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          if (v === "preview") void openPreviewTab();
          else if (v === "publish") setActiveTab("publish");
          else setActiveTab("edit");
        }}
      >
        <TabsList className="flex h-auto flex-wrap">
          <TabsTrigger value="edit">
            <Pencil className="mr-1.5 size-3.5" aria-hidden="true" />
            Autoria
          </TabsTrigger>
          <TabsTrigger value="preview">
            <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
            Prévia do participante
          </TabsTrigger>
          <TabsTrigger value="publish">
            <ShieldCheck className="mr-1.5 size-3.5" aria-hidden="true" />
            Publicação e versões
          </TabsTrigger>
        </TabsList>

        <TabsContent value="edit" className="space-y-4 pt-2">
          <div className="grid gap-3 rounded-xl border bg-card p-4">
            <div className="space-y-1">
              <label htmlFor="exam-title" className="text-xs font-medium">Título da prova</label>
              <Input id="exam-title" maxLength={160} disabled={serverDraft.archived} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label htmlFor="exam-instructions" className="text-xs font-medium">Instruções</label>
              <Textarea id="exam-instructions" rows={3} maxLength={12_000} disabled={serverDraft.archived} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            </div>
          </div>

          {/* Resumo por tipo e dificuldade */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{items.length} {items.length === 1 ? "questão" : "questões"} · {formatUnits(totalUnits)}</span>
              {summaryStats.byKind.map(([k, count]) => (
                <Badge key={k} variant="outline">{questionKindLabels[k as keyof typeof questionKindLabels] ?? k}: {count}</Badge>
              ))}
              {summaryStats.byDifficulty.map(([d, count]) => (
                <Badge key={d} variant="secondary">{difficultyLabels[d as keyof typeof difficultyLabels] ?? d}: {count}</Badge>
              ))}
            </div>
            {!serverDraft.archived && (
              <Button type="button" size="sm" variant="outline" onClick={() => setPickerOpen(true)}>
                <Plus className="mr-1.5 size-4" aria-hidden="true" />
                Inserir do banco
              </Button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              Nenhuma questão vinculada ainda. Use &ldquo;Inserir do banco&rdquo; para adicionar questões aprovadas.
            </div>
          ) : (
            <ol className="divide-y rounded-xl border bg-card">
              {items.map((item, idx) => {
                const previewMatch = preview?.items.find((p) => p.id === item.id);
                const meta = questionMeta[item.questionVersionId];
                const label = meta?.title ?? previewMatch?.question.prompt.slice(0, 80) ?? `Versão ${item.questionVersionId.slice(0, 8)}`;
                return (
                  <li
                    key={item.id}
                    draggable={!serverDraft.archived}
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => { if (!serverDraft.archived) e.preventDefault(); }}
                    onDrop={() => {
                      if (dragIndex === null || dragIndex === idx || serverDraft.archived) return;
                      const next = [...items];
                      const [moved] = next.splice(dragIndex, 1);
                      next.splice(idx, 0, moved);
                      setItems(next);
                      setDragIndex(null);
                    }}
                    className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <GripVertical className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
                      <span className="w-6 shrink-0 text-xs font-semibold text-muted-foreground">{idx + 1}.</span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{label}</p>
                        <p className="text-xs text-muted-foreground">
                          {previewMatch ? questionKindLabels[previewMatch.question.kind] : meta?.kind ? questionKindLabels[meta.kind as keyof typeof questionKindLabels] : "Versão aprovada"} · {formatUnits(item.maxUnits)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        max={100000}
                        disabled={serverDraft.archived}
                        className="h-8 w-24"
                        aria-label={`Unidades da questão ${idx + 1}`}
                        value={item.maxUnits}
                        onChange={(e) => setItems(items.map((it, i) => (i === idx ? { ...it, maxUnits: Math.max(1, Number(e.target.value) || 1) } : it)))}
                      />
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={serverDraft.archived || idx === 0}
                        aria-label={`Mover questão ${idx + 1} para cima`}
                        onClick={() => moveItem(idx, -1)}
                      >
                        <ArrowUp className="size-3.5" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={serverDraft.archived || idx === items.length - 1}
                        aria-label={`Mover questão ${idx + 1} para baixo`}
                        onClick={() => moveItem(idx, 1)}
                      >
                        <ArrowDown className="size-3.5" aria-hidden="true" />
                      </Button>
                      {!serverDraft.archived && (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remover questão ${idx + 1} da prova`}
                          onClick={() => setItems(items.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
            <span>Pronto para congelar uma versão imutável, proteger anexos publicados e exportar?</span>
            <Button type="button" size="sm" variant="outline" onClick={() => setActiveTab("publish")}>
              <ShieldCheck className="mr-1.5 size-3.5" aria-hidden="true" />
              Abrir Publicação e versões
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="preview" className="pt-2">
          {preview ? (
            <ExamParticipantPreview preview={preview} ownerId={ownerId} />
          ) : (
            <p className="text-sm text-muted-foreground">Salve ou recarregue a prova para visualizar a prévia.</p>
          )}
        </TabsContent>

        <TabsContent value="publish" className="pt-2">
          <ExamPublishWorkspace
            examId={examId}
            ownerId={ownerId}
            dirty={dirty}
            onPublished={(published) => {
              setNotice(`Versão ${published.versionNumber} publicada de forma imutável.`);
            }}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-3xl max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Inserir questão do banco</DialogTitle>
            <DialogDescription>Selecione uma questão aprovada (ou aprove um rascunho) para adicionar à prova.</DialogDescription>
          </DialogHeader>
          <QuestionBankWorkspace
            ownerId={ownerId}
            onPickApproved={(summary: QuestionSummary, versionId: string) => {
              const newItem: ExamItem = {
                id: `item-${crypto.randomUUID().slice(0, 8)}`,
                questionVersionId: versionId,
                maxUnits: summary.maxUnits,
              };
              setQuestionMeta((prev) => ({
                ...prev,
                [versionId]: { title: summary.title, discipline: summary.discipline, kind: summary.kind, difficulty: summary.difficulty },
              }));
              setItems((prev) => [...prev, newItem]);
              setPickerOpen(false);
              setNotice(`Questão "${summary.title}" adicionada ao rascunho. Clique em Salvar para confirmar no servidor.`);
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Arquivar prova</DialogTitle>
            <DialogDescription>
              A prova &ldquo;{serverDraft.draft.title}&rdquo; será arquivada e deixará de aceitar edições.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setArchiveOpen(false)}>Cancelar</Button>
            <Button type="button" variant="destructive" disabled={saving} onClick={() => { void handleArchive(); }}>
              Confirmar arquivamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
