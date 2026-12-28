"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Health = {
  status: string;
  version: string;
  commit?: string;
  checks: { database: { available: boolean; schemaReady: boolean; latencyMs?: number } };
};
type Provider = { provider: string; available: boolean; latencyMs: number };

/** Verificação sob demanda: nada é consultado até a pessoa pedir. */
export function SystemDiagnostics() {
  const [health, setHealth] = useState<Health | null>(null);
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  const check = async () => {
    setState("loading");
    try {
      // /api/health responde 503 quando degradado, mas o corpo continua útil.
      const response = await fetch("/api/health", { cache: "no-store" });
      setHealth((await response.json()) as Health);
      const manager = await fetch("/api/ai/manager", { cache: "no-store" }).catch(() => null);
      setProviders(manager?.ok ? ((await manager.json()) as { providers: Provider[] }).providers : null);
      setState("idle");
    } catch {
      setState("error");
    }
  };

  return (
    <Card role="region" aria-label="Diagnóstico do sistema" className="gap-3 p-4 shadow-none sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Diagnóstico do sistema</h2>
        <Button type="button" size="sm" variant="outline" disabled={state === "loading"} onClick={() => void check()}>
          {state === "loading" ? "Verificando…" : "Verificar agora"}
        </Button>
      </div>
      {state === "error" && <p role="alert" className="text-sm text-destructive">Não foi possível consultar o servidor.</p>}
      {health && (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="type-caption">Versão / commit</dt><dd>{health.version}{health.commit ? ` · ${health.commit}` : " · commit não informado"}</dd></div>
          <div><dt className="type-caption">Banco de dados</dt><dd>{health.checks.database.available ? "Disponível" : "Indisponível"}{typeof health.checks.database.latencyMs === "number" ? ` · ${health.checks.database.latencyMs} ms` : ""}</dd></div>
          <div><dt className="type-caption">Schema</dt><dd>{health.checks.database.schemaReady ? "Pronto (schemaReady)" : "Pendente de migração"}</dd></div>
          <div><dt className="type-caption">Provedores de IA</dt><dd>{providers ? providers.map((item) => `${item.provider}: ${item.available ? `${Math.round(item.latencyMs)} ms` : "indisponível"}`).join(" · ") : "Entre na conta para consultar"}</dd></div>
        </dl>
      )}
    </Card>
  );
}
