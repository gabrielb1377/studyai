import Link from "next/link";
import { BookOpen, GraduationCap, LayoutTemplate, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { academyLabels, type AcademyStudy } from "../types";

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });

export function AcademyStudyCard({ study, onGenerate, onOpenContent, onOpenProfessor, isGenerating }: {
  study: AcademyStudy;
  onGenerate: () => void;
  onOpenContent: () => void;
  onOpenProfessor: () => void;
  isGenerating: boolean;
}) {
  return (
    <li className="grid min-w-0 gap-4 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="min-w-0 space-y-3">
        {study.contents.length > 0 && <Badge variant="outline">Material gerado por IA</Badge>}
        <div className="space-y-1.5">
          <h3 className="text-base font-semibold leading-6">{study.title}</h3>
          <p className="text-sm text-muted-foreground">{study.subject}</p>
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <div><dt className="inline text-muted-foreground">Nível: </dt><dd className="inline font-medium">{academyLabels.levels[study.level]}</dd></div>
          <div><dt className="inline text-muted-foreground">Objetivo: </dt><dd className="inline font-medium">{academyLabels.goals[study.goal]}</dd></div>
        </dl>
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground"><span>Progresso inicial</span><span>{study.progress}%</span></div>
          <Progress value={study.progress} aria-label={`Progresso de ${study.title}`} />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>{study.duration} min</span>
          <span>{study.modules.length} módulos</span>
          <time dateTime={study.createdAt}>{dateFormatter.format(new Date(study.createdAt))}</time>
        </div>
        {study.generationError ? <p role="alert" className="rounded-xl bg-destructive/5 p-3 text-xs text-destructive">{study.generationError}</p> : null}
      </div>
      <div className="flex flex-wrap items-start gap-2 lg:justify-end">
        <Button variant="outline" onClick={onGenerate} disabled={isGenerating}><Sparkles />{isGenerating ? "Gerando..." : "Gerar"}</Button>
        {study.contents.length ? (
          <Button onClick={onOpenContent}><BookOpen />Abrir conteúdo</Button>
        ) : (
          <Button asChild variant="secondary">
            <Link href={`/academy/studio?estudo=${encodeURIComponent(study.id)}`}>
              <LayoutTemplate />Editar no Studio
            </Link>
          </Button>
        )}
        {study.contents.length ? <Button variant="secondary" onClick={onOpenProfessor}><GraduationCap />Abrir no Professor</Button> : null}
        {study.contents.length ? (
          <Button asChild variant="ghost">
            <Link href={`/academy/studio?estudo=${encodeURIComponent(study.id)}&conteudo=${encodeURIComponent(study.contents[0].id)}`}>
              <LayoutTemplate />Editar no Studio
            </Link>
          </Button>
        ) : null}
      </div>
    </li>
  );
}
