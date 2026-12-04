import type { Metadata } from "next";
import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export const metadata: Metadata = { title: "Exam Studio — Provas" };

export default function ExamStudioPage() {
  return (
    <ExamStudioShell
      title="Provas do Exam Studio"
      description="Crie rascunhos, organize questões aprovadas, revise pontos e confira a prévia do participante."
      view="exams"
    />
  );
}
