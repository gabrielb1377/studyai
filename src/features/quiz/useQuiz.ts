"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { QuizQuestion, QuizResult } from "@/types/quiz";
import type { StudyRecord } from "@/types/study-engine";
import { useOptionalAuth } from "@/features/account/AuthProvider";
import { STORAGE_UPDATED_EVENT } from "@/lib/storage/StorageManager";
import { QuizService } from "./QuizService";
import { LearningService } from "@/features/learning/LearningService";

type QuizStore = { questions: QuizQuestion[]; results: QuizResult[] };

export function useQuiz(studyId?: string) {
  const auth = useOptionalAuth();
  const authLoading = auth?.isLoading ?? false;
  const accountScope = auth?.session?.user.id ?? "offline";
  const [store, setStore] = useState<QuizStore>({ questions: [], results: [] });
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const reload = useCallback(async (clear = false) => {
    const version = ++requestVersion.current;
    if (clear) setStore({ questions: [], results: [] });
    try {
      const loaded = await QuizService.load();
      if (version !== requestVersion.current) return;
      setStore(loaded);
    } catch {
      if (version !== requestVersion.current) return;
      setStore({ questions: [], results: [] });
    }
  }, []);

  useEffect(() => {
    if (authLoading) {
      requestVersion.current += 1;
      setStore({ questions: [], results: [] });
      return;
    }
    void reload(true);
    const handleReload = () => { void reload(false); };
    const handleStorageReload = (event: Event) => {
      const detail = event instanceof CustomEvent ? (event.detail as { scopeChanged?: boolean; store?: string } | undefined) : undefined;
      if (detail?.scopeChanged) {
        void reload(true);
      } else if (detail?.store === "quizzes") {
        void reload(false);
      }
    };
    window.addEventListener("studyai:quiz-updated", handleReload);
    window.addEventListener(STORAGE_UPDATED_EVENT, handleStorageReload);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener("studyai:quiz-updated", handleReload);
      window.removeEventListener(STORAGE_UPDATED_EVENT, handleStorageReload);
    };
  }, [accountScope, authLoading, reload]);

  const updateStore = useCallback(
    (updater: (current: QuizStore) => QuizStore) => {
      setStore((current) => {
        const nextStore = updater(current);
        void QuizService.save(nextStore);
        return nextStore;
      });
    },
    [],
  );

  const questions = useMemo(
    () => studyId
      ? store.questions.filter((question) => question.studyId === studyId)
      : store.questions,
    [store.questions, studyId],
  );
  const results = useMemo(
    () => studyId
      ? store.results.filter((result) => result.studyId === studyId)
      : store.results,
    [store.results, studyId],
  );

  const generate = async (
    study: Pick<StudyRecord, "studyId" | "title" | "subject">,
    options?: { count?: number; difficulty?: "easy" | "medium" | "hard" },
  ) => {
    if (isGenerating) return false;
    setError(null);
    setIsGenerating(true);

    try {
      const generatedQuestions = await QuizService.requestGeneration({
        ...study,
        count: options?.count,
        difficulty: options?.difficulty,
      });
      const nextStore = {
        ...store,
        questions: [
          ...store.questions,
          ...QuizService.createQuestions(study.studyId, generatedQuestions),
        ],
      };
      await QuizService.save(nextStore);
      setStore(nextStore);
      return true;
    } catch (generationError) {
      setError(
        generationError instanceof Error
          ? generationError.message
          : "Erro inesperado ao criar o quiz.",
      );
      return false;
    } finally {
      setIsGenerating(false);
    }
  };

  return {
    questions,
    results,
    isGenerating,
    error,
    generate,
    saveResult: (result: QuizResult) => {
      updateStore((current) => ({
        ...current,
        results: [result, ...current.results],
      }));
      LearningService.enqueueActivity({
        type: "quiz",
        studyId: result.studyId,
        correctAnswers: result.correctAnswers,
        wrongAnswers: result.wrongAnswers,
        score: result.score,
      });
    },
    clearError: () => setError(null),
  };
}
