"use client";

import { useEffect, useRef, useState } from "react";
import { playAction,useSeason } from "@/features/gamification/localSeason";
import { Button } from "@/components/ui/button";
import { QuizService } from "@/features/quiz/QuizService";
import { ErrorNotebookStorage } from "@/features/learning/errors/ErrorNotebookStorage";
import { LearningService } from "@/features/learning/LearningService";
import { SummaryStorage } from "@/features/summaries/services/SummaryStorage";
import { StorageManager } from "@/lib/storage/StorageManager";
import type { StudyRecord } from "@/types/study-engine";
import type { QuizQuestion } from "@/types/quiz";
import { forecast, variant } from "./training";

function Critical({text}: {text:string}) {
  return <>{text.split(/(\b(?:sempre|exceto|nunca|incorreta|incorreto|inverso|apenas|salvo|nenhum|não)\b)/gi).map((part,i) =>
    i%2 ? <mark key={i}>{part}</mark> : part)}</>;
}

export function RealisticExam({studies}: {studies:readonly StudyRecord[]}) {
  const {data} = useSeason();
  const [bet,setBet] = useState(false);
  const wager = useRef("");
  const [bank,setBank] = useState<QuizQuestion[]>([]), [recent,setRecent] = useState(0);
  const [items,setItems] = useState<QuizQuestion[]>([]);
  const [date,setDate] = useState(""), [minutes,setMinutes] = useState(15);
  const [answers,setAnswers] = useState<Record<number,number>>({});
  const [flagged,setFlagged] = useState<number[]>([]);
  const [position,setPosition] = useState(0), [elapsed,setElapsed] = useState(0);
  const [stage,setStage] = useState<"setup"|"active"|"sheet"|"done">("setup");
  const [notice,setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef(0), finished = useRef(false);
  const active = stage === "active" || stage === "sheet";
  const load = async () => {
    const data = await QuizService.load();
    setBank(data.questions.filter(q => q.alternatives.length > 1 && q.alternatives[q.correctAnswer]).slice(0,50));
    setRecent(data.results.filter(r => Date.now()-Date.parse(r.completedAt)<7*86400000).reduce((n,r) => n+r.questionIds.length,0));
  };
  const names = new Map(studies.map(s => [s.studyId,s.subject || s.title]));
  const groups = [...new Set(bank.map(q => q.studyId))];
  const begin = async (clone:boolean) => {
    const summaries = clone ? await SummaryStorage.load() ?? [] : [];
    const questions = clone ? bank.map((q,i) => variant(q,summaries.find(s => s.studyId === q.studyId)?.content ?? "",i)) : bank;
    wager.current = "exam-" + crypto.randomUUID();
    if (bet) await playAction({type:"stake",id:wager.current});
    setItems(questions);setPosition(0);setElapsed(0);setAnswers({});setFlagged([]);setNotice("");
    start.current = Date.now();finished.current = false;
    setStage("active");
    dialog.current?.showModal();
    if (document.fullscreenEnabled) void document.documentElement.requestFullscreen().catch(() => {});
  };
  const correct = items.filter((q,i) => answers[i] === q.correctAnswer).length;
  const left = Math.max(0,minutes*60-elapsed);
  const finish = async () => {
    if (finished.current) return;
    finished.current = true; setStage("done");
    if (bet) {void playAction({type:correct/items.length >= .8 ? "win":"lose",id:wager.current});setBet(false);}
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    try {
      for (const studyId of new Set(items.map(q => q.studyId))) {
        const list = items.map((q,i) => ({q,i})).filter(({q}) => q.studyId === studyId);
        const errors = list.filter(({q,i}) => answers[i] !== q.correctAnswer);
        const result = QuizService.createResult(studyId,list.map(({q}) => q.id),list.length-errors.length,errors.length);
        await StorageManager.put("quizzes",{...result,kind:"result"});
        LearningService.enqueueActivity({type:"quiz",studyId,score:result.score,correctAnswers:result.correctAnswers,wrongAnswers:result.wrongAnswers});
        if (errors.length) await ErrorNotebookStorage.recordEntries(errors.map(({q,i}) => ({
          source:"quiz",studyId,sourceId:q.id,studyTitle:names.get(studyId),questionPrompt:q.question,
          wrongAnswer:q.alternatives[answers[i]] ?? "Em branco", correctAnswer:q.alternatives[q.correctAnswer],explanation:q.explanation,
        })));
      }
    } catch {setNotice("Não foi possível salvar todo o histórico local.");}
  };
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now()-start.current)/1000)),500);
    return () => window.clearInterval(timer);
  },[active]);
  useEffect(() => { if (active && !left) void finish(); });
  const q = items[position];
  const delta = forecast(bank.length,recent,date);
  return <details className="rounded-xl bg-card p-4 text-sm" onToggle={e => {if (e.currentTarget.open) void load();}}>
    <summary className="cursor-pointer font-semibold">Simulado realista</summary>
    {!bank.length ? <p className="py-2">Crie questões com o Pack do capítulo em Resumos para treinar aqui.</p> : <div className="studio-form mt-3 grid min-w-0 gap-3">
      <p>{bank.length} questões · {Math.floor(minutes*60/bank.length)} s por questão</p>
      <ul>{groups.map(id => <li key={id}>{names.get(id) ?? "Estudo"} · {bank.filter(q => q.studyId === id).length}</li>)}</ul>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <label>Tempo em minutos<input type="number" value={minutes} onChange={e => setMinutes(Math.max(1,Math.min(240,Math.round(+e.target.value || 1))))} /></label>
        <label>Data da prova<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      </div>
      {date && <p>{delta === undefined ? "Conclua um quiz para estimar o ritmo semanal." : `Com ${recent} questões por semana, você conclui ${Math.abs(delta)} dias ${delta >= 0 ? "antes" : "depois"} da prova.`}</p>}
      {data.xp >= 10 && <label className="flex gap-2"><input type="checkbox" checked={bet} onChange={e => setBet(e.target.checked)} />Apostar 10 XP · receba 20 ao acertar 80% ou mais</label>}
      <div className="flex flex-wrap gap-2"><Button onClick={() => void begin(false)}>Iniciar simulado</Button><Button variant="outline" onClick={() => void begin(true)}>Clonar dificuldade</Button></div>
      <p className="text-xs text-muted-foreground">O clone usa resumos do mesmo estudo. Sem alternativas novas, troca a ordem das opções.</p>
    </div>}
    <dialog ref={dialog} className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-auto bg-background p-4 text-foreground [overflow-wrap:anywhere]" onCancel={e => {if (active) {e.preventDefault();setStage("sheet");} else setStage("setup");}}>
      <div className="mx-auto max-w-2xl space-y-5 py-5">
        {active && <div className="flex flex-wrap justify-between gap-3"><strong>Questão {position+1} de {items.length}</strong><time className="tabular-nums">{Math.floor(left/60)}:{String(left%60).padStart(2,"0")}</time></div>}
        {stage === "active" && q && <>
          <h2 className="text-lg font-medium">{q.question}</h2>
          <div className="grid gap-2">{q.alternatives.map((v,i) => <button key={i} aria-pressed={answers[position] === i} className="rounded-xl border p-3 text-left aria-pressed:bg-primary aria-pressed:text-primary-foreground" onClick={() => setAnswers({...answers,[position]:i})}>{String.fromCharCode(65+i)} · {v}</button>)}</div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" aria-pressed={flagged.includes(position)} onClick={() => setFlagged(flagged.includes(position) ? flagged.filter(i => i !== position) : [...flagged,position])}>{flagged.includes(position) ? "Marcada para revisão" : "Revisar depois"}</Button>
            {position+1 < items.length && <Button onClick={() => setPosition(position+1)}>Próxima</Button>}
            <Button variant="outline" onClick={() => setStage("sheet")}>Cartão-resposta</Button>
          </div>
        </>}
        {stage === "sheet" && <>
          <h2 className="font-semibold">Cartão-resposta</h2>
          <div className="flex flex-wrap gap-2">{items.map((q,i) => <Button key={i} variant="outline" onClick={() => {setPosition(i);setStage("active");}}>{i+1} · {answers[i] === undefined ? "—" : String.fromCharCode(65+answers[i])} {flagged.includes(i) && "★"}</Button>)}</div>
          <p>{items.length-Object.keys(answers).length} em branco · {flagged.length} para revisar</p>
          <Button onClick={() => void finish()}>Entregar simulado</Button>
        </>}
        {stage === "done" && <>
          <h2 className="text-xl font-semibold">Nota {Math.round(100*correct/items.length)}% · {correct}/{items.length}</h2>
          <p>Tempo médio de {Math.round(elapsed/items.length)} s por questão</p>
          {notice && <p role="status">{notice}</p>}
          <Button onClick={() => {dialog.current?.close();setStage("setup");void load();}}>Voltar às provas</Button>
          {items.map((item,i) => <details key={i}>
            <summary className="cursor-pointer font-medium">{i+1}. <Critical text={item.question}/></summary>
            {item.alternatives.map((a,j) => <p key={j} className="py-1">{item.correctAnswer === j ? "✓ Correta" : "× Incorreta"} {answers[i] === j && "· sua escolha"} · <Critical text={a}/></p>)}
            <p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted p-3">{item.explanation || "Sem comentário do autor."}</p>
          </details>)}
        </>}
      </div>
    </dialog>
  </details>;
}
