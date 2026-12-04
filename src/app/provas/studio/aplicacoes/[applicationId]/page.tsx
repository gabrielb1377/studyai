import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export default async function ExamStudioApplicationDetailPage({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  const { applicationId } = await params;
  return (
    <ExamStudioShell
      title="Detalhes da aplicação"
      description="Gerencie o ciclo de vida, convites, códigos de acesso e participantes autorizados desta aplicação."
      view="application-detail"
      applicationId={applicationId}
    />
  );
}
