"use client";

import { CompareMaterials } from "@/features/study/CompareMaterials";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, FolderInput, Grid2X2, List, Rows3, Search, SlidersHorizontal, Star, Tags, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PullToRefresh } from "@/components/PullToRefresh";
import { useAuth } from "@/features/account/AuthProvider";
import { SessionChangedError, SessionOperationManager } from "@/features/account/SessionOperationManager";
import { currentDatabaseGeneration } from "@/lib/storage/Database";
import { disciplineKey } from "@/features/tutor/services/DisciplineContext";
import { useMaterials } from "@/hooks/useMaterials";
import { useExtraction } from "@/features/extraction/useExtraction";
import type { MaterialFilter } from "@/types/material";
import { LibraryEmptyState, LibraryErrorState, LibraryLoading, LibraryNoResults } from "./LibraryStates";
import { MaterialCard } from "./MaterialCard";
import { filterMaterials, materialFilters } from "./material-utils";
import { OrganizationService, type MaterialDestination } from "@/features/organization/OrganizationService";
import { MaterialService } from "@/services/material-service";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useKnowledgeGraphs } from "@/features/semantic/useKnowledgeGraphs";
import { cn } from "@/lib/utils";
import { useStudyEngine } from "@/features/study/hooks/useStudyEngine";
import { useFlashcards } from "@/features/flashcards/useFlashcards";
import { useQuiz } from "@/features/quiz/useQuiz";
import { isProcessingImportedMaterial, recoverInterruptedImports } from "@/features/import/material-import-recovery";
import { useSummaries } from "@/features/summaries/hooks/useSummaries";
import { useSlidingIndicator } from "@/hooks/useSlidingIndicator";

export type LibraryView = "grid" | "list" | "compact";
type SmartFilter = "none" | "most-studied" | "least-studied" | "never-reviewed" | "today" | "recent" | "ocr" | "pending-review" | "transcription" | "no-summary" | "no-quiz" | "no-flashcards";

const libraryViews = [
  { value: "grid", label: "Grade", icon: Grid2X2 },
  { value: "list", label: "Lista", icon: List },
  { value: "compact", label: "Compacta", icon: Rows3 },
] as const;

export function LibraryBrowser() {
  const auth = useAuth();
  const session = SessionOperationManager.current();
  if (auth.isLoading || session.suspended) return <LibraryLoading />;
  return <LibraryContent key={session.generation} />;
}

