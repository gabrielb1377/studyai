"use client";

import { useEffect, useRef, useState } from "react";
import { playAction,useSeason } from "@/features/gamification/localSeason";
import { Ambient } from "./Ambient";
import { Timer } from "lucide-react";
import type { WorkspaceStudySession } from "../types";

export const POMODORO_PRESETS = { "25/5": { focus: 25 * 60, rest: 5 * 60 }, "50/10": { focus: 50 * 60, rest: 10 * 60 } } as const;
type Preset = keyof typeof POMODORO_PRESETS;

const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * Ciclos sobre a sessão de estudo existente: o tempo continua sendo contado e salvo por ela.
 * Só age quando um ciclo é escolhido; pausa ao esconder a aba e ao fim de cada bloco.
 */
export function PomodoroBar({ session, onPause }: { session?: WorkspaceStudySession; onPause: () => void }) {
  const [preset, setPreset] = useState<Preset | "off">("off");
  const [breakEndsAt, setBreakEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const blocks = useRef(0);
  const {data} = useSeason();
  const wager = "focus-" + session?.id;
  const running = session?.status === "active";
  const focusSeconds = session?.focusSeconds ?? 0;
  const plan = preset === "off" ? null : POMODORO_PRESETS[preset];

  useEffect(() => {
    if (!plan || !running) return;
    const onHidden = () => { if (document.visibilityState === "hidden") onPause(); };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [onPause, plan, running]);

  useEffect(() => {
    if (!plan) return;
    const done = Math.floor(focusSeconds / plan.focus);
    if (done <= blocks.current) return;
    blocks.current = done;
    if (session) {
      void playAction({type:"award",reward:{kind:"study_session",key:session.id + ":" + done*plan.focus,subject:session.subject ?? session.studyTitle,minutes:plan.focus/60}});
      if (plan.focus >= 3000) void playAction({type:"win",id:wager});
    }
    setBreakEndsAt(Date.now() + plan.rest * 1000);
    if (running) onPause();
  }, [focusSeconds, onPause, plan, running,session,wager]);

  useEffect(() => {
    if (!breakEndsAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [breakEndsAt]);

  const pip = useRef<Window | null>(null);
  const [fallback,setFallback] = useState(false);
  const [floating,setFloating] = useState(false);
  const pop = async () => {
    if (pip.current && !pip.current.closed) {pip.current.close();return;}
    if (fallback) {setFallback(false);setFloating(false);return;}
    try {
      const api = (window as Window & {documentPictureInPicture?:{requestWindow:(size:{width:number;height:number})=>Promise<Window>}}).documentPictureInPicture;
      if (!api) throw Error();
      const next = await api.requestWindow({width:280,height:124});
      pip.current = next;next.document.title = "StudyAI · Pomodoro";
      next.document.body.style.cssText = "margin:0;display:grid;place-items:center;min-height:100vh;background:#111827;color:white;font:600 24px system-ui";
      next.addEventListener("pagehide",()=>{pip.current=null;setFloating(false);},{once:true});
      setFloating(true);
    } catch {setFallback(true);setFloating(true);}
  };
  useEffect(() => () => { pip.current?.close(); },[]);
  const rest = breakEndsAt ? Math.max(0, Math.ceil((breakEndsAt - now) / 1000)) : 0;

  const remaining = rest > 0 ? "Pausa · "+clock(rest) : plan ? "Foco · "+clock(plan.focus - focusSeconds%plan.focus) : "";
  useEffect(() => {
    if (!plan) {pip.current?.close();setFallback(false);setFloating(false);}
    else if (floating && pip.current) pip.current.document.body.textContent = remaining;
  },[remaining,plan,floating]);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Timer className={running && plan ? "pomodoro-pulse size-3.5 text-primary" : "size-3.5"} aria-hidden="true" />
      <label className="flex items-center gap-2">
        Pomodoro
        <select
          data-pomodoro
          value={preset}
          onChange={(event) => {
            const value = event.target.value as Preset | "off";
            setPreset(value);
            setBreakEndsAt(null);
            blocks.current = value === "off" ? 0 : Math.floor(focusSeconds / POMODORO_PRESETS[value].focus);
          }}
          className="h-8 rounded-md border bg-background px-2"
        >
          <option value="off">Desligado</option>
          <option value="25/5">25 / 5</option>
          <option value="50/10">50 / 10</option>
        </select>
      </label>
      {plan && <>
        <Ambient />
        <button className="min-h-10 px-2 underline" onClick={() => void pop()}>{floating ? "Fechar miniatura" : "Minijanela"}</button>
        {fallback && <button className="fixed right-3 top-16 z-40 rounded-xl bg-card p-3 text-sm text-foreground shadow-md" onClick={() => void pop()} aria-label="Fechar cronômetro flutuante">{remaining} ×</button>}
      </>}
      {preset === "50/10" && session && focusSeconds < 60 && data.xp >= 10 && !data.wagers.includes(wager) &&
        <button className="min-h-10 underline" onClick={() => void playAction({type:"stake",id:wager})}>Apostar 10 XP · receba 20 ao concluir</button>}
      {plan && (
        <span role="status" className="tabular-nums">
          {rest > 0 ? `Pausa: ${clock(rest)}` : breakEndsAt && !running ? "Pausa concluída. Retome quando quiser." : `Faltam ${clock(plan.focus - (focusSeconds % plan.focus))} no bloco`}
        </span>
      )}
    </div>
  );
}
