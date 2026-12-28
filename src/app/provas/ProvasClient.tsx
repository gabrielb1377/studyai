"use client";

import { useAuth } from "@/features/account/AuthProvider";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { RealisticExam } from "@/features/exam/RealisticExam";
import { ExamGapSummary } from "@/features/exam/ExamGapSummary";
import { ExamWorkspace } from "@/features/exam/ExamWorkspace";
import { useStudyEngine } from "@/features/study/hooks/useStudyEngine";

export function ProvasClient({ requestedExamId }: { requestedExamId?: string }) {
  const auth = useAuth();
  const { records: studies, isLoading, error } = useStudyEngine();

  const session = SessionOperationManager.current();
  if (auth.isLoading || isLoading || session.suspended) {
    return (
      <div className="flex h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">Carregando estudos...</p>
      </div>
    );
  }

  const sessionOwner = auth.session?.user.id ?? session.userId;

  return (
    <div className="min-w-0 space-y-5">
      {error ? (
        <p role="status" className="text-sm text-muted-foreground">
          Os estudos não puderam ser carregados agora. Seus vínculos existentes foram preservados.
        </p>
      ) : null}
      <ExamGapSummary key={`gaps-${session.generation}`} studies={studies} />
      <RealisticExam key={"training-" + session.generation} studies={studies} />
      <ExamWorkspace key={session.generation} studies={studies} sessionOwner={sessionOwner} requestedExamId={requestedExamId} />
    </div>
  );
}
