import type { Metadata } from "next";
import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export const metadata: Metadata = { title: "Exam Studio — Banco de Questões" };

export default function ExamStudioQuestionsPage() {
  return (
    <ExamStudioShell
      title="Banco de questões"
      description="Crie, edite, aprove versões e reutilize questões nos 10 formatos suportados."
      view="questions"
    />
  );
}
