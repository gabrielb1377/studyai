import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export default function ExamStudioImportPage() {
  return (
    <ExamStudioShell
      title="Importar provas e questões"
      description="Extraia questões de PDF, DOCX, imagens, texto colado, JSON ou CSV com revisão assistida antes de salvar como rascunho."
      view="import"
    />
  );
}
