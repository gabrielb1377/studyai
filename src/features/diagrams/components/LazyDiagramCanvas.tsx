"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

/** Carrega o renderizador de diagramas sob demanda, para aliviar o pacote inicial do Academy Studio. */
export const DiagramCanvas = dynamic(() => import("./DiagramCanvas").then((module) => module.DiagramCanvas), {
  ssr: false,
  loading: () => <Skeleton className="h-56 w-full" />,
});
