"use client";

import { RouteErrorState } from "@/components/route-states";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <RouteErrorState
      title="Não foi possível carregar os Módulos"
      description="Ocorreu um erro ao abrir os módulos de estudo. Tente novamente."
      onRetry={reset}
    />
  );
}
