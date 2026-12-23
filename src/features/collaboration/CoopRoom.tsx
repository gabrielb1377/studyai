"use client";

import { Ambient } from "@/features/workspace/components/Ambient";
import Link from "next/link";
import {useEffect,useState} from "react";
import { Button } from "@/components/ui/button";
import {useLocalPreference} from "@/features/preferences/local";
import {civilDay,weekStart} from "@/features/gamification/GamificationEngine";
import {CollaborationClient} from "./CollaborationClient";
import type {StudyRoomSnapshot} from "./types";

const tasks = ["Revisar 3 cartões","Corrigir um erro","Focar 10 min","Explicar um conceito","Marcar uma página","Resolver um quiz","Rever um grifo","Criar um cartão","Fazer check-in","Revisar fórmulas","Estudar em dupla","Rever um resumo","Testar SQL","Organizar um deck","Pausa consciente","Concluir o dia"];
export function CoopRoom({snapshot}:{snapshot:StudyRoomSnapshot}) {
  const day = civilDay(new Date()),room = snapshot.room.id;
  const [marks,mark] = useLocalPreference<number[]>("bingo:"+room+":"+weekStart(day),[]);
  const [until,setUntil] = useState(0), [now,setNow] = useState(0);
  const [message,setMessage] = useState("");
  const [records] = useLocalPreference<Record<string,{points:number}>>("arcade-records",{});
  const best = records["Demonstração/blitz"]?.points ?? 0;
  const total = Math.max(1,snapshot.members.length*snapshot.room.weeklyGoal);
  const damage = snapshot.checkins.length+snapshot.progress.filter(p => p.total && p.completed>=p.total && p.updatedAt.slice(0,10)>=weekStart(day)).length;
  const remaining = Math.max(0,total-damage);
  const fighters = snapshot.presence.filter(p => p.resourceId === "focus:pomodoro").map(p => p.name);
  const bingo = [0,1,2,3].some(n => [0,1,2,3].every(i => marks.includes(n*4+i)) || [0,1,2,3].every(i => marks.includes(n+i*4))) ||
    [[0,5,10,15],[3,6,9,12]].some(row => row.every(n => marks.includes(n)));
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) setUntil(0);
    },1000);
    return () => clearInterval(timer);
  },[until]);
  const timer = Math.max(0,Math.ceil((until-now)/1000));
  return <details className="rounded-xl bg-card p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Desafios da sala · {remaining ? "Chefe com "+remaining+" de "+total+" HP" : "Chefe vencido"}</summary>
    <div className="mt-3 grid min-w-0 gap-3">
      <progress value={remaining} max={total} aria-label="Vida do chefe da sala" className="w-full accent-primary"/>
      <p>Cada check-in ou atividade concluída na semana causa 1 de dano. A sala atualiza a cada 8 segundos.</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm"><Link href="/arcade?visitante=1&modo=boss&diario=1">Chefe diário</Link></Button>
        <Button asChild size="sm" variant="outline"><Link href={`/arcade?visitante=1&modo=blitz&rival=${best}`}>Fantasma · {best} pts</Link></Button>
        <Button size="sm" variant="outline" onClick={async () => {
          const url = location.origin + "/arcade?visitante=1&modo=blitz&rival=" + best;
          try {await navigator.clipboard.writeText(url);setMessage("Convite de duelo copiado.");} catch {setMessage(url);}
        }}>Copiar duelo 1×1</Button>
      </div>
      {message && <p className="break-all" role="status">{message}</p>}
      <details><summary className="cursor-pointer py-2 font-medium">Bingo semanal de revisão · {bingo ? "Bingo!" : marks.length+"/16"}</summary>
        <div className="grid grid-cols-4 gap-1">{tasks.map((text,i) => <button className="min-h-16 rounded-lg bg-muted p-1 text-xs [overflow-wrap:anywhere] aria-pressed:bg-primary aria-pressed:text-primary-foreground" key={i} aria-pressed={marks.includes(i)}
          onClick={() => mark(marks.includes(i) ? marks.filter(x=>x!==i) : [...marks,i])}>{text}</button>)}</div>
      </details>
      <h3 className="font-medium">Sala silenciosa</h3><Ambient/><p>Em Pomodoro · {fighters.join(", ") || "ninguém agora"}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => {
          const start = !until; const stopAt = start ? Date.now()+1500000 : 0;
          setUntil(stopAt);setNow(Date.now());
          window.dispatchEvent(new CustomEvent("studyai:room-focus",{detail:stopAt}));
          void CollaborationClient.heartbeat(room,"studying",start ? "focus:pomodoro" : undefined).catch(()=>setMessage("A presença não pôde ser atualizada."));
        }}>{until ? "Encerrar · "+Math.floor(timer/60)+":"+String(timer%60).padStart(2,"0") : "Focar por 25 min"}</Button>
      </div>
    </div>
  </details>;
}
