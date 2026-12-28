"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { GamificationApi } from "@/features/gamification/useGamification";
import { SIMULATIONS, clampValues, defaultValues, runSimulation, toSvgPath, simulationById } from "./LabSimulations";

const W = 320;
const H = 180;

export function SimulationsPanel({ game }: { game: GamificationApi }) {
  const [simId, setSimId] = useState(SIMULATIONS[0].id);
  const sim = simulationById(simId) ?? SIMULATIONS[0];
  const [values, setValues] = useState<Record<string, number>>(() => defaultValues(sim));
  const [done, setDone] = useState<string | null>(null);

  const { result } = useMemo(() => runSimulation(sim.id, values), [sim.id, values]);
  const path = useMemo(() => toSvgPath(result.series, W, H), [result]);

  const select = (id: string) => {
    const next = simulationById(id) ?? SIMULATIONS[0];
    setSimId(next.id);
    setValues(defaultValues(next));
    setDone(null);
  };

  const finish = async () => {
    const day = new Date().toISOString().slice(0, 10);
    const response = await game.record("lab_activity", `lab:${sim.id}:${day}`, undefined);
    setDone(response ? (response.created ? `Exploração registrada: +${response.xp} XP.` : "Você já registrou esta simulação hoje.") : "Exploração concluída (progresso não pôde ser registrado agora).");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Laboratórios virtuais</CardTitle>
        <CardDescription>Simulações calculadas no seu aparelho, sem custo e sem rede. Os mesmos valores sempre dão o mesmo resultado.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="group" aria-label="Simulação" className="flex flex-wrap gap-2">
          {SIMULATIONS.map((entry) => (
            <Button key={entry.id} size="sm" variant={entry.id === sim.id ? "default" : "outline"} aria-pressed={entry.id === sim.id} onClick={() => select(entry.id)}>
              {entry.title}
            </Button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{sim.discipline} · {sim.description}</p>

        <div className="grid gap-3 sm:grid-cols-2">
          {sim.params.map((param) => (
            <div key={param.id} className="space-y-1">
              <label htmlFor={`sim-${param.id}`} className="block text-sm font-medium">
                {param.label}: <output htmlFor={`sim-${param.id}`}>{values[param.id]}</output> {param.unit}
              </label>
              <input
                id={`sim-${param.id}`}
                type="range"
                min={param.min}
                max={param.max}
                step={param.step}
                value={values[param.id]}
                onChange={(event) => setValues(clampValues(sim, { ...values, [param.id]: Number(event.target.value) }))}
                className="w-full min-w-0"
              />
            </div>
          ))}
        </div>

        <figure className="space-y-2">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="sim-title sim-desc" className="h-auto w-full max-w-lg rounded-lg border bg-background">
            <title id="sim-title">{`${sim.title}: ${result.yLabel} em função de ${result.xLabel}`}</title>
            <desc id="sim-desc">{result.caption}</desc>
            <path d={path} fill="none" stroke="currentColor" strokeWidth="2" className="text-primary" />
          </svg>
          <figcaption className="text-sm text-muted-foreground" data-testid="sim-caption">{result.caption}</figcaption>
        </figure>

        <dl className="grid gap-2 text-sm sm:grid-cols-2" data-testid="sim-outputs">
          {result.outputs.map((output) => (
            <div key={output.label} className="rounded-lg border p-2">
              <dt className="text-muted-foreground">{output.label}</dt>
              <dd className="font-semibold">{output.value}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => setValues(defaultValues(sim))}>Restaurar valores</Button>
          <Button onClick={() => void finish()} disabled={!game.ownerId}>Concluir exploração</Button>
          {done ? <p role="status" className="text-sm text-muted-foreground">{done}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
