"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, BrainCircuit, CircleHelp, Database, GraduationCap, History, LayoutTemplate, Search, Sparkles, SunMoon, Upload } from "lucide-react";
import { savePreference } from "@/features/preferences/local";
import { useTheme } from "next-themes";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { navigation, type NavigationItem } from "@/lib/navigation";
import { GlobalSearchService, type GlobalSearchResult } from "@/features/search/GlobalSearchService";
import { useExperiencePreferences } from "@/features/preferences/ExperiencePreferences";
import { useAuth } from "@/features/account/AuthProvider";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { searchHelpTopics } from "@/features/help/help-content";
import { StudyEngine } from "@/features/study/services/StudyEngine";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { ExamService } from "@/features/exam/ExamService";
import { prepareReviewedTutorDraft } from "@/features/tutor/services/ReviewedTutorDraft";
import { SKILL_COMMANDS, buildEntityCommands, filterCommands, type EntityCommand, type SkillCommand } from "@/features/search/CommandCatalog";
import { isPolishSkillRequest } from "@/features/ai/skills/polish/request";

const tools = [
  { href: "/tutor?modo=professor", label: "Professor", description: "Aulas guiadas no Tutor", icon: GraduationCap },
  { href: "/academy/studio", label: "Academy Studio", description: "Planejar cursos e editar documentos", icon: LayoutTemplate },
  { href: "/estudo?aba=flashcards", label: "Flashcards", description: "Revisar cartões do estudo atual", icon: BrainCircuit },
  { href: "/estudo?aba=quiz", label: "Quiz", description: "Praticar questões do estudo atual", icon: BookOpen },
] satisfies NavigationItem[];

const categoryLabels = {
  material: "Material", note: "Nota", summary: "Resumo", flashcard: "Flashcard", quiz: "Quiz",
  concept: "Conceito", knowledge: "Relação", room: "Sala", comment: "Comentário",
};

const itemClass = "flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-offset-[-2px]";
const sectionClass = "type-eyebrow px-3 pb-1 pt-3";

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

const entityGroups = [
  { kind: "tema", title: "Temas" },
  { kind: "disciplina", title: "Disciplinas" },
  { kind: "deck", title: "Decks" },
  { kind: "prova", title: "Provas" },
] as const;

