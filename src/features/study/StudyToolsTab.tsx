"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { BrainCircuit, ClipboardCheck, NotebookPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SummaryList } from "@/features/summaries/SummaryList";
import type { StudyRecord } from "@/types/study-engine";
import { Skeleton } from "@/components/ui/skeleton";
import { isPlainShortcut } from "@/lib/keyboard";
import { hasStructuredStudyContent } from "./services/StudyEngine";

const loading = () => <Skeleton className="h-48 w-full" />;
const FlashcardWorkspace = dynamic(() => import("@/features/flashcards/FlashcardWorkspace").then((module) => module.FlashcardWorkspace), { loading });
const QuizWorkspace = dynamic(() => import("@/features/quiz/QuizWorkspace").then((module) => module.QuizWorkspace), { loading });
const NotesWorkspace = dynamic(() => import("@/features/notes/NotesWorkspace").then((module) => module.NotesWorkspace), { loading });

const toolIcons = { flashcards: BrainCircuit, quiz: ClipboardCheck, notes: NotebookPen };
const tools = [
  { id: "flashcards" as const, title: "Flashcards", description: "Revise conceitos extraídos dos materiais deste tema." },
  { id: "quiz" as const, title: "Quiz", description: "Pratique com questões baseadas no conteúdo extraído." },
  { id: "notes" as const, title: "Notas", description: "Registre suas próprias observações sobre o tema." },
];

export function StudyToolsTab({ study }: { study: StudyRecord }) {
  const [isFlashcardWorkspaceOpen, setIsFlashcardWorkspaceOpen] = useState(false);
  const [isQuizWorkspaceOpen, setIsQuizWorkspaceOpen] = useState(false);
  const [isNotesWorkspaceOpen, setIsNotesWorkspaceOpen] = useState(false);
  const hasStructuredContent = hasStructuredStudyContent(study);
  const anyOpen = isFlashcardWorkspaceOpen || isQuizWorkspaceOpen || isNotesWorkspaceOpen;
  // Esc fecha a ferramenta aberta (fora de campos de edição e de diálogos).
  useEffect(() => {
    if (!anyOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !isPlainShortcut(event, { allowButtonFocus: true })) return;
      if (document.querySelector("[role='dialog']")) return;
      setIsFlashcardWorkspaceOpen(false);
      setIsQuizWorkspaceOpen(false);
      setIsNotesWorkspaceOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [anyOpen]);
  return (
    <section aria-labelledby="study-tools-title" className="space-y-5">
      <div>
        <h2 id="study-tools-title" className="text-lg font-semibold tracking-tight">Como você quer estudar?</h2>
        <p className="mt-1 text-sm text-muted-foreground">Escolha uma ferramenta vinculada a este estudo.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {tools.map((tool) => {
          const Icon = toolIcons[tool.id];
          return (
            <Card key={tool.id} className="gap-0 p-5 shadow-none">
              <span className="mb-5 flex size-10 items-center justify-center rounded-lg bg-secondary text-primary"><Icon className="size-5" strokeWidth={1.5} aria-hidden="true" /></span>
              <h3 className="text-base font-semibold">{tool.title}</h3>
              <p className="mt-2 min-h-10 text-sm leading-5 text-muted-foreground">{tool.description}</p>
              <CardContent className="mt-5 p-0"><Button type="button" variant="outline" className="w-full" disabled={tool.id !== "notes" && !hasStructuredContent} title={tool.id !== "notes" && !hasStructuredContent ? "Disponível após a análise do conteúdo" : undefined} onClick={() => { if (tool.id === "flashcards") setIsFlashcardWorkspaceOpen(true); if (tool.id === "quiz") setIsQuizWorkspaceOpen(true); if (tool.id === "notes") setIsNotesWorkspaceOpen(true); }}>Abrir</Button></CardContent>
            </Card>
          );
        })}
      </div>
      {!hasStructuredContent && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Flashcards e Quiz serão habilitados assim que o conteúdo estruturado deste estudo estiver disponível.
        </p>
      )}
      {isFlashcardWorkspaceOpen && <FlashcardWorkspace study={study} />}
      {isQuizWorkspaceOpen && <QuizWorkspace study={study} />}
      {isNotesWorkspaceOpen && <NotesWorkspace study={study} />}
      <SummaryList studyId={study.studyId} />
    </section>
  );
}
