"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SessionChangedError, SessionOperationManager } from "@/features/account/SessionOperationManager";
import { academyLabels, type AcademyStudy } from "../../types";
import { courseMethods, validateCoursePlan, type CoursePlan } from "../course-plan";
import { StudioService } from "../service";
import type { StudioDocument } from "../types";

const modes: Record<CoursePlan["mode"], string> = {
  manual: "Manual",
  assisted: "Assistida por IA",
  hybrid: "Híbrida",
};
const selectClass = "min-h-10 w-full rounded-lg border border-input bg-background px-2 text-sm";

export function CoursePlanDialog({ study, onCreated }: { study: AcademyStudy; onCreated: (document: StudioDocument) => void }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const scope = useRef<ReturnType<typeof SessionOperationManager.current> | null>(null);
  const [plan, setPlan] = useState<CoursePlan>({
    title: study.title, mode: "manual", objective: "", method: "Exemplos", topicCount: 2, lessonsPerTopic: 1,
    examples: 2, exercises: 2, difficulty: "progressiva", assessment: "recuperação ativa",
    prerequisites: "", references: "", visuals: false,
  });
  const update = <K extends keyof CoursePlan,>(key: K, value: CoursePlan[K]) => setPlan((current) => ({ ...current, [key]: value }));

  const assertCurrent = () => {
    const active = SessionOperationManager.current();
    const expected = scope.current;
    if (!expected || active.suspended || active.generation !== expected.generation || active.userId !== expected.userId) {
      throw new SessionChangedError();
    }
  };

  async function submit() {
    if (submitting.current) return;
    setError("");
    try {
      assertCurrent();
      validateCoursePlan(plan);
      if (!preview) {
        setPreview(true);
        return;
      }
      submitting.current = true;
      setBusy(true);
      const document = await StudioService.createManualDocument(
        study, "document", "structured-lesson", undefined, "study-material", { plan, assertCurrent },
      );
      assertCurrent();
      setOpen(false);
      onCreated(document);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar o plano.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (submitting.current) return;
      if (next) scope.current = SessionOperationManager.current();
      setPreview(false);
      setError("");
      setOpen(next);
    }}>
      <DialogTrigger asChild><Button type="button" size="sm" variant="outline">Planejar curso</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{preview ? "Prévia da estrutura" : "Planejar curso"}</DialogTitle>
          <DialogDescription>{study.subject} · {study.topic} · {academyLabels.levels[study.level]} · {study.duration} min no estudo</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 text-sm" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          {preview ? (
            <section className="space-y-2" aria-label="Estrutura proposta">
              <h3 className="font-semibold">{plan.title}</h3>
              <p>{plan.objective}</p>
              <p className="text-muted-foreground">{modes[plan.mode]} · {plan.method} · {plan.topicCount} temas e {plan.topicCount * plan.lessonsPerTopic} aulas</p>
              <ol className="list-decimal space-y-1 pl-5">
                {Array.from({ length: plan.topicCount }, (_, index) => (
                  <li key={index}>Tema {index + 1} · {plan.lessonsPerTopic} {plan.lessonsPerTopic === 1 ? "aula" : "aulas"}</li>
                ))}
              </ol>
              <p className="text-muted-foreground">Os títulos e as aulas poderão ser editados no Studio. Salvar a estrutura não consulta IA.</p>
            </section>
          ) : (
            <>
              <label className="grid gap-1">Nome do curso<Input required maxLength={120} value={plan.title} onChange={(event) => update("title", event.target.value)} /></label>
              <label className="grid gap-1">Objetivo de aprendizagem<Textarea required maxLength={400} rows={2} value={plan.objective} onChange={(event) => update("objective", event.target.value)} /></label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="grid gap-1">Modalidade
                  <select className={selectClass} value={plan.mode} onChange={(event) => update("mode", event.target.value as CoursePlan["mode"])}>
                    {Object.entries(modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1">Metodologia
                  <select className={selectClass} value={plan.method} onChange={(event) => update("method", event.target.value as CoursePlan["method"])}>
                    {courseMethods.map((value) => <option key={value}>{value}</option>)}
                  </select>
                </label>
              </div>
              <details className="border-t pt-3">
                <summary className="cursor-pointer font-medium">Configurações avançadas</summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {([
                    ["topicCount", "Temas", 1, 6], ["lessonsPerTopic", "Aulas por tema", 1, 4],
                    ["examples", "Exemplos por aula", 0, 5], ["exercises", "Exercícios por aula", 0, 5],
                  ] as const).map(([key, label, min, max]) => (
                    <label key={key} className="grid gap-1">{label}
                      <Input required type="number" min={min} max={max} value={plan[key]} onChange={(event) => update(key, Number(event.target.value))} />
                    </label>
                  ))}
                  <label className="grid gap-1">Dificuldade
                    <select className={selectClass} value={plan.difficulty} onChange={(event) => update("difficulty", event.target.value as CoursePlan["difficulty"])}>
                      {["progressiva", "básica", "intermediária", "avançada"].map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1">Avaliação
                    <select className={selectClass} value={plan.assessment} onChange={(event) => update("assessment", event.target.value as CoursePlan["assessment"])}>
                      {["recuperação ativa", "questões abertas", "prática"].map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1 sm:col-span-2">Pré-requisitos<Textarea rows={2} maxLength={400} value={plan.prerequisites} onChange={(event) => update("prerequisites", event.target.value)} /></label>
                  <label className="grid gap-1 sm:col-span-2">Referências indicadas pelo autor
                    <Textarea rows={2} maxLength={500} value={plan.references} onChange={(event) => update("references", event.target.value)} />
                  </label>
                  <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={plan.visuals} onChange={(event) => update("visuals", event.target.checked)} /> Sugerir fluxograma quando útil</label>
                </div>
              </details>
            </>
          )}
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <DialogFooter>
            {preview && <Button type="button" variant="outline" disabled={busy} onClick={() => setPreview(false)}>Voltar</Button>}
            <Button type="submit" disabled={busy}>{busy ? "Salvando…" : preview ? "Salvar e abrir no Studio" : "Revisar estrutura"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
