import type { Metadata } from "next";
import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export const metadata: Metadata = { title: "Exam Studio — Editor de Prova" };

export default async function ExamStudioDetailPage({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  return (
    <ExamStudioShell
      title="Editor visual de prova"
      description="Edite título, instruções, ordem das questões, pontuação e confira a prévia segura."
      view="editor"
      examId={examId}
    />
  );
}