function LibraryContent() {
  const { materials, isLoading, error, refresh } = useMaterials();
  const { records: extractedContents } = useExtraction();
  const { graphs: knowledgeGraphs } = useKnowledgeGraphs();
  const { records: studies } = useStudyEngine();
  const { cards: flashcards } = useFlashcards();
  const { questions: quizQuestions } = useQuiz();
  const { summaries } = useSummaries();
  const hasProcessingMaterials = materials.some(isProcessingImportedMaterial);
  useEffect(() => {
    if (!hasProcessingMaterials) return;
    let checking = false;
    let active = true;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        await recoverInterruptedImports();
      } finally {
        if (active) await refresh();
        checking = false;
      }
    };
    const checkInBackground = () => { void check().catch(() => undefined); };
    checkInBackground();
    const interval = window.setInterval(checkInBackground, 2_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [hasProcessingMaterials, refresh]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MaterialFilter>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const pillIndicator = useSlidingIndicator<HTMLDivElement>("[aria-pressed='true']", `${filter}:${filtersOpen}`);
  const [discipline, setDiscipline] = useState("");
  const disciplines = useMemo(() => {
    const options = new Map<string, string>();
    for (const material of materials) {
      const key = disciplineKey(material);
      if (key) options.set(key, [material.subject, material.course, material.semester]
        .map((part) => part?.trim()).filter(Boolean).join(" · "));
    }
    return [...options].sort(([, a], [, b]) => a.localeCompare(b, "pt-BR"));
  }, [materials]);
  const activeDiscipline = disciplines.some(([key]) => key === discipline) ? discipline : "";
  const searchRef = useRef<HTMLInputElement>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [moveIds, setMoveIds] = useState<string[]>([]);
  const [deleteIds, setDeleteIds] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const [isTagging, setIsTagging] = useState(false);
  const deletingRef = useRef(false);
  const movingRef = useRef(false);
  const taggingRef = useRef(false);
  const [isTagsOpen, setIsTagsOpen] = useState(false);
  const [tagText, setTagText] = useState("");
  const [view, setView] = useState<LibraryView>("grid");
  const [smartFilter, setSmartFilter] = useState<SmartFilter>("none");
  const [destination, setDestination] = useState<MaterialDestination>({ course: "", semester: "", subject: "", topic: "" });
  const results = useMemo(() => {
    const base = filterMaterials(materials, query, filter)
      .filter((material) => !activeDiscipline || disciplineKey(material) === activeDiscipline);
    const score = (materialId: string) => studies.find((study) => study.studyId === materials.find((item) => item.id === materialId)?.studyId)?.progress ?? 0;
    if (smartFilter === "most-studied") return [...base].sort((left, right) => score(right.id) - score(left.id)).slice(0, Math.max(1, Math.ceil(base.length / 3)));
    if (smartFilter === "least-studied") return [...base].sort((left, right) => score(left.id) - score(right.id)).slice(0, Math.max(1, Math.ceil(base.length / 3)));
    if (smartFilter === "never-reviewed") return base.filter((material) => !flashcards.some((card) => card.studyId === material.studyId && card.correctAnswers + card.wrongAnswers > 0) && !quizQuestions.some((question) => question.studyId === material.studyId));
    if (smartFilter === "today") return base.filter((material) => new Date(material.importedAt).toDateString() === new Date().toDateString());
    if (smartFilter === "recent") return base.filter((material) => Date.now() - new Date(material.updatedAt).getTime() <= 7 * 86_400_000).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    if (smartFilter === "ocr") return base.filter((material) => extractedContents.some((content) => content.fileId === material.fileId && content.metadata.ocrPerformed));
    if (smartFilter === "pending-review") return base.filter((material) => extractedContents.some((content) => content.fileId === material.fileId && content.pages?.some((page) => page.status === "review" || page.status === "error")));
    if (smartFilter === "transcription") return base.filter((material) => extractedContents.some((content) => content.fileId === material.fileId && content.metadata.transcriptionPerformed));
    if (smartFilter === "no-summary") return base.filter((material) => !summaries.some((summary) => summary.studyId === material.studyId));
    if (smartFilter === "no-quiz") return base.filter((material) => !quizQuestions.some((question) => question.studyId === material.studyId));
    if (smartFilter === "no-flashcards") return base.filter((material) => !flashcards.some((card) => card.studyId === material.studyId));
    return base;
  }, [activeDiscipline, extractedContents, filter, flashcards, materials, query, quizQuestions, smartFilter, studies, summaries]);

  useEffect(() => {
    const stored = localStorage.getItem("studyai:library-view") as LibraryView | null;
    if (stored && libraryViews.some((item) => item.value === stored)) setView(stored);
  }, []);

  const selectView = (next: LibraryView) => {
    setView(next);
    localStorage.setItem("studyai:library-view", next);
  };

  if (isLoading) return <LibraryLoading />;

  if (error) return <LibraryErrorState onRetry={() => void refresh({ clear: true })} />;

  // Ordem padrão: último acesso ao tema; sem acesso registrado, data de atualização.
  const orderedMaterials = (() => {
    if (smartFilter !== "none") return results;
    const accessed = new Map(studies.map((study) => [study.studyId, study.lastAccessedAt]));
    const key = (material: (typeof results)[number]) => accessed.get(material.studyId ?? "") ?? material.updatedAt;
    return [...results].sort((left, right) => key(right).localeCompare(key(left)));
  })();
  const activeFilterCount = Number(filter !== "all") + Number(Boolean(activeDiscipline)) + Number(smartFilter !== "none");
  const hasFilters = activeFilterCount > 0;

  function clearFilters() {
    setQuery("");
    setFilter("all");
    setDiscipline("");
    setSmartFilter("none");
    searchRef.current?.focus();
  }

  const toggleSelected = (id: string, selected: boolean) => setSelectedIds((current) => {
    const next = new Set(current);
    if (selected) next.add(id); else next.delete(id);
    return next;
  });
  const openMove = (ids: string[]) => {
    const first = materials.find((material) => material.id === ids[0]);
    setDestination({ course: first?.course ?? "", semester: first?.semester ?? "", subject: first?.subject ?? "", topic: first?.topic ?? "" });
    setMoveIds(ids);
  };
  const moveSelected = async () => {
    if (movingRef.current || moveIds.length === 0) return;
    const session = SessionOperationManager.current();
    if (session.suspended || !session.userId) return;
    movingRef.current = true;
    setIsMoving(true);
    try {
      const ids = [...moveIds];
      for (const id of ids) {
        const current = SessionOperationManager.current();
        if (current.suspended || current.userId !== session.userId || current.generation !== session.generation) return;
        await OrganizationService.move(id, destination);
      }
      await refresh();
      setMoveIds([]);
      setSelectedIds(new Set());
    } finally {
      movingRef.current = false;
      setIsMoving(false);
    }
  };
  const deleteSelected = async () => {
    if (deletingRef.current || deleteIds.length === 0) return;
    const capturedSession = SessionOperationManager.current();
    const capturedDbGen = currentDatabaseGeneration();
    if (capturedSession.suspended || !capturedSession.userId) {
      setDeleteError("Sessão indisponível no momento. Aguarde a estabilização da conta e tente novamente.");
      return;
    }

    const expected = { userId: capturedSession.userId, generation: capturedSession.generation };
    const isSessionStillCurrent = () => {
      const current = SessionOperationManager.current();
      return (
        !current.suspended &&
        current.userId === expected.userId &&
        current.generation === expected.generation &&
        currentDatabaseGeneration() === capturedDbGen
      );
    };

    deletingRef.current = true;
    setIsDeleting(true);
    setDeleteError(null);

    const ids = [...deleteIds];
    const removedIds: string[] = [];
    const failedIds: string[] = [];
    let sessionInterrupted = false;

    try {
      for (const id of ids) {
        if (!isSessionStillCurrent()) {
          sessionInterrupted = true;
          failedIds.push(id);
          continue;
        }
        try {
          await OrganizationService.remove(id, expected);
          removedIds.push(id);
        } catch (cause) {
          if (cause instanceof SessionChangedError || !isSessionStillCurrent()) {
            sessionInterrupted = true;
          }
          failedIds.push(id);
        }
      }

      if (!isSessionStillCurrent()) {
        setDeleteIds([]);
        setSelectedIds(new Set());
        setDeleteError(null);
        return;
      }

      await refresh();

      if (removedIds.length > 0) {
        setSelectedIds((current) => {
          const next = new Set(current);
          for (const id of removedIds) next.delete(id);
          return next;
        });
      }

      if (failedIds.length === 0) {
        setDeleteIds([]);
        setDeleteError(null);
      } else {
        setDeleteIds(failedIds);
        setDeleteError(
          sessionInterrupted
            ? "A sessão mudou durante a exclusão. Os itens restantes foram preservados sem alteração na outra conta."
            : removedIds.length > 0
              ? `${removedIds.length} material(is) excluído(s), mas ${failedIds.length} não pôde(puderam) ser removido(s) e foi(foram) preservado(s).`
              : `Não foi possível excluir ${failedIds.length} material(is). Os dados foram preservados.`,
        );
      }
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
  };
  const favoriteSelected = async () => {
    for (const id of selectedIds) await MaterialService.update(id, { isFavorite: true });
    setSelectedIds(new Set()); await refresh();
  };
  const tagSelected = async () => {
    if (taggingRef.current) return;
    const session = SessionOperationManager.current();
    if (session.suspended || !session.userId) return;
    taggingRef.current = true;
    setIsTagging(true);
    try {
      const tags = tagText.split(",").map((tag) => tag.trim()).filter(Boolean);
      const ids = [...selectedIds];
      for (const id of ids) {
        const current = SessionOperationManager.current();
        if (current.suspended || current.userId !== session.userId || current.generation !== session.generation) return;
        const material = materials.find((item) => item.id === id);
        await MaterialService.update(id, { tags: Array.from(new Set([...(material?.tags ?? []), ...tags])) });
      }
      await refresh();
      setTagText("");
      setIsTagsOpen(false);
      setSelectedIds(new Set());
    } finally {
      taggingRef.current = false;
      setIsTagging(false);
    }
  };

  return (
    <div className="space-y-4">
      <PullToRefresh onRefresh={refresh} />
      <div className="grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div role="search" aria-label="Pesquisa de materiais" className="relative w-full max-w-2xl">
          <Search
            className="pointer-events-none absolute left-3.5 top-3.5 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={searchRef}
            aria-label="Pesquisar material"
            placeholder="Título, disciplina, tema ou tag"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-11 bg-card pl-10 pr-12 shadow-none"
          />
          {query && (
            <Button
              size="icon"
              variant="ghost"
              className="absolute right-0.5 top-0.5 size-10"
              aria-label="Limpar pesquisa"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 md:hidden"
            aria-expanded={filtersOpen}
            aria-controls="library-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal aria-hidden="true" />
            Filtros{activeFilterCount > 0 && ` (${activeFilterCount} ativos)`}
            <ChevronDown aria-hidden="true" className={cn("size-4", filtersOpen && "rotate-180")} />
          </Button>
          <div role="group" aria-label="Visualização da biblioteca" className="flex w-fit items-center rounded-xl bg-muted p-1">
            {libraryViews.map(({ value, label, icon: Icon }) => (
              <Button key={value} type="button" size="sm" variant="ghost" aria-label={`Visualização ${label}`} aria-pressed={view === value} onClick={() => selectView(value)} className={cn("h-10 px-3 text-muted-foreground", view === value && "bg-card text-primary shadow-sm")}>
                <Icon className="size-4" /><span className="hidden sm:inline">{label}</span>
              </Button>
            ))}
          </div>
        </div>
      </div>
      {selectedIds.size > 0 && (
        <div role="toolbar" aria-label="Ações dos materiais selecionados" className="sticky top-16 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-lg">
          <strong className="mr-auto text-sm">{selectedIds.size} selecionados</strong>
          {selectedIds.size === 2 && <CompareMaterials items={materials.filter(m => selectedIds.has(m.id)).map(m => ({
            name: m.name, text: extractedContents.find(c => c.fileId === m.fileId)?.extractedText ?? "",
          }))} />}
          <Button size="sm" variant="outline" onClick={() => openMove([...selectedIds])}><FolderInput />Mover</Button>
          <Button size="sm" variant="outline" onClick={() => void favoriteSelected()}><Star />Favoritar</Button>
          <Button size="sm" variant="outline" onClick={() => setIsTagsOpen(true)}><Tags />Adicionar tags</Button>
          <Button size="sm" variant="destructive" onClick={() => setDeleteIds([...selectedIds])}><Trash2 />Excluir</Button>
        </div>
      )}
      <div
        ref={pillIndicator.ref}
        id="library-filters"
        role="group"
        aria-label="Filtrar materiais"
        className={cn("relative flex-wrap gap-2 md:flex", filtersOpen ? "flex" : "hidden")}
      >
        <span aria-hidden="true" className="sliding-indicator rounded-full bg-secondary" style={pillIndicator.style} />
        {materialFilters.map((item) => (
          <Button
            key={item.value}
            variant="ghost"
            aria-pressed={filter === item.value}
            onClick={() => setFilter(item.value)}
            className={cn("relative z-10 h-11 rounded-full px-4", filter === item.value && "text-secondary-foreground font-semibold")}
          >
            {item.value === "favorites" && (
              <Star className="size-4" aria-hidden="true" />
            )}
            {item.label}
          </Button>
        ))}
        {disciplines.length > 0 && (
          <label className="flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg border bg-card px-3 text-sm">
            Disciplina
            <select value={activeDiscipline} onChange={(event) => setDiscipline(event.target.value)}
              className="min-w-0 rounded bg-transparent focus-visible:ring-2 focus-visible:ring-ring">
              <option value="">Todas</option>
              {disciplines.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        )}
        <label className="flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg border bg-card px-3 text-sm">Filtro inteligente<select aria-label="Filtro inteligente" value={smartFilter} onChange={(event) => setSmartFilter(event.target.value as SmartFilter)} className="min-w-0 max-w-44 rounded bg-transparent text-foreground focus-visible:ring-2 focus-visible:ring-ring"><option value="none">Nenhum</option><option value="most-studied">Mais estudados</option><option value="least-studied">Menos estudados</option><option value="never-reviewed">Nunca revisados</option><option value="today">Importados hoje</option><option value="recent">Recentes</option><option value="ocr">Com OCR</option><option value="pending-review">Com revisão pendente</option><option value="transcription">Com transcrição</option><option value="no-summary">Sem resumo</option><option value="no-quiz">Sem quiz</option><option value="no-flashcards">Sem flashcards</option></select></label>
      </div>
      {hasFilters && (
        <div role="group" aria-label="Filtros ativos" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Filtros ativos</span>
          {filter !== "all" && (
            <Button variant="secondary" size="sm" onClick={() => { setFilter("all"); searchRef.current?.focus(); }}>
              Remover {materialFilters.find((item) => item.value === filter)?.label}<X aria-hidden="true" />
            </Button>
          )}
          {activeDiscipline && (
            <Button variant="secondary" size="sm" className="h-auto min-h-9 max-w-full whitespace-normal text-left [overflow-wrap:anywhere]"
              onClick={() => { setDiscipline(""); searchRef.current?.focus(); }}>
              Remover {disciplines.find(([key]) => key === activeDiscipline)?.[1]}<X aria-hidden="true" />
            </Button>
          )}
          {smartFilter !== "none" && (
            <Button variant="secondary" size="sm" onClick={() => { setSmartFilter("none"); searchRef.current?.focus(); }}>
              Remover filtro inteligente<X aria-hidden="true" />
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={clearFilters}>Limpar tudo</Button>
        </div>
      )}
      <section aria-labelledby="materials-heading" className="space-y-4 pb-28 md:pb-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-6">
          <h2 id="materials-heading" className="text-sm font-medium">
            <span role="status" aria-live="polite">
              {results.length} {results.length === 1 ? "material" : "materiais"}
              {query.trim() || hasFilters
                ? results.length === 1
                  ? " encontrado"
                  : " encontrados"
                : " na biblioteca"}
            </span>
          </h2>
        </div>
        {materials.length === 0 ? (
          <LibraryEmptyState />
        ) : results.length === 0 ? (
          <LibraryNoResults query={query.trim()} onClear={clearFilters} />
        ) : (
          <div className={cn(
            "stagger content-fade",
            view === "grid" && "grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3",
            view === "list" && "space-y-3",
            view === "compact" && "grid grid-cols-1 gap-2 lg:grid-cols-2",
          )}>
            {orderedMaterials.map((material) => (
              <MaterialCard
                key={material.id}
                material={material}
                view={view}
                content={extractedContents.find((content) => content.fileId === material.fileId)}
                knowledge={knowledgeGraphs.find((graph) => graph.fileId === material.fileId)}
                selected={selectedIds.has(material.id)}
                onSelectedChange={(selected) => toggleSelected(material.id, selected)}
                onMove={() => openMove([material.id])}
                onDelete={() => setDeleteIds([material.id])}
              />
            ))}
          </div>
        )}
      </section>
      <Dialog open={moveIds.length > 0} onOpenChange={(open) => { if (!open && !isMoving) setMoveIds([]); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Mover materiais</DialogTitle><DialogDescription>Defina o novo curso, semestre, matéria e tema para {moveIds.length} material(is).</DialogDescription></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">{([['course','Curso'],['semester','Semestre'],['subject','Matéria'],['topic','Tema']] as const).map(([field,label]) => <label key={field} className="grid gap-2 text-sm font-medium">{label}<Input value={destination[field]} disabled={isMoving} onChange={(event) => setDestination((current) => ({ ...current, [field]: event.target.value }))} /></label>)}</div>
          <DialogFooter><Button variant="outline" disabled={isMoving} onClick={() => setMoveIds([])}>Cancelar</Button><Button onClick={() => void moveSelected()} disabled={isMoving || Object.values(destination).some((value) => !value.trim())}>{isMoving ? "Movendo..." : "Mover"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={deleteIds.length > 0} onOpenChange={(open) => { if (!open && !isDeleting) { setDeleteIds([]); setDeleteError(null); } }}>
        <DialogContent aria-busy={isDeleting}>
          <DialogHeader>
            <DialogTitle>Excluir materiais?</DialogTitle>
            <DialogDescription>
              Esta ação removerá {deleteIds.length} material(is) e seus dados derivados. Não poderá ser desfeita.
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              {deleteError}
            </p>
          ) : null}
          {isDeleting ? (
            <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
              Excluindo {deleteIds.length} material(is) e atualizando a biblioteca...
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" disabled={isDeleting} onClick={() => { setDeleteIds([]); setDeleteError(null); }}>Cancelar</Button>
            <Button variant="destructive" disabled={isDeleting} onClick={() => void deleteSelected()}>
              {isDeleting ? "Excluindo..." : "Confirmar exclusão"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={isTagsOpen} onOpenChange={(open) => { if (!isTagging) setIsTagsOpen(open); }}>
        <DialogContent aria-busy={isTagging}><DialogHeader><DialogTitle>Adicionar tags</DialogTitle><DialogDescription>Separe múltiplas tags por vírgula.</DialogDescription></DialogHeader><Input aria-label="Tags dos materiais" value={tagText} disabled={isTagging} onChange={(event) => setTagText(event.target.value)} placeholder="Prova, revisão, importante" /><DialogFooter><Button variant="outline" disabled={isTagging} onClick={() => setIsTagsOpen(false)}>Cancelar</Button><Button onClick={() => void tagSelected()} disabled={isTagging || !tagText.trim()}>{isTagging ? "Salvando..." : "Adicionar tags"}</Button></DialogFooter></DialogContent>
      </Dialog>
    </div>
  );
}
