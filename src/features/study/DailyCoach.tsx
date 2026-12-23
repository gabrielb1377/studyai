"use client";

import type { ReviewPage } from "./ReadingNotes";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorNotebookStorage } from "@/features/learning/errors/ErrorNotebookStorage";
import { FlashcardService } from "@/features/flashcards/FlashcardService";
import { SummaryStorage } from "@/features/summaries/services/SummaryStorage";
import { useLocalPreference } from "@/features/preferences/local";

async function plan() {
  const errors = (await ErrorNotebookStorage.load()).filter(e => e.status === "pending")
    .sort((a,b) => b.occurrences-a.occurrences || b.lastOccurredAt.localeCompare(a.lastOccurredAt));
  const due = (await FlashcardService.load()).filter(c => !c.nextReviewAt || Date.parse(c.nextReviewAt) <= Date.now())
    .sort((a,b) => b.wrongAnswers-a.wrongAnswers || (a.nextReviewAt ?? "").localeCompare(b.nextReviewAt ?? ""));
  const sheets = (await SummaryStorage.load() ?? []).filter(s => s.title.startsWith("Folha de revisão") || /[=∑±]/.test(s.content));
  return { errors, due, sheets };
}

export function DailyCoach() {
  const [data,setData] = useState<Awaited<ReturnType<typeof plan>>>();
  const [schedule] = useLocalPreference<ReviewPage[]>("review-pages",[]);
  const pages = schedule.filter(r => Date.parse(r.date) <= Date.now());
  const [minutes] = useLocalPreference("daily-minutes",25);
  useEffect(() => {
    let live = true;
    void plan().then(p => { if (live) setData(p); }).catch(() => {});
    return () => {live = false;};
  },[]);
  if (!data || !data.errors.length && !data.due.length && !data.sheets.length && !pages.length) return null;
  const {errors,due,sheets} = data;
  return <section className="min-w-0 rounded-xl bg-card p-4 text-sm [overflow-wrap:anywhere]">
    <h2 className="mb-1 font-semibold">Fila de hoje</h2>
    <p>{Math.min(15,minutes)} min · {errors[0]?.topic || "Revisão ativa"}{due.length > 0 && " + " + Math.min(5,due.length) + " cartões prioritários"}</p>
    {pages.map(r => <Link key={r.material + ":" + r.page} className="block py-2 underline" href={`/estudo?tema=${encodeURIComponent(r.studyId)}&arquivo=${encodeURIComponent(r.material)}&aba=material&pagina=${r.page}`}>Rever {r.title} · pág. {r.page}</Link>)}
    <details className="mt-2"><summary className="cursor-pointer py-2 font-medium text-primary">Falta 24h · roteiro de véspera</summary>
      <ol className="list-decimal space-y-3 pl-5">
        {!!errors.length && <li>Corrija os erros recorrentes{errors.slice(0,5).map(e => <details key={e.id}><summary className="cursor-pointer py-1">{e.occurrences}× · {e.questionPrompt}</summary>{e.correctAnswer} {e.explanation}</details>)}</li>}
        {!!sheets.length && <li>Revise fórmulas e folhas essenciais{sheets.slice(0,3).map(s => <details key={s.id}><summary className="cursor-pointer py-1">{s.title}</summary><p className="whitespace-pre-wrap">{s.content}</p></details>)}</li>}
        {!!due.length && <li>Finalize com os cartões pendentes{due.slice(0,5).map(c => <Link className="block py-1 underline" key={c.id} href={`/estudo?tema=${encodeURIComponent(c.studyId)}&aba=flashcards&card=${encodeURIComponent(c.id)}`}>{c.question}</Link>)}</li>}
      </ol>
    </details>
  </section>;
}
