import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export default function ExamStudioApplicationsPage() {
  return (
    <ExamStudioShell
      title="Aplicações de provas"
      description="Crie salas de aplicação vinculadas a versões imutáveis publicadas, emita convites seguros e acompanhe participantes autorizados."
      view="applications"
    />
  );
}
