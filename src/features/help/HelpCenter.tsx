"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Bug, CircleHelp, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { findHelpTopic, searchHelpTopics, type HelpTopic } from "./help-content";
import { ContextualGuide } from "./ContextualGuide";
import { BetaFeedbackDialog, type BetaFeedbackKind } from "./BetaFeedbackDialog";
import { useAuth } from "@/features/account/AuthProvider";
import { feedbackContextPath } from "@/features/feedback/contracts";

const categories = [
  { title: "Primeiros passos e conta", ids: ["conta", "importar", "biblioteca", "sincronizacao"] },
  { title: "Estudar e praticar", ids: ["workspace", "academy", "studio", "tutor", "professor", "mentor", "flashcards", "quiz", "semana-de-prova", "laboratorio"] },
  { title: "Configuração e suporte", ids: ["ia-cloud", "ia-local", "pesquisa", "problemas", "faq"] },
];

export function HelpCenter() {
  const router = useRouter();
  const contextPath = feedbackContextPath(usePathname());
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<HelpTopic>();
  const [feedbackKind, setFeedbackKind] = useState<BetaFeedbackKind | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const nextDialog = useRef<"onboarding" | BetaFeedbackKind | null>(null);

  useEffect(() => {
    const show = (event: Event) => {
      const { id } = (event as CustomEvent<{ id?: string }>).detail ?? {};
      setQuery("");
      setSelected(findHelpTopic(id));
      setOpen(true);
    };
    window.addEventListener("studyai:open-help", show);
    return () => window.removeEventListener("studyai:open-help", show);
  }, []);

  useEffect(() => {
    if (!open) return;
    scrollArea.current?.scrollTo({ top: 0 });
    if (selected) heading.current?.focus({ preventScroll: true });
    else search.current?.focus({ preventScroll: true });
  }, [open, selected]);

  const searching = Boolean(query.trim());
  const topics = searchHelpTopics(query);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) {
      setSelected(undefined);
      setQuery("");
    }
  }

  function openAfterClose(next: "onboarding" | BetaFeedbackKind) {
    nextDialog.current = next;
    changeOpen(false);
  }

  return (
    <>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogTrigger asChild>
          <Button type="button" size="sm" className="help-trigger min-h-11 min-w-11 fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 rounded-full shadow-lg sm:right-5 md:bottom-5" aria-label="Abrir Central de Ajuda">
            <CircleHelp aria-hidden="true" />
            <span className="hidden sm:inline">Ajuda</span>
          </Button>
        </DialogTrigger>
        <DialogContent
          className="flex max-h-[min(760px,90dvh)] flex-col gap-0 overflow-hidden bg-background p-0 sm:max-w-3xl"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (selected ? heading.current : search.current)?.focus();
          }}
          onCloseAutoFocus={() => {
            const next = nextDialog.current;
            nextDialog.current = null;
            if (next === "onboarding") window.dispatchEvent(new Event("studyai:open-onboarding"));
            else if (next) setFeedbackKind(next);
          }}
        >
          <header className="shrink-0 border-b px-5 py-4 pr-12 sm:px-7 sm:pr-12">
            <DialogTitle ref={heading} tabIndex={-1} className="text-xl">{selected?.title ?? "Como podemos ajudar?"}</DialogTitle>
            <DialogDescription className="mt-1.5">{selected?.description ?? "Guias, primeiros passos e solução de problemas."}</DialogDescription>
          </header>
          <div ref={scrollArea} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-7">
            {selected ? (
              <>
                <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 marker:font-semibold marker:text-primary">
                  {selected.steps.map((step) => <li key={step} className="pl-1">{step}</li>)}
                </ol>
                <div className="mt-5 flex flex-wrap justify-between gap-2 border-t pt-3">
                  <Button variant="ghost" onClick={() => setSelected(undefined)}><ArrowLeft aria-hidden="true" />Voltar aos guias</Button>
                  <Button onClick={() => { changeOpen(false); router.push(selected.href); }}>Abrir no StudyAI <ArrowRight aria-hidden="true" /></Button>
                </div>
              </>
            ) : (
              <>
                <div className="sticky -top-4 z-10 bg-background pb-3 pt-1">
                  <Input ref={search} value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar nos guias" placeholder="Ex.: Como importar PDF?" />
                </div>
                {!searching && <ContextualGuide onSelect={setSelected} />}
                {searching && <p role="status" className="mb-2 text-sm text-muted-foreground">
                  {topics.length === 0 ? "Nenhum guia encontrado. Tente “Tutor”, “PDF” ou “sincronização”." : `${topics.length} ${topics.length === 1 ? "guia encontrado" : "guias encontrados"}`}
                </p>}
                {searching && <Button variant="ghost" size="sm" onClick={() => { setQuery(""); search.current?.focus(); }}>Limpar busca</Button>}
                <div className="divide-y">
                  {categories.map(({ title, ids }) => {
                    const entries = topics.filter((topic) => ids.includes(topic.id));
                    if (!entries.length) return null;
                    return (
                      <details key={`${title}:${searching}`} open={searching || undefined} className="py-1">
                        <summary className="min-h-11 cursor-pointer rounded-md px-1 py-3 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring">{title} <span className="text-muted-foreground">({entries.length})</span></summary>
                        <ul className="pb-2">
                          {entries.map((topic) => {
                            const Icon = topic.icon;
                            return (
                              <li key={topic.id}>
                                <button type="button" onClick={() => setSelected(topic)} className="flex min-h-11 w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                                  <span className="min-w-0"><span className="block text-sm font-medium">{topic.title}</span><span className="block text-xs leading-5 text-muted-foreground">{topic.description}</span></span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    );
                  })}
                </div>
                <div className="mt-3 flex flex-wrap gap-2 border-t pt-4">
                  <Button variant="outline" size="sm" onClick={() => openAfterClose("onboarding")}>Rever primeiros passos</Button>
                  {session ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={contextPath ? `/feedback?tela=${encodeURIComponent(contextPath)}` : "/feedback"} onNavigate={() => changeOpen(false)}>
                        <MessageSquare aria-hidden="true" />Central de Feedback
                      </Link>
                    </Button>
                  ) : (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => openAfterClose("feedback")}><MessageSquare aria-hidden="true" />Enviar feedback</Button>
                      <Button variant="ghost" size="sm" onClick={() => openAfterClose("issue")}><Bug aria-hidden="true" />Reportar problema</Button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <BetaFeedbackDialog kind={feedbackKind} onOpenChange={(next) => { if (!next) setFeedbackKind(null); }} />
    </>
  );
}
