"use client";

import {useEffect,useState} from "react";
import {Button} from "@/components/ui/button";
import {LearningStorage} from "./LearningStorage";
import {calendarDay,replay} from "./replay";
import {useAuth} from "@/features/account/AuthProvider";
import type {LearningActivity} from "./types";

function downloadCard(month:string,slides:string[][]) {
  const canvas = document.createElement("canvas");
  canvas.width=1080;canvas.height=1350;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle="#111827";ctx.fillRect(0,0,1080,1350);
  ctx.fillStyle="#c7d2fe";ctx.font="600 46px system-ui";
  ctx.fillText("StudyAI  /  "+month,80,120);
  slides.forEach(([value,label],i) => {
    ctx.fillStyle="white";ctx.font="700 92px system-ui";ctx.fillText(value,80,305+i*257,925);
    ctx.fillStyle="#c7d2fe";ctx.font="40px system-ui";ctx.fillText(label,80,379+i*257,925);
  });
  const a = document.createElement("a");a.download="StudyAI-"+month+".png";a.href=canvas.toDataURL();a.click();
}
export function StudyReplay() {
  const [events,setEvents] = useState<LearningActivity[]>([]);
  const [open,setOpen] = useState(false);
  const [month,setMonth] = useState(()=>calendarDay(new Date()).slice(0,7));
  const [slide,setSlide] = useState(0);
  const {session,isLoading} = useAuth();
  useEffect(() => {
    let live = true;
    setEvents([]);
    if (!open || isLoading) return;
    const load = () => {void LearningStorage.load().then(p => {if (live) setEvents(p.activities);});};
    load();window.addEventListener("studyai:learning-updated",load);
    return () => {live=false;window.removeEventListener("studyai:learning-updated",load);};
  },[session?.user.id,open,isLoading]);
  const {heat,journal,slots,best,slides} = replay(events,new Date(),month);
  const max = Math.max(1,...heat.map(h => h.minutes+h.reviews));
  const [picked,setPicked] = useState(111);
  return <details className="min-w-0 rounded-xl bg-card p-4 text-sm" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Diário e retrospectiva mensal</summary>
    {open && <div className="mt-4 grid min-w-0 gap-4">
      <div><h3 className="mb-2 font-medium">Últimas 16 semanas</h3>
        <div className="grid max-w-xl grid-flow-col grid-rows-7 gap-1">
          {heat.map((v,i) => <button key={v.day} aria-label={`${v.day}, ${Math.round(v.minutes)} minutos, ${v.reviews} revisões`} aria-pressed={i===picked} onClick={()=>setPicked(i)}
            className="aspect-square w-full min-w-0 rounded-sm bg-primary aria-pressed:outline-2 aria-pressed:outline-offset-1" style={{opacity:i===picked ? 1 : .1+.9*Math.sqrt((v.minutes+v.reviews)/max)}}/>)}
        </div>
        <p className="mt-2">{heat[picked].day} · {Math.round(heat[picked].minutes)} min · {heat[picked].reviews} revisões</p>
      </div>
      <details><summary className="cursor-pointer">Replay de hoje · {journal.length} atividades</summary>
        <ol className="mt-2 max-h-52 space-y-2 overflow-auto">{journal.map(e => <li key={e.id} className="[overflow-wrap:anywhere]">
          {new Date(e.occurredAt).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})} · {e.topic} · {Math.round(e.durationMinutes)} min · {e.correctAnswers} acertos
        </li>)}</ol>
      </details>
      <label>Mês <input className="min-h-10 max-w-full rounded-lg bg-muted px-2" type="month" value={month} onChange={e=>{if(e.target.value) setMonth(e.target.value);}}/></label>
      <h3 className="font-medium">Pico cerebral · {best ? `${best.start}h–${best.start+4}h · ${Math.round(100*best.correct/best.total)}% em ${best.total} respostas` : "aguardando respostas"}</h3>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{slots.map(s => <div key={s.start}>{s.start}h–{s.start+4}h<progress className="block w-full accent-primary" aria-label={s.start+" horas"} value={s.correct} max={s.total || 1}/>{s.total ? s.correct+"/"+s.total : "—"}</div>)}</div>
      <div className="rounded-xl bg-muted p-5 text-center" aria-live="polite">
        <p className="text-xs">StudyAI · {month}</p>
        <div key={slide} className="season-reveal py-6"><p className="text-3xl font-semibold [overflow-wrap:anywhere]">{slides[slide][0]}</p>{slides[slide][1]}</div>
        <div className="flex flex-wrap justify-center gap-2"><Button variant="outline" size="sm" onClick={()=>setSlide((slide+3)%4)}>Anterior</Button><Button size="sm" onClick={()=>setSlide((slide+1)%4)}>Próximo · {slide+1}/4</Button></div>
      </div>
      <Button variant="outline" onClick={()=>downloadCard(month,slides)}>Baixar cartão do mês</Button>
    </div>}
  </details>;
}
