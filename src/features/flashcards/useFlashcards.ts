"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Flashcard } from "@/types/flashcard";
import type { StudyRecord } from "@/types/study-engine";
import { useOptionalAuth } from "@/features/account/AuthProvider";
import { STORAGE_UPDATED_EVENT } from "@/lib/storage/StorageManager";
import { uniqueCards } from "@/features/study/kit";
import { FlashcardService } from "./FlashcardService";
import { LearningService } from "@/features/learning/LearningService";
import { ErrorNotebookStorage } from "@/features/learning/errors/ErrorNotebookStorage";

export function useFlashcards(studyId?: string) {
  const auth = useOptionalAuth();
  const authLoading = auth?.isLoading ?? false;
  const accountScope = auth?.session?.user.id ?? "offline";
  const [allCards, setAllCards] = useState<Flashcard[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestVersion = useRef(0);

  const reload = useCallback(async (clear = false) => {
    const version = ++requestVersion.current;
    if (clear) {
      setAllCards([]);
      setIsReady(false);
    }
    try {
      const cards = await FlashcardService.load();
      if (version !== requestVersion.current) return;
      setAllCards(cards);
      setIsReady(true);
    } catch {
      if (version !== requestVersion.current) return;
      setAllCards([]);
      setIsReady(true);
    }
  }, []);

  useEffect(() => {
    if (authLoading) {
      requestVersion.current += 1;
      setAllCards([]);
      setIsReady(false);
      return;
    }
    void reload(true);
    const handleReload = () => { void reload(false); };
    const handleStorageReload = (event: Event) => {
      const detail = event instanceof CustomEvent ? (event.detail as { scopeChanged?: boolean; store?: string } | undefined) : undefined;
      if (detail?.scopeChanged) {
        void reload(true);
      } else if (detail?.store === "flashcards") {
        void reload(false);
      }
    };
    window.addEventListener("studyai:flashcards-updated", handleReload);
    window.addEventListener(STORAGE_UPDATED_EVENT, handleStorageReload);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener("studyai:flashcards-updated", handleReload);
      window.removeEventListener(STORAGE_UPDATED_EVENT, handleStorageReload);
    };
  }, [accountScope, authLoading, reload]);

  const updateCards = useCallback((updater: (current: Flashcard[]) => Flashcard[]) => {
    setAllCards((current) => {
      const nextCards = updater(current);
      void FlashcardService.save(nextCards);
      return nextCards;
    });
  }, []);

  const generate = async (study: Pick<StudyRecord, "studyId" | "title" | "subject">) => {
    if (isGenerating) return false;
    setError(null);
    setIsGenerating(true);
    try {
      const generatedCards = await FlashcardService.requestGeneration(study);
      const fresh = uniqueCards(generatedCards, allCards.filter(card => card.studyId === study.studyId));
      if (fresh.length < generatedCards.length) setError("Perguntas semelhantes já existentes foram ignoradas.");
      if (!fresh.length) return false;
      const nextCards = [...allCards, ...FlashcardService.create(study.studyId, fresh)];
      await FlashcardService.save(nextCards);
      setAllCards(nextCards);
      return true;
    } catch (generationError) {
      setError(generationError instanceof Error ? generationError.message : "Erro inesperado ao criar flashcards.");
      return false;
    } finally {
      setIsGenerating(false);
    }
  };

  const cards = useMemo(() => studyId ? allCards.filter((card) => card.studyId === studyId) : allCards, [allCards, studyId]);
  const reviewedCount = cards.reduce((total, card) => total + card.correctAnswers + card.wrongAnswers, 0);

  return {
    cards,
    isReady,
    isGenerating,
    error,
    reviewedCount,
    generate,
    review: (cardId: string, rating: "errei" | "dificil" | "acertei" | "facil" | boolean) => {
      const card = allCards.find((item) => item.id === cardId);
      const isWrong = typeof rating === "boolean" ? !rating : rating === "errei";
      updateCards((current) => FlashcardService.review(current, cardId, rating));
      if (card) {
        LearningService.enqueueActivity({
          type: "flashcard",
          studyId: card.studyId,
          correctAnswers: isWrong ? 0 : 1,
          wrongAnswers: isWrong ? 1 : 0,
        });
        if (isWrong) {
          void ErrorNotebookStorage.recordEntries([
            {
              studyId: card.studyId,
              source: "flashcard",
              sourceId: card.id,
              questionPrompt: card.question,
              wrongAnswer: "Avaliado como Errei",
              correctAnswer: card.answer,
            },
          ]);
        }
      }
    },
    clearError: () => setError(null),
  };
}
