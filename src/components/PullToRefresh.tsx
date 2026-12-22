"use client";

import { useEffect, useRef, useState } from "react";

const THRESHOLD = 80;

/** Puxar para atualizar em telas de toque; só começa com a página no topo e fora de modais. */
export function PullToRefresh({ onRefresh }: { onRefresh: () => unknown }) {
  const [state, setState] = useState<"idle" | "ready" | "loading">("idle");
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    // Sem isto o navegador móvel recarrega a página inteira no mesmo gesto.
    const previousOverscroll = document.documentElement.style.overscrollBehaviorY;
    document.documentElement.style.overscrollBehaviorY = "contain";
    let startY: number | null = null;
    let pulled = 0;
    const start = (event: TouchEvent) => {
      pulled = 0;
      startY = window.scrollY <= 0 && !document.querySelector("[role='dialog']") ? event.touches[0].clientY : null;
    };
    const move = (event: TouchEvent) => {
      if (startY === null) return;
      pulled = event.touches[0].clientY - startY;
      setState((current) => current === "loading" ? current : pulled > THRESHOLD ? "ready" : "idle");
    };
    const end = () => {
      if (startY === null || pulled <= THRESHOLD) return;
      startY = null;
      setState("loading");
      void Promise.resolve(refresh.current()).catch(() => undefined).finally(() => setState("idle"));
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end);
    return () => {
      document.documentElement.style.overscrollBehaviorY = previousOverscroll;
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
    };
  }, []);

  return (
    <p role="status" className={state === "idle" ? "sr-only" : "text-center text-xs text-muted-foreground"}>
      {state === "ready" ? "Solte para atualizar" : state === "loading" ? "Atualizando…" : ""}
    </p>
  );
}
