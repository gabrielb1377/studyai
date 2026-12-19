import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export default function ExamStudioAIGeneratePage() {
  return (
    <ExamStudioShell
      title="Gerar com IA e Correção Assistida"
      description="Crie rascunhos estruturados nos 10 formatos do Exam Studio, revise rubricas e teste correções determinísticas ou assistidas."
      view="ai"
    />
  );
}
