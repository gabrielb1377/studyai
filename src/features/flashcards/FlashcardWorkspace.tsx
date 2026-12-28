"use client";

import { AudioDeck } from "./AudioDeck";
import { SummaryStorage } from "@/features/summaries/services/SummaryStorage";
import { Rewrite } from "@/features/study/ReviewTools";

import { useEffect, useRef, useState } from "react";
import { EmptyPages } from "@/components/EmptyPages";
import { ChevronLeft, ChevronRight, LoaderCircle, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { StudyRecord } from "@/types/study-engine";
import { FlashcardCard } from "./FlashcardCard";
import { useFlashcards } from "./useFlashcards";
import { hasStructuredStudyContent } from "@/features/study/services/StudyEngine";
import { isPlainShortcut, ratingIndex } from "@/lib/keyboard";
import { downloadText, flashcardsToAnkiCsv } from "@/lib/study-export";
import { WorkspacePersistence } from "@/features/study/services/WorkspacePersistence";

import { ShareButton } from "@/features/sharing/ShareButton";

export function FlashcardWorkspace({ study }: { study: StudyRecord }) {
  const { cards, error, isGenerating, reviewedCount, generate, review } = useFlashcards(study.studyId);
  const [index, setIndex] = useState(() => WorkspacePersistence.load(study.studyId).flashcardIndex);
  const [isAnswerVisible, setIsAnswerVisible] = useState(false);
  const currentCard = cards[index];
  const selected = useRef(false);
  useEffect(() => {
    if (selected.current || !cards.length) return;
    selected.current = true;
    const id = new URLSearchParams(window.location.search).get("card");
    const position = cards.findIndex(card => card.id === id);
    if (position >= 0) setIndex(position);
  },[cards]);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const [rated, setRated] = useState<"errei" | "dificil" | "acertei" | "facil" | null>(null);
  const [exporting,setExporting] = useState(false);
  const [packageError,setPackageError] = useState("");
  const exportPackage = async (anki:boolean) => {
    setExporting(true);setPackageError("");
    try {
      const tools = await import("./packages");
      const data = anki ? await tools.ankiPackage(study.title,cards) : await tools.obsidianPack(study.title,cards,
        (await SummaryStorage.load() ?? []).filter(s => s.studyId === study.studyId));
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([new Uint8Array(data)],{type:"application/zip"}));
      link.download = "StudyAI" + (anki ? ".apkg" : "-Obsidian.zip");
      link.click();setTimeout(() => URL.revokeObjectURL(link.href),2000);
    } catch {setPackageError("Falha ao gerar pacote local. Confira o espaço e tente novamente.");}
    finally {setExporting(false);}
  };
  const canGenerate = hasStructuredStudyContent(study);

  useEffect(() => {
    if (cards.length > 0 && index >= cards.length) setIndex(cards.length - 1);
  }, [cards.length, index]);

  useEffect(() => {
    WorkspacePersistence.save(study.studyId, { flashcardIndex: index });
  }, [index, study.studyId]);

  const moveTo = (nextIndex: number) => {
    setIndex((nextIndex + cards.length) % cards.length);
    setIsAnswerVisible(false);
  };

  const registerReview = (rating: "errei" | "dificil" | "acertei" | "facil") => {
    if (!currentCard) return;
    review(currentCard.id, rating);
    navigator.vibrate?.(rating === "errei" ? [12, 40, 12] : 12);
    setRated(rating);
    window.setTimeout(() => setRated(null), 900);
    setIsAnswerVisible(false);
    if (cards.length > 1) setIndex((current) => (current + 1) % cards.length);
  };

  // Espaço mostra a resposta; 1 Errei, 2 Difícil, 3 Acertei, 4 Fácil.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!currentCard || !isPlainShortcut(event)) return;
      if (event.key === " ") {
        event.preventDefault();
        setIsAnswerVisible(true);
        return;
      }
      const choice = ratingIndex(event.key);
      if (choice === null || !isAnswerVisible) return;
      event.preventDefault();
      registerReview((["errei", "dificil", "acertei", "facil"] as const)[choice]);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <section aria-labelledby="flashcard-workspace-title" className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="flashcard-workspace-title" className="text-lg font-semibold tracking-tight">Flashcards</h2><p className="mt-1 text-sm text-muted-foreground">{cards.length} cartões · {reviewedCount} revisões registradas</p></div>{cards.length > 0 && <Button type="button" variant="ghost" onClick={() => downloadText(`${study.title} - anki.csv`, flashcardsToAnkiCsv(cards), "text/csv")}>Exportar para Anki (CSV)</Button>}{cards.length > 0 && <ShareButton content={() => ({ kind: "flashcards", title: study.title, items: cards })} />}<Button type="button" variant="outline" onClick={() => { void generate(study); }} disabled={isGenerating || !canGenerate}><Plus className="size-4" />{isGenerating ? "Criando..." : "Criar flashcards"}</Button></div>
      <AudioDeck studyId={study.studyId} cards={cards} />
      <div className="flex flex-wrap gap-2">
        {!!cards.length && <Button disabled={exporting} variant="outline" size="sm" onClick={() => void exportPackage(true)}>Anki .apkg</Button>}
        <Button disabled={exporting} variant="outline" size="sm" onClick={() => void exportPackage(false)}>Pacote Obsidian</Button>
        {packageError && <p role="alert">{packageError}</p>}
      </div>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {!currentCard ? <Card className="items-center gap-3 border-0 bg-transparent p-5 text-center shadow-none"><EmptyPages /><h3 className="font-semibold">Seu primeiro deck começa aqui</h3><p className="max-w-md text-sm text-muted-foreground">Crie cartões para revisar os conceitos de {study.title}.</p></Card> : <><div key={currentCard.id} className={rated ? "rated-feedback" : "card-next-enter"}
        style={{ touchAction: "pan-y pinch-zoom" }}
        onTouchCancel={() => { swipeStart.current = null; }}
        onTouchStart={(event) => {
          swipeStart.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
        }}
        onTouchEnd={(event) => {
          const start = swipeStart.current;
          swipeStart.current = null;
          if (!start || !isAnswerVisible) return;
          const dx = event.changedTouches[0].clientX - start.x;
          // Só gesto claramente horizontal: direita = acertei, esquerda = revisar.
          if (Math.abs(dx) < 80 || Math.abs(dx) < 2 * Math.abs(event.changedTouches[0].clientY - start.y)) return;
          registerReview(dx > 0 ? "acertei" : "errei");
        }}><FlashcardCard card={currentCard} isAnswerVisible={isAnswerVisible} onShowAnswer={() => setIsAnswerVisible(true)} onReview={registerReview} /></div><p role="status" className="min-h-5 text-center text-xs text-muted-foreground">{rated ? { errei: "Registrado: errei. Volta em breve.", dificil: "Registrado: difícil.", acertei: "Registrado: acertei.", facil: "Registrado: fácil." }[rated] : ""}</p><div className="flex items-center justify-between gap-3"><Button type="button" variant="ghost" size="sm" onClick={() => moveTo(index - 1)} disabled={cards.length < 2}><ChevronLeft className="size-4" />Anterior</Button><span className="text-xs text-muted-foreground">{index + 1} de {cards.length}</span><Button type="button" variant="ghost" size="sm" onClick={() => moveTo(index + 1)} disabled={cards.length < 2}>Próximo<ChevronRight className="size-4" /></Button></div><details className="text-sm"><summary className="cursor-pointer py-2">Reescrever este cartão</summary><Rewrite key={currentCard.id} card={currentCard} studyId={study.studyId} text={currentCard.question + "\n" + currentCard.answer} /></details></>}
      {isGenerating && <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />A IA está preparando os cartões...</p>}
    </section>
  );
}
