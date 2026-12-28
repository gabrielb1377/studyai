"use client";

import { useEffect, useRef, useState } from "react";
import { AIClient } from "@/features/ai/AIClient";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import { Pause, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";

export type AudioSummaryProvider = (text: string) => Promise<string>;
export const narrateWithKey: AudioSummaryProvider = async text => {
  const owner = SessionOperationManager.current().userId;
  if (!owner || text.length > 3000) throw Error("Voz local");
  const op = SessionOperationManager.start(owner);
  try {
    const result = await AIClient.request<{data:string}>("/api/ai/narration",{text},"Narração indisponível.",
      {signal:op.signal,headers:{"x-studyai-session-user":owner}});
    if (op.signal.aborted) throw Error("Sessão encerrada");
    return URL.createObjectURL(new Blob([Uint8Array.from(atob(result.data),c => c.charCodeAt(0))],{type:"audio/wav"}));
  } finally { op.release(); }
};

/** Remove marcação Markdown para a narração não soletrar símbolos. */
export function toNarration(markdown: string) {
  return markdown.replace(/```[\s\S]*?```/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`>|~-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function AudioSummary({ title, text }: { title: string; text: string }) {
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const [rate, setRate] = useState(1);
  const [supported, setSupported] = useState(false);
  const [api,setApi] = useState(false);
  const [pending,setPending] = useState(false);
  const [notice,setNotice] = useState("");
  const remote = useRef<HTMLAudioElement | null>(null);
  const ticket = useRef(0);
  const release = () => {
    const audio = remote.current;
    if (audio) {audio.onended = null; audio.onerror = null; audio.pause(); URL.revokeObjectURL(audio.src); remote.current = null;}
  };
  const active = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    setSupported("speechSynthesis" in window);
    const invalidate = () => {ticket.current += 1;};
    return () => { invalidate(); release(); if (active.current) window.speechSynthesis?.cancel(); };
  }, []);

  if (!supported) return null;

  const speak = (nextRate: number) => {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(toNarration(text));
    utterance.lang = "pt-BR";
    utterance.rate = nextRate;
    utterance.onend = () => { if (active.current === utterance) setState("idle"); };
    active.current = utterance;
    window.speechSynthesis.speak(utterance);
    setState("playing");
  };

  const begin = async () => {
    setNotice("");
    if (!api) { speak(rate); return; }
    const id = ++ticket.current;
    setPending(true);
    const fallback = () => {
      if (ticket.current !== id) return;
      ticket.current++; setPending(false); release(); setNotice("API indisponível ou resumo longo. Usando a voz do navegador."); speak(rate);
    };
    try {
      const url = await narrateWithKey(toNarration(text));
      if (id !== ticket.current) { URL.revokeObjectURL(url); return; }
      const audio = remote.current = new Audio(url);
      audio.onended = () => { release(); setState("idle"); };
      audio.onerror = fallback; audio.playbackRate = rate;
      await audio.play();
      if (ticket.current === id) setState("playing");
    } catch { fallback(); } finally { if (ticket.current === id) setPending(false); }
  };
  return (
    <div role="group" aria-label={`Áudio-resumo de ${title}`} className="mt-3 flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" disabled={pending} variant="outline" onClick={() => {
        if (state === "playing") { if (remote.current) remote.current.pause(); else window.speechSynthesis.pause(); setState("paused"); }
        else if (state === "paused") { if (remote.current) void remote.current.play(); else window.speechSynthesis.resume(); setState("playing"); }
        else void begin();
      }}>
        {state === "playing" ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        {pending ? "Preparando voz…" : state === "playing" ? "Pausar" : state === "paused" ? "Continuar" : "Ouvir resumo"}
      </Button>
      {state !== "idle" && (
        <Button type="button" size="sm" variant="ghost" onClick={() => { release(); window.speechSynthesis.cancel(); setState("idle"); }}>
          <Square className="size-4" aria-hidden="true" />Parar
        </Button>
      )}
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        Velocidade
        <select value={rate} onChange={(event) => { const value = Number(event.target.value); setRate(value); if (remote.current) remote.current.playbackRate = value; else if (state !== "idle") speak(value); }} className="h-9 rounded-md border bg-background px-2">
          {[0.75, 1, 1.25, 1.5].map((value) => <option key={value} value={value}>{value}×</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={api} disabled={state !== "idle" || pending} onChange={e => setApi(e.target.checked)} />Enviar ao Gemini TTS com minha chave · pode gerar custo</label>
      {notice && <p className="text-xs" role="status">{notice}</p>}
    </div>
  );
}
