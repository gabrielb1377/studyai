"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFlashcards } from "@/features/flashcards/useFlashcards";
import { ERROR_NOTEBOOK_UPDATED_EVENT, ErrorNotebookStorage } from "@/features/learning/errors/ErrorNotebookStorage";
import type { ErrorNotebookEntry } from "@/features/learning/errors/types";
import { prepareReviewedTutorDraft } from "@/features/tutor/services/ReviewedTutorDraft";
import type { Flashcard } from "@/types/flashcard";
import type { StudyRecord } from "@/types/study-engine";

export type TopicGap = { topicId: string; title: string; correct: number; wrong: number; errorRate: number };

/** Taxa de erro por tema: respostas de flashcards mais erros pendentes do caderno (simulados e quizzes). */
export function computeTopicGaps(studies: readonly StudyRecord[], cards: readonly Flashcard[], errors: readonly ErrorNotebookEntry[]): TopicGap[] {
  return studies.map((study) => {
    const deck = cards.filter((card) => card.studyId === study.studyId);
    const correct = deck.reduce((total, card) => total + card.correctAnswers, 0);
    const wrong = deck.reduce((total, card) => total + card.wrongAnswers, 0) +
      errors.filter((entry) => entry.studyId === study.studyId && entry.source !== "flashcard" && entry.status === "pending")
        .reduce((total, entry) => total + entry.occurrences, 0);
    return { topicId: study.studyId, title: study.title, correct, wrong, errorRate: correct + wrong ? wrong / (correct + wrong) : 0 };
  }).filter((gap) => gap.correct + gap.wrong > 0).sort((a, b) => b.errorRate - a.errorRate || b.wrong - a.wrong);
}

export function ExamGapSummary({ studies }: { studies: readonly StudyRecord[] }) {
  const router = useRouter();
  const { cards } = useFlashcards();
  const [errors, setErrors] = useState<ErrorNotebookEntry[]>([]);
  useEffect(() => {
    let active = true;
    const load = () => void ErrorNotebookStorage.load().then((value) => { if (active) setErrors(value); }).catch(() => undefined);
    load();
    window.addEventListener(ERROR_NOTEBOOK_UPDATED_EVENT, load);
    return () => { active = false; window.removeEventListener(ERROR_NOTEBOOK_UPDATED_EVENT, load); };
  }, []);

  const gaps = computeTopicGaps(studies, cards, errors);
  if (gaps.length === 0) return null;
  const weak = gaps.filter((gap) => gap.errorRate > 0.3).slice(0, 3);
  const strong = gaps.filter((gap) => gap.errorRate <= 0.3).slice(-3);

  const practice = () => {
    prepareReviewedTutorDraft(
      `Monte um mini-simulado de 5 questões objetivas focado nos temas: ${weak.map((gap) => gap.title).join("; ")}. Use só o material selecionado, com gabarito e justificativa.`,
      undefined,
      { skillId: "exam.mock-generator", topics: weak.map(({ topicId, title, correct, wrong }) => ({ topicId, title: title.slice(0, 200), correct, wrong })) },
    );
    router.push("/tutor");
  };

  return (
    <Card role="region" aria-label="Diagnóstico de lacunas" className="gap-3 p-4 shadow-none">
      <h2 className="text-base font-semibold">Diagnóstico antes da prova</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {[{ title: "Temas com mais erro", list: weak, empty: "Nenhum tema acima de 30% de erro." }, { title: "Pontos fortes", list: strong, empty: "Ainda sem temas consolidados." }].map((group) => (
          <div key={group.title}>
            <h3 className="type-label">{group.title}</h3>
            {group.list.length === 0 ? <p className="type-caption mt-1">{group.empty}</p> : (
              <ul className="mt-1 space-y-1 text-sm">
                {group.list.map((gap) => <li key={gap.topicId} className="flex justify-between gap-3"><span className="truncate">{gap.title}</span><span className="shrink-0 tabular-nums text-muted-foreground">{Math.round(gap.errorRate * 100)}% de erro</span></li>)}
              </ul>
            )}
          </div>
        ))}
      </div>
      {weak.length > 0 && <Button type="button" className="w-fit" onClick={practice}>Preparar mini-simulado dos pontos fracos</Button>}
    </Card>
  );
}
