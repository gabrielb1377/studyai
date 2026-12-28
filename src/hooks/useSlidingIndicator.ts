"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

/** Mede o item ativo dentro do contêiner e devolve o estilo do indicador (só transform é animado). */
export function useSlidingIndicator<T extends HTMLElement>(selector: string, key: unknown) {
  const ref = useRef<T>(null);
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const measure = () => {
      const active = container.querySelector<HTMLElement>(selector);
      if (!active) {
        setStyle({ opacity: 0 });
        return;
      }
      setStyle({ opacity: 1, width: active.offsetWidth, height: active.offsetHeight, transform: `translate(${active.offsetLeft}px, ${active.offsetTop}px)` });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [selector, key]);

  return { ref, style };
}
