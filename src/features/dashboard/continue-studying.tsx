"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StudyRecord } from "@/types/study-engine";
import { displayStudyTitle } from "@/features/study-generator/services/titleQuality";
import type { Material } from "@/types/material";
import { WorkspacePersistence, type StudyWorkspaceState } from "@/features/study/services/WorkspacePersistence";
import { useEffect, useState } from "react";

export function ContinueStudying({ records, materials }: { records: readonly StudyRecord[]; materials: readonly Material[] }) {
  const record = [...records].sort((a, b) => b.lastAccessedAt.localeCompare(a.lastAccessedAt))[0];
  const [workspace, setWorkspace] = useState<StudyWorkspaceState | null>(null);
  useEffect(() => {
    if (record) setWorkspace(WorkspacePersistence.load(record.studyId));
  }, [record]);
  const lastMaterial = materials.find((material) => material.id === workspace?.materialId && material.studyId === record?.studyId)
    ?? materials.find((material) => material.studyId === record?.studyId);
  const pdfState = lastMaterial ? workspace?.pdf[lastMaterial.id] : undefined;
  const chapter = record?.chapters?.[pdfState?.chapterIndex ?? 0];
  const remainingMinutes = record ? Math.max(0, Math.ceil((record.readingTimeMinutes ?? 0) * (100 - record.progress) / 100)) : 0;
  return (
    <section
      className="resume-paper relative isolate flex min-w-0 flex-col justify-center overflow-hidden rounded-2xl bg-card p-5 sm:p-7"
      aria-labelledby="continue-title"
    >
      <svg viewBox="0 0 240 200" fill="none" aria-hidden="true" className="pointer-events-none absolute -right-3 top-1/2 hidden w-[32%] max-w-52 -translate-y-1/2 sm:block">
        <path d="M8 110 123 42l111 59-114 69Z" stroke="var(--brand)" strokeDasharray="3 5"/>
        {[42,26,10].map((dy,i) => <g key={dy} transform={`translate(0 ${dy})`}>
          <path d="m29 86 88-54 96 44v7l-89 56-95-46Z" fill={["#3730A3","#4F46E5","#6366F1"][i]}/>
          <path d="m29 86 88-54 96 44-89 55Z" fill={i===2?"#E0E7FF":"#A5B4FC"} stroke="#818CF8"/>
        </g>)}
        <path d="m80 88 52 24m-39-32 34 16m-21-24 51 24" stroke="#6366F1" strokeWidth="4" strokeLinecap="round"/>
        <path d="m159 60 22 10-28 17-4-9-17-2Z" fill="#4F46E5"/>
      </svg>
      <div className="relative z-10 min-w-0 break-words sm:w-[68%]">
        <p className="type-eyebrow mb-3 text-primary">
          Continue de onde parou
        </p>
        {record ? (
          <>
        <p className="mb-2 text-xs text-muted-foreground">
          {record.subject}{record.semester ? <><span className="mx-1">/</span>{record.semester}</> : null}
        </p>
        <h2
          id="continue-title"
          className="text-2xl font-semibold tracking-tight sm:text-3xl"
        >
          {displayStudyTitle(record.title, lastMaterial?.name)}
        </h2>
        <div role="progressbar" aria-label="Progresso do tema em andamento" aria-valuenow={record.progress} aria-valuemin={0} aria-valuemax={100} className="mt-3 h-1.5 max-w-sm overflow-hidden rounded-full bg-muted">
          <div className="h-full origin-left rounded-full bg-primary transition-transform" style={{ transform: `scaleX(${record.progress / 100})` }} />
        </div>
        <dl className="mt-3 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
          <div><dt className="inline font-medium text-foreground">Último arquivo: </dt><dd className="inline">{lastMaterial?.name ?? "—"}</dd></div>
          <div><dt className="inline font-medium text-foreground">Última página: </dt><dd className="inline">{pdfState?.page ?? "—"}</dd></div>
          <div><dt className="inline font-medium text-foreground">Capítulo: </dt><dd className="inline">{chapter?.title ?? "—"}</dd></div>
          <div><dt className="inline font-medium text-foreground">Tempo restante: </dt><dd className="inline">{remainingMinutes} min</dd></div>
          <div className="sm:col-span-2"><dt className="inline font-medium text-foreground">Último acesso: </dt><dd className="inline">{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(record.lastAccessedAt))}</dd></div>
        </dl>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Button asChild size="lg">
            <a href={`/estudo?tema=${encodeURIComponent(record.studyId)}`}>
              Continuar estudando
              <ArrowRight className="size-4" />
            </a>
          </Button>
          <span className="text-xs text-muted-foreground">
            {record.progress}% concluído
          </span>
        </div>
          </>
        ) : (
          <>
            <h2 id="continue-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Nenhum tema em andamento
            </h2>
            <p className="mt-3 max-w-80 text-sm leading-6 text-muted-foreground">
              Importe um material para criar o primeiro estudo.
            </p>
            <Button asChild size="lg" className="mt-4">
              <Link href="/importar">Importar material<ArrowRight className="size-4" /></Link>
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
