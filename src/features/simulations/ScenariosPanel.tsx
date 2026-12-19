"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { GamificationApi } from "@/features/gamification/useGamification";
import { useModuleDocuments } from "@/features/future-modules/useModuleDocuments";
import { SCENARIOS, SCENARIO_DISCLAIMER, scoreScenario, type Scenario } from "./ScenarioSimulators";

export function ScenariosPanel({ game }: { game: GamificationApi }) {
  const attempts = useModuleDocuments("sim_scenario", "attempt");
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [savedId, setSavedId] = useState<string | null>(null);

  const complete = scenario ? scenario.steps.every((step) => choices[step.id]) : false;
  const score = useMemo(() => (scenario && savedId ? scoreScenario(scenario, choices) : null), [scenario, savedId, choices]);

  const choose = (next: Scenario) => {
    setScenario(next);
    setChoices({});
    setSavedId(null);
  };

  const submit = async () => {
    if (!scenario || !complete) return;
    const saved = await attempts.create({ kind: "attempt", title: scenario.title, content: { scenarioId: scenario.id, scenarioVersion: scenario.version, choices } });
    if (saved) {
      setSavedId(saved.id);
      await game.record("module_activity", `scenario:${saved.id}`);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Simuladores profissionais</CardTitle>
        <CardDescription>{SCENARIO_DISCLAIMER}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="grid gap-2 sm:grid-cols-2">
          {SCENARIOS.map((entry) => (
            <li key={entry.id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium break-words">{entry.title}</p>
                <Badge variant="secondary">{entry.field}</Badge>
              </div>
              <Button size="sm" variant={scenario?.id === entry.id ? "default" : "outline"} onClick={() => choose(entry)}>Abrir</Button>
            </li>
          ))}
        </ul>

        {scenario ? (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }} aria-label={scenario.title}>
            <p className="text-sm">{scenario.intro}</p>
            <p className="text-xs text-muted-foreground">Rubrica: {scenario.criteria.map((criterion) => criterion.label).join(" · ")}</p>
            {scenario.steps.map((step, index) => (
              <fieldset key={step.id} className="space-y-1" disabled={savedId !== null}>
                <legend className="text-sm font-medium">{index + 1}. {step.prompt}</legend>
                {step.options.map((option) => (
                  <label key={option.id} className="flex items-start gap-2 rounded-lg border p-2 text-sm">
                    <input type="radio" name={`${scenario.id}-${step.id}`} value={option.id} checked={choices[step.id] === option.id} onChange={() => setChoices({ ...choices, [step.id]: option.id })} className="mt-1" />
                    <span>{option.text}</span>
                  </label>
                ))}
              </fieldset>
            ))}
            {!savedId ? <Button type="submit" disabled={!complete || !game.ownerId}>Enviar decisões</Button> : null}
          </form>
        ) : null}

        {score && scenario ? (
          <section aria-label="Resultado" className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="scenario-result">
            <p className="font-semibold">Resultado: {score.total}/{score.max} ({score.percent}%) — {score.level}</p>
            <ul className="space-y-1">
              {score.byCriterion.map((criterion) => <li key={criterion.id}>{criterion.label}: {criterion.points}/{criterion.max}</li>)}
            </ul>
            <ol className="space-y-2">
              {score.steps.map((step, index) => (
                <li key={step.stepId}>
                  <p>Etapa {index + 1}: {step.points}/{step.maxPoints}. {step.feedback}</p>
                  <p className="text-muted-foreground">Justificativa: {step.justification}</p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {attempts.error ? <p role="alert" className="text-sm text-destructive">{attempts.error}</p> : null}

        <div>
          <h3 className="mb-1 text-sm font-medium">Tentativas salvas</h3>
          {attempts.documents.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma tentativa ainda.</p> : (
            <ul className="space-y-1 text-sm" data-testid="scenario-attempts">
              {attempts.documents.map((doc) => <li key={doc.id}>{doc.title} — {new Date(doc.createdAt).toLocaleString("pt-BR")}</li>)}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
