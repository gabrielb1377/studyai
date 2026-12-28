import { EmptyPages } from "@/components/EmptyPages";
import Link from "next/link";
import { ArrowRight, BookOpen, Clock3 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Flashcard } from "@/types/flashcard";
import type { StudyNote } from "@/types/note";
import type { QuizResult } from "@/types/quiz";
import type { StudyRecord } from "@/types/study-engine";
import type { Material } from "@/types/material";
import { displayStudyTitle } from "@/features/study-generator/services/titleQuality";

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

export function RecentTopics({ records, materials, flashcards, quizzes, notes }: {
  records: readonly StudyRecord[];
  materials: readonly Material[];
  flashcards: readonly Flashcard[];
  quizzes: readonly QuizResult[];
  notes: readonly StudyNote[];
}) {
  const recentTopics = [...records]
    .sort((a, b) => b.lastAccessedAt.localeCompare(a.lastAccessedAt))
    .slice(0, 6);

  return (
    <section aria-labelledby="recent-title">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 id="recent-title" className="text-lg font-semibold tracking-tight">Últimos temas</h2>
        <Link href="/biblioteca" className="flex min-h-10 items-center gap-1.5 text-xs text-muted-foreground hover:text-primary">
          Ver biblioteca<ArrowRight className="size-3.5" />
        </Link>
      </div>
      {recentTopics.length === 0 ? (
        <Card className="items-center gap-3 p-8 text-center shadow-none">
          <EmptyPages />
          <h3 className="font-medium">Nenhum tema estudado ainda</h3>
          <p className="max-w-md text-sm text-muted-foreground">
            Organize um material por tema na Biblioteca para vê-lo aqui.
          </p>
          <Link href="/organizar" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Organizar materiais</Link>
        </Card>
      ) : (
        <div className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {recentTopics.map((record) => {
            const flashcardCount = flashcards.filter((card) => card.studyId === record.studyId).length;
            const topicQuizzes = quizzes.filter((quiz) => quiz.studyId === record.studyId).sort((a, b) => b.completedAt.localeCompare(a.completedAt));
            const topicNotes = notes.filter((note) => note.studyId === record.studyId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

            const title = displayStudyTitle(record.title, materials.find((material) => material.studyId === record.studyId)?.name);

            return (
              <Link key={record.studyId} href={`/estudo?tema=${record.studyId}`} className="group rounded-xl">
                <Card className="h-full gap-0 p-5 shadow-none transition-[border-color,transform,box-shadow] hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-sm">
                  <div className="mb-5 flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-muted text-primary">
                      <BookOpen className="size-5" strokeWidth={1.5} />
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground/60 transition-transform group-hover:translate-x-1" />
                  </div>
                  <Badge variant="secondary" className="mb-2 w-fit text-xs font-normal">{record.subject}</Badge>
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <div className="type-caption mt-5 flex items-center justify-between">
                    <span>Progresso</span><span>{record.progress}%</span>
                  </div>
                  <div role="progressbar" aria-label={`Progresso em ${title}`} aria-valuenow={record.progress} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary/70" style={{ width: `${record.progress}%` }} />
                  </div>
                  <p className="type-caption mt-4 flex items-center gap-1.5">
                    <Clock3 className="size-3.5" aria-hidden="true" />{dateFormatter.format(new Date(record.lastAccessedAt))}
                  </p>
                  <p className="type-caption mt-2">{flashcardCount} flashcards</p>
                  <p className="type-caption mt-1">{topicQuizzes.length} quizzes{topicQuizzes[0] ? ` · último resultado: ${topicQuizzes[0].score}%` : ""}</p>
                  <p className="type-caption mt-1">{topicNotes.length} notas{topicNotes[0] ? ` · última edição: ${dateFormatter.format(new Date(topicNotes[0].updatedAt))}` : ""}</p>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