/** Paleta de comandos global (Ctrl+K / Cmd+K): páginas, temas, disciplinas, decks, provas e skills, tudo local. */
export function CommandPalette() {
  const router = useRouter();
  const [entities, setEntities] = useState<{ generation: number; items: EntityCommand[] }>();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [workspaceSearch, setWorkspaceSearch] = useState<{ generation: number; query: string; results: GlobalSearchResult[]; failed?: boolean }>();
  const preferences = useExperiencePreferences();
  const { theme, setTheme } = useTheme();
  const auth = useAuth();
  const scope = SessionOperationManager.current();
  const generation = !auth.isLoading && !scope.suspended ? scope.generation : null;
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const nextHelp = useRef<{ id?: string } | null>(null);

  const term = normalize(query);
  const tokens = term.split(/\s+/).filter(Boolean);
  const matches = (value: string) => tokens.every((token) => normalize(value).includes(token));
  const results = [...tools, ...navigation]
    .filter((item: NavigationItem) => (!item.advanced || preferences.mode === "advanced") && matches(`${item.label} ${item.description}`))
    .sort((left, right) => Number(normalize(right.label).startsWith(term)) - Number(normalize(left.label).startsWith(term)));
  const guides = term.length < 2 ? [] : searchHelpTopics(query).slice(0, 3);
  const snapshot = workspaceSearch?.generation === generation && workspaceSearch?.query === query ? workspaceSearch : undefined;
  const workspaceResults = snapshot?.results ?? [];
  const entityItems = entities?.generation === generation ? entities.items : [];
  const skillMatches = filterCommands(SKILL_COMMANDS, query, 4);
  const isSearching = open && generation !== null && term.length >= 2 && !snapshot;

  function changeOpen(next: boolean) {
    if (next) previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    else {
      setQuery("");
      setWorkspaceSearch(undefined);
    }
    setOpen(next);
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      if (!event.repeat) changeOpen(!open);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open || generation === null || term.length < 2) return;
    let active = true;
    const canApply = () => {
      const session = SessionOperationManager.current();
      return active && !session.suspended && session.generation === generation;
    };
    const timer = window.setTimeout(() => {
      void GlobalSearchService.search(query, 24, { localOnly: true }).then((results) => {
        if (canApply()) setWorkspaceSearch({ generation, query, results });
      }).catch(() => {
        if (canApply()) setWorkspaceSearch({ generation, query, results: [], failed: true });
      });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [generation, open, query, term]);

  useEffect(() => {
    if (!open || generation === null) return;
    let active = true;
    void Promise.all([StudyEngine.load(), FlashcardService.load()]).then(([studies, cards]) => {
      if (!active || SessionOperationManager.current().generation !== generation) return;
      setEntities({ generation, items: buildEntityCommands({ studies, cards, exams: ExamService.load() }) });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [generation, open]);

  function runSkill(command: SkillCommand) {
    try {
      const selection = {skillId: command.skillId};
      if (isPolishSkillRequest(selection)) prepareReviewedTutorDraft(command.prompt, undefined, selection);
      else prepareReviewedTutorDraft(command.prompt);
      changeOpen(false);
      router.push("/tutor");
    } catch {
      changeOpen(false);
    }
  }

  const nextTheme = theme === "light" ? "dark" : theme === "dark" ? "amoled" : "light";
  const quickActions = [
    { label: "Continuar último estudo", href: "/estudo", icon: BookOpen },
    { label: "Importar PDF", href: "/importar", icon: Upload },
    { label: "Abrir SQL Lab", href: "/lab", icon: Database },
    { label: "Ir para revisão pendente", href: "/aprendizagem", icon: History },
  ].filter((action) => matches(action.label));
  const themeLabel = `Alternar tema (${{ light: "Claro", dark: "Escuro", amoled: "AMOLED" }[nextTheme]})`;
  const showTheme = matches(themeLabel);

  function openHelp(id?: string) {
    nextHelp.current = { id };
    changeOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <button ref={trigger} type="button" className="flex h-11 min-w-0 flex-1 items-center justify-center gap-2.5 min-[375px]:justify-start rounded-[10px] border bg-muted px-3 text-sm text-muted-foreground hover:border-ring sm:max-w-sm" aria-label="Pesquisar no workspace">
          <Search className="size-[18px] shrink-0" aria-hidden="true" />
          <span className="hidden truncate min-[375px]:inline">Pesquisar<span className="hidden sm:inline"> no workspace</span></span>
          <kbd className="ml-auto hidden shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-xs sm:block">Ctrl K</kbd>
        </button>
      </DialogTrigger>
      <DialogContent
        aria-modal="true"
        className="command-glass gap-2 bg-background pr-5"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          input.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (previousFocus.current?.isConnected && previousFocus.current !== document.body ? previousFocus.current : trigger.current)?.focus();
          const help = nextHelp.current;
          nextHelp.current = null;
          if (help) window.dispatchEvent(new CustomEvent("studyai:open-help", { detail: help }));
        }}
        onKeyDown={(event) => {
          const items = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-command-item]") ?? []);
          if (event.key === "Enter" && event.target === input.current && term && items.length) {
            event.preventDefault();
            items[0].click();
            return;
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const index = items.indexOf(document.activeElement as HTMLElement);
          if (index < 0 && event.target !== input.current) return;
          event.preventDefault();
          const next = index + (event.key === "ArrowDown" ? 1 : -1);
          if (next < 0) (index < 0 ? items.at(-1) : input.current)?.focus();
          else (items[next] ?? input.current)?.focus();
        }}
      >
        <DialogTitle className="pr-10">Pesquisa Global</DialogTitle>
        <DialogDescription>Páginas, temas, decks, provas, materiais e skills desta sessão.</DialogDescription>
        <Input ref={input} aria-label="Pesquisar páginas" placeholder="Ex.: Professor, revisão ou nome do material" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div ref={list} className="max-h-[min(52dvh,28rem)] min-w-0 overflow-y-auto pr-1">
          {(quickActions.length > 0 || showTheme) && <p className={sectionClass}>Atalhos</p>}
          {quickActions.map(({ label, href, icon: Icon }) => (
            <Link key={label} data-command-item href={href} onNavigate={() => changeOpen(false)} className={itemClass}>
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="text-sm font-medium">{label}</span>
            </Link>
          ))}
          {showTheme && (
            <button data-command-item type="button" onClick={() => { savePreference("skin", undefined); setTheme(nextTheme); changeOpen(false); }} className={itemClass}>
              <SunMoon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="text-sm font-medium">{themeLabel}</span>
            </button>
          )}
          {results.length > 0 && <p className={sectionClass}>{term ? "Páginas e ferramentas" : "Ações rápidas"}</p>}
          {results.map(({ href, label, description, icon: Icon }) => (
            <Fragment key={href}>
              {!term && href === "/" && <p className={sectionClass}>Páginas</p>}
              <Link data-command-item href={href} onNavigate={() => changeOpen(false)} className={itemClass}>
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0"><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted-foreground">{description}</span></span>
              </Link>
            </Fragment>
          ))}
          {entityGroups.map(({ kind, title }) => {
            const found = filterCommands(entityItems.filter((item) => item.kind === kind), query, 4);
            return found.length > 0 ? (
              <Fragment key={kind}>
                <p className={sectionClass}>{title}</p>
                {found.map((item) => (
                  <Link key={item.key} data-command-item href={item.href} onNavigate={() => changeOpen(false)} className={itemClass}>
                    <span className="min-w-0"><span className="block truncate text-sm font-medium">{item.label}</span><span className="block truncate text-xs text-muted-foreground">{item.description}</span></span>
                  </Link>
                ))}
              </Fragment>
            ) : null;
          })}
          {skillMatches.length > 0 && <p className={sectionClass}>Rascunhos para o Tutor</p>}
          {skillMatches.map((command) => (
            <button key={command.skillId} data-command-item type="button" onClick={() => runSkill(command)} className={itemClass}>
              <Sparkles className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0"><span className="block text-sm font-medium">{command.label}</span><span className="block text-xs text-muted-foreground">{command.description}</span></span>
            </button>
          ))}
          {(guides.length > 0 || !term) && <p className={sectionClass}>Ajuda</p>}
          {!term && <button data-command-item type="button" onClick={() => openHelp()} className={itemClass}><CircleHelp className="size-4" aria-hidden="true" />Central de Ajuda</button>}
          {guides.map((guide) => (
            <button key={guide.id} data-command-item type="button" onClick={() => openHelp(guide.id)} className={itemClass}>
              <CircleHelp className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0"><span className="block text-sm font-medium">{guide.title}</span><span className="block text-xs text-muted-foreground">{guide.description}</span></span>
            </button>
          ))}
          {workspaceResults.length > 0 && <p className={sectionClass}>Resultados do workspace</p>}
          {workspaceResults.map((result) => (
            <Link key={`${result.category}:${result.id}`} data-command-item href={result.href} onNavigate={() => changeOpen(false)} className={itemClass}>
              <span className="min-w-0"><span className="block truncate text-sm font-medium">{result.title}</span><span className="block truncate text-xs text-muted-foreground">{categoryLabels[result.category]}{result.preview ? ` · ${result.preview}` : ""}</span></span>
            </Link>
          ))}
          {isSearching && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Pesquisando no workspace…</p>}
          {snapshot?.failed && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Não foi possível pesquisar materiais. Páginas e ferramentas continuam disponíveis.</p>}
          {!isSearching && !snapshot?.failed && quickActions.length + Number(showTheme) + results.length + workspaceResults.length + guides.length + skillMatches.length + entityItems.filter((item) => filterCommands([item], query, 1).length > 0).length === 0 && (
            <p role="status" className="px-3 py-4 text-sm text-muted-foreground">Nenhum resultado. Tente outro termo ou pesquise por “Biblioteca”.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
