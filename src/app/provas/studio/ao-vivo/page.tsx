import { ExamStudioShell } from "@/features/exam-studio/components/ExamStudioShell";

export default async function ExamStudioLivePage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { code } = await searchParams;
  return (
    <ExamStudioShell
      title="Salas ao vivo"
      description="Crie salas síncronas com provas objetivas publicadas ou ingresse com o código da rodada em tempo real."
      view="live"
      liveCode={code}
    />
  );
}
