"use client";

import { useEffect, useState } from "react";
import { Bird } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocalPreference } from "@/features/preferences/local";
import { playAction,useSeason } from "./localSeason";
import { useCountUp } from "@/hooks/useCountUp";
import { prizes,stickers } from "./season";
import { dayNumber } from "./GamificationEngine";

export function SeasonPanel() {
  const {data,level,streak,pass,missions,day,month} = useSeason();
  const [track] = useLocalPreference("track","Faculdade");
  const mission = track === "Programação/SQL" ? ["lab_activity","Concluir desafio SQL","/lab"] :
    track === "Concurso" ? ["quiz_completed","Resolver um simulado","/provas"] :
    track === "Idiomas" ? ["flashcard_review","Praticar cartões","/estudo"] : ["study_session","Concluir um Pomodoro","/estudo"];
  const [goal,saveGoal] = useLocalPreference("daily-minutes",25);
  const [reveal,setReveal] = useState(false);
  const [tier,setTier] = useState(1);
  const [burst,setBurst] = useState(false);
  const xpCount = useCountUp(data.xp);
  const coinsCount = useCountUp(data.coins);
  const last = stickers[data.album.at(-1) ?? -1];
  useEffect(() => {
    if (!data.effects) return;
    let timer:number;
    const reward = () => {setBurst(true);clearTimeout(timer);timer = window.setTimeout(() => setBurst(false),600);};
    window.addEventListener("studyai:reward",reward);
    return () => {window.removeEventListener("studyai:reward",reward);clearTimeout(timer);};
  },[data.effects]);
  const canOpen = streak >= 3 && data.goals.includes(day) && (!data.chest || dayNumber(day)-dayNumber(data.chest)>=3);
  return <details className="relative min-w-0 rounded-2xl bg-card p-4 text-sm">
    <summary className="cursor-pointer font-medium tabular-nums">Missões e troféus · Nível {level.level} · {xpCount} XP · {coinsCount} moedas</summary>
    {burst && <span aria-hidden className="season-burst pointer-events-none absolute right-6 top-2 text-xl text-primary">✧ · ✦ · ✧</span>}
    <div className="mt-4 grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Bird aria-hidden className={data.medals.includes("Moldura de cobre") ? "size-10 rounded-full border-2 border-amber-700 p-1" : "size-8 text-primary"} />
        <div className="min-w-0"><strong>{data.medals.at(-1) ?? "Aprendiz"}</strong><p>{streak ? `${streak} dias de meta · continue assim` : "Complete sua primeira meta de foco"}</p></div>
        <label className="ml-auto">Meta <select className="min-h-10 max-w-full rounded bg-muted px-2" value={goal} onChange={e => saveGoal(+e.target.value)}>
          <option value={10}>Casual · 10 min</option><option value={25}>Regular · 25 min</option><option value={50}>Hardcore · 50 min</option>
        </select></label>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Experiência no nível" aria-valuemin={0} aria-valuemax={level.needed} aria-valuenow={level.into}>
        <div className="h-full origin-left bg-primary motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-out" style={{transform:`scaleX(${level.into/level.needed})`}} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2"><a className="underline" href={mission[2]}>{track} · {mission[1]} {data.events.some(e => e.day === day && e.kind === mission[0]) && "✓"}</a>
        {[missions[0],missions.at(-1)!].map(m => <div key={m.id} className="flex justify-between gap-2">
        <span>{m.period === "weekly" ? "Semana" : "Hoje"} · {m.title}</span><span>{m.claimed ? "✓" : m.progress+"/"+m.target}</span>
      </div>)}</div>
      <details><summary className="cursor-pointer py-1 font-medium">Árvore de habilidades e sala de troféus</summary>
        {Object.entries(data.skills).map(([name,s]) => {
          const score = s.right+Math.floor(s.minutes/3);
          return <div key={name} className="my-2 [overflow-wrap:anywhere]"><strong>{name.slice(8)}</strong> · {s.right} acertos · {Math.floor(s.minutes)} min
            <div className="flex flex-wrap items-center gap-2">{["Bronze","Prata","Ouro","Mestre"].map((rank,i) => <span key={rank} className={score >= [0,10,40,100][i] ? "font-medium text-primary" : "text-muted-foreground"}>{i ? "→ " : ""}{score >= [0,10,40,100][i] ? "● " : "○ "}{rank}</span>)}</div>
          </div>;
        })}
        <p className="my-2">{data.medals.join(" · ") || "Suas conquistas aparecem conforme você estuda."}</p>
        <p>Recorde de foco · {data.streakBest} dias · marcos em 7, 30, 100 e 365</p>
      </details>
      <details><summary className="cursor-pointer py-1 font-medium">Passe mensal · {pass}/30 · Álbum e inventário</summary>
        <div className="mt-3 grid gap-3">
          <div className="flex flex-wrap items-center gap-2"><select className="min-h-10 rounded bg-muted px-2" aria-label="Nível do passe" value={tier} onChange={e => setTier(+e.target.value)}>
            {Array.from({length:30},(_,i) => <option key={i} value={i+1}>Nível {i+1}</option>)}</select>
            <span>Free · {prizes[(tier-1)%prizes.length]} · Pro em prévia</span>
            <Button size="sm" disabled={tier>pass || data.claims.includes(month+"/"+tier)} onClick={() => void playAction({type:"pass",tier})}>Resgatar</Button>
          </div>
          <p>{data.fragments} fragmentos · {data.freezes} proteções · {data.packs} pacotes</p>
          <div className="flex flex-wrap gap-2">{([
            ["freeze","Proteção · 20 moedas",data.coins < 20],["craft","Forjar proteção · 12 fragmentos",data.fragments<12],
            ["boost","XP duplo por 30 min · 15 fragmentos",data.fragments < 15 || data.boosterUntil > Date.now()],
            ["chest","Baú de 3 dias",!canOpen],
          ] as const).map(([type,label,disabled]) => <Button key={type} variant="outline" className="h-auto min-h-10 whitespace-normal" size="sm" disabled={disabled} onClick={() => void playAction({type})}>{label}</Button>)}
            <Button size="sm" disabled={!data.packs} onClick={async () => {setReveal(false);if (await playAction({type:"open"})) setReveal(true);}}>Abrir pacote</Button>
          </div>
          {reveal && last && <p className="season-reveal text-center font-semibold" role="status">{last[2]} {last[0]} · {last[1]}</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{stickers.map(([name,rarity,symbol],i) => <div key={name} className="rounded-lg bg-muted p-2 text-center text-xs">
            {data.album.includes(i) ? <><span className="block text-2xl">{symbol}</span>{name} · {rarity}</> : "Por descobrir"}</div>)}</div>
          <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={data.effects} onChange={() => void playAction({type:"effects"})}/>Sons, vibração e confete</label>
        </div>
      </details>
    </div>
  </details>;
}
