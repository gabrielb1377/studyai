"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Gancho para uma API de TTS futura: devolve a URL do áudio narrado. Sem ele, usa a voz do navegador. */
export type AudioSummaryProvider = (text: string) => Promise<string>;

/** Remove marcação Markdown para a narração não soletrar símbolos. */
export function toNarration(markdown: string) {
  return markdown.replace(/```[\s\S]*?```/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`>|~-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function AudioSummary({ title, text }: { title: string; text: string }) {
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const [rate, setRate] = useState(1);
  const [supported, setSupported] = useState(false);
  const active = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    setSupported("speechSynthesis" in window);
    return () => { if (active.current) window.speechSynthesis?.cancel(); };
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

  return (
    <div role="group" aria-label={`Áudio-resumo de ${title}`} className="mt-3 flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => {
        if (state === "playing") { window.speechSynthesis.pause(); setState("paused"); }
        else if (state === "paused") { window.speechSynthesis.resume(); setState("playing"); }
        else speak(rate);
      }}>
        {state === "playing" ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        {state === "playing" ? "Pausar" : state === "paused" ? "Continuar" : "Ouvir resumo"}
      </Button>
      {state !== "idle" && (
        <Button type="button" size="sm" variant="ghost" onClick={() => { window.speechSynthesis.cancel(); setState("idle"); }}>
          <Square className="size-4" aria-hidden="true" />Parar
        </Button>
      )}
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        Velocidade
        <select value={rate} onChange={(event) => { const value = Number(event.target.value); setRate(value); if (state !== "idle") speak(value); }} className="h-9 rounded-md border bg-background px-2">
          {[0.75, 1, 1.25, 1.5].map((value) => <option key={value} value={value}>{value}×</option>)}
        </select>
      </label>
    </div>
  );
}
