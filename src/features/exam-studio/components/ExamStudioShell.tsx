"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, BookOpen, ClipboardList, FileText, Radio, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/components/page-heading";
import { useAuth } from "@/features/account/AuthProvider";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";

import dynamic from "next/dynamic";
import { ToolSkeleton } from "@/components/ToolSkeleton";

const ExamListWorkspace = dynamic(() => import("./ExamListWorkspace").then((module) => module.ExamListWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });
const QuestionBankWorkspace = dynamic(() => import("./QuestionBankWorkspace").then((module) => module.QuestionBankWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });
const ExamEditorWorkspace = dynamic(() => import("./ExamEditorWorkspace").then((module) => module.ExamEditorWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });
const ExamImportWorkspace = dynamic(() => import("./ExamImportWorkspace").then((module) => module.ExamImportWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });
const ExamAIGeneratorWorkspace = dynamic(() => import("./ExamAIGeneratorWorkspace").then((module) => module.ExamAIGeneratorWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });
const ExamApplicationsWorkspace = dynamic(() => import("./ExamApplicationsWorkspace").then((module) => module.ExamApplicationsWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });
const ExamApplicationDetailWorkspace = dynamic(() => import("./ExamApplicationDetailWorkspace").then((module) => module.ExamApplicationDetailWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });
const LiveRoomWorkspace = dynamic(() => import("../live/LiveRoomWorkspace").then((module) => module.LiveRoomWorkspace), { ssr: false, loading: () => <ToolSkeleton /> });

export function ExamStudioShell({
  title,
  description,
  action,
  view,
  examId,
  applicationId,
  liveCode,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  view: "exams" | "questions" | "editor" | "import" | "ai" | "applications" | "application-detail" | "live";
  examId?: string;
  applicationId?: string;
  liveCode?: string;
}) {
  const pathname = usePathname();
  const auth = useAuth();
  const scope = SessionOperationManager.current();

  return (
    <div className="space-y-5">
      <PageHeading eyebrow="Exam Studio" title={title} description={description} action={action} />

      <nav aria-label="Navegação do Exam Studio" className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant={pathname === "/provas/studio" ? "default" : "ghost"}>
            <Link href="/provas/studio">
              <FileText className="mr-1.5 size-4" aria-hidden="true" />
              Provas
            </Link>
          </Button>
          <Button asChild size="sm" variant={pathname === "/provas/studio/questoes" ? "default" : "ghost"}>
            <Link href="/provas/studio/questoes">
              <BookOpen className="mr-1.5 size-4" aria-hidden="true" />
              Banco de questões
            </Link>
          </Button>
          <Button asChild size="sm" variant={pathname === "/provas/studio/importar" ? "default" : "ghost"}>
            <Link href="/provas/studio/importar">
              <Upload className="mr-1.5 size-4" aria-hidden="true" />
              Importar
            </Link>
          </Button>
          <Button asChild size="sm" variant={pathname === "/provas/studio/gerar-ia" ? "default" : "ghost"}>
            <Link href="/provas/studio/gerar-ia">
              <Sparkles className="mr-1.5 size-4" aria-hidden="true" />
              Gerar com IA
            </Link>
          </Button>
          <Button
            asChild
            size="sm"
            variant={pathname.startsWith("/provas/studio/aplicacoes") ? "default" : "ghost"}
          >
            <Link href="/provas/studio/aplicacoes">
              <ClipboardList className="mr-1.5 size-4" aria-hidden="true" />
              Aplicações
            </Link>
          </Button>
          <Button
            asChild
            size="sm"
            variant={pathname.startsWith("/provas/studio/ao-vivo") ? "default" : "ghost"}
          >
            <Link href="/provas/studio/ao-vivo">
              <Radio className="mr-1.5 size-4" aria-hidden="true" />
              Ao vivo
            </Link>
          </Button>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href="/provas">
            <ArrowLeft className="mr-1.5 size-4" aria-hidden="true" />
            Semana de Prova
          </Link>
        </Button>
      </nav>

      {auth.isLoading || scope.suspended ? (
        <p role="status" className="py-6 text-sm text-muted-foreground">Preparando sua sessão…</p>
      ) : !auth.session || scope.userId !== auth.session.user.id ? (
        <section className="space-y-3 rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">
            Entre na sua conta para criar provas, gerenciar o banco de questões, abrir aplicações e visualizar prévias do Exam Studio.
          </p>
          <Button asChild size="sm">
            <Link href="/conta">Abrir Conta</Link>
          </Button>
        </section>
      ) : (
        <div key={`${auth.session.user.id}:${scope.generation}:${view}:${examId ?? ""}:${applicationId ?? ""}`}>
          {view === "exams" && <ExamListWorkspace ownerId={auth.session.user.id} />}
          {view === "questions" && <QuestionBankWorkspace ownerId={auth.session.user.id} />}
          {view === "editor" && examId && <ExamEditorWorkspace examId={examId} ownerId={auth.session.user.id} />}
          {view === "import" && <ExamImportWorkspace ownerId={auth.session.user.id} />}
          {view === "ai" && <ExamAIGeneratorWorkspace ownerId={auth.session.user.id} />}
          {view === "applications" && (
            <Suspense fallback={<p role="status" className="py-4 text-sm text-muted-foreground">Carregando aplicações…</p>}>
              <ExamApplicationsWorkspace ownerId={auth.session.user.id} />
            </Suspense>
          )}
          {view === "application-detail" && applicationId && (
            <ExamApplicationDetailWorkspace applicationId={applicationId} ownerId={auth.session.user.id} />
          )}
          {view === "live" && <LiveRoomWorkspace ownerId={auth.session.user.id} initialCode={liveCode} />}
        </div>
      )}
    </div>
  );
}
