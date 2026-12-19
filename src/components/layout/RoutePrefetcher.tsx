"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Rotas de estudo mais usadas; contratos de rota inalterados. */
export const PREFETCH_ROUTES = ["/", "/biblioteca", "/estudo", "/provas/studio", "/aprendizagem", "/tutor", "/modulos"] as const;

type ConnectionInfo = { saveData?: boolean; effectiveType?: string };

export function shouldPrefetch(connection?: ConnectionInfo): boolean {
  if (!connection) return true;
  return !connection.saveData && !["slow-2g", "2g"].includes(connection.effectiveType ?? "");
}

/** Pré-carrega as rotas de estudo em tempo ocioso, uma por vez, respeitando economia de dados. */
export function RoutePrefetcher() {
  const router = useRouter();
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: ConnectionInfo }).connection;
    if (!shouldPrefetch(connection)) return;
    let cancelled = false;
    const handles: number[] = [];
    const schedule = (callback: () => void) => {
      if (typeof window.requestIdleCallback === "function") handles.push(window.requestIdleCallback(callback, { timeout: 4000 }));
      else handles.push(window.setTimeout(callback, 1500));
    };
    const here = window.location.pathname;
    const queue = PREFETCH_ROUTES.filter((route) => route !== here);
    const next = () => {
      const route = queue.shift();
      if (cancelled || !route) return;
      router.prefetch(route);
      schedule(next);
    };
    schedule(next);
    return () => {
      cancelled = true;
      for (const handle of handles) {
        if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(handle);
        window.clearTimeout(handle);
      }
    };
  }, [router]);
  return null;
}
