"use client";

import { useEffect, useRef, useState } from "react";
import { Timer, Highlighter, MessageCircleQuestion, Layers, AudioLines, Palette } from "lucide-react";
import { useLayoutStore } from "@/hooks/use-layout-store";
import type { WorkspacePanelType } from "../types";

const items = [
  ["Pomodoro", Timer], ["Grifar", Highlighter], ["Explicar", MessageCircleQuestion],
  ["Flashcard", Layers], ["Áudio", AudioLines], ["Skins", Palette],
] as const;
export function ReadingDock({ open }: { open: (name: WorkspacePanelType) => void }) {
  const [hint, setHint] = useState("");
  const dock = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let changed = false;
    const scroll = (e: Event) => {
      const y = e.target instanceof HTMLElement ? e.target.scrollTop : window.scrollY;
      if (changed || y < 460 || !matchMedia("(min-width: 768px)").matches) return;
      const state = useLayoutStore.getState();
      if (!state.sidebarCompact) { changed = true; state.setSidebarCompact(true); }
    };
    window.addEventListener("scroll", scroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener("scroll", scroll, true);
      if (changed && localStorage.getItem("studyai:sidebar-compact") !== "true") useLayoutStore.getState().setSidebarCompact(false);
    };
  }, []);
  const choose = (name: typeof items[number][0]) => {
    setHint("");
    if (name === "Pomodoro") {
      const select = dock.current?.closest("[data-study-tools]")?.querySelector<HTMLSelectElement>("[data-pomodoro]");
      select?.scrollIntoView({ block: "center" });
      select?.focus({ preventScroll: true });
      return;
    }
    if (name === "Skins") { window.location.assign("/configuracoes#skins"); return; }
    if (name === "Áudio") { open("summaries"); return; }
    const menu = document.querySelector<HTMLButtonElement>(`[data-reader-action="${name}"]`);
    if (menu) menu.click();
    else if (name === "Flashcard") open("flashcards");
    else if (name === "Explicar") open("tutor");
    else setHint("Selecione um trecho do material para grifar.");
  };
  return <div ref={dock} className="lecture-dock content-fade sticky top-[4.25rem] z-20 mx-auto w-fit max-w-full rounded-2xl p-1">
    <div className="grid grid-cols-6" role="group" aria-label="Atalhos de leitura">
      {items.map(([name, Icon]) => <button type="button" key={name} title={name} aria-label={name === "Pomodoro" ? "Ajustar ciclos de foco" : name + " no leitor"}
        onPointerDown={e => e.preventDefault()} onClick={() => choose(name)}
        className="flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-medium transition-[background-color,transform] duration-150 hover:bg-accent motion-safe:active:scale-[0.97] min-[360px]:min-w-11 sm:px-3">
        <Icon className="size-[17px] shrink-0 text-primary" aria-hidden="true" /><span className="hidden lg:inline">{name}</span>
      </button>)}
    </div>
    {hint && <button className="block px-2 py-1 text-left text-xs" onClick={() => setHint("")}>{hint}</button>}
  </div>;
}
