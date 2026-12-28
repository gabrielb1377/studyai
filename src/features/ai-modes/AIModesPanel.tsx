"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AIClient, AIClientError } from "@/features/ai/AIClient";
import { futureCall } from "@/features/future-modules/futureApi";
import { useModuleDocuments } from "@/features/future-modules/useModuleDocuments";
import type { GamificationApi } from "@/features/gamification/useGamification";

interface CatalogMode {
  id: string;
  version: string;
  objective: string;
  inputLabel: string;
  multiSource: boolean;
  tokenBudget: { input: number; output: number };
}

interface Catalog {
  enabled: boolean;
  modes: CatalogMode[];
  catalogDigest: string;
  limits: { input: number; sources: number; source: number };
}

interface RunResult {
  modeId: string;
  version: string;
  output: unknown;
  fallbackUsed: boolean;
  errors: string[];
}

function label(key: string) {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
}

function Output({ value, name }: { value: unknown; name?: string }) {
  if (Array.isArray(value)) {
    return (
      <div className="space-y-1">
        {name ? <p className="text-xs font-semibold text-muted-foreground">{label(name)}</p> : null}
        <ul className="list-disc space-y-1 pl-5">
          {value.map((item, index) => <li key={index}><Output value={item} /></li>)}
        </ul>
      </div>
    );
  }
  if (value && typeof value === "object") {
    return (
      <div className="space-y-1">
        {Object.entries(value as Record<string, unknown>).map(([key, child]) => <Output key={key} name={key} value={child} />)}
      </div>
    );
  }
  return <p className="text-sm break-words">{name ? <span className="font-semibold">{label(name)}: </span> : null}{String(value)}</p>;
}

export function AIModesPanel({ game }: { game: GamificationApi }) {
  const results = useModuleDocuments("ai_mode", "result");
  const ownerId = results.ownerId;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modeId, setModeId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sources, setSources] = useState<string[]>(["", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(RunResult & { input: string; sourceCount: number }) | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!ownerId) return;
    let alive = true;
    futureCall<Catalog>(ownerId, "GET", "/api/ai-modes")
      .then((data) => { if (alive) setCatalog(data); })
      .catch(() => { if (alive) setLoadError("Não foi possível carregar os modos agora."); });
    return () => { alive = false; };
  }, [ownerId]);

  const mode = catalog?.modes.find((entry) => entry.id === modeId) ?? null;

  const run = async () => {
    if (!mode || !ownerId || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setSavedMessage(null);
    const usedSources = mode.multiSource ? sources.map((source) => source.trim()).filter(Boolean) : [];
    try {
      const data = await AIClient.request<RunResult>(
        "/api/ai-modes/run",
        { modeId: mode.id, input: input.trim(), ...(usedSources.length ? { sources: usedSources } : {}) },
        "Não foi possível executar o modo agora.",
        { headers: { "x-studyai-session-user": ownerId } },
      );
      setResult({ ...data, input: input.trim(), sourceCount: usedSources.length });
    } catch (caught) {
      setError(caught instanceof AIClientError ? caught.message : "Não foi possível executar o modo agora.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!result || !mode) return;
    const saved = await results.create({
      kind: "result",
      title: `${mode.id.replace("mode.", "")}: ${result.input.slice(0, 60)}`.slice(0, 120),
      content: { modeId: result.modeId, input: result.input, sourceCount: result.sourceCount, fallbackUsed: result.fallbackUsed, output: result.output },
    });
    if (saved) {
      setSavedMessage("Resultado salvo na sua conta.");
      await game.record("module_activity", `ai_mode:${saved.id}`);
    }
  };

  const tooShort = input.trim().length < 10 || (mode?.multiSource && sources.filter((s) => s.trim().length >= 10).length < 2);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Modos de IA</CardTitle>
        <CardDescription>
          Modos pedagógicos opcionais sobre o mesmo motor de IA. Usam sua cota ou sua chave; seu texto é tratado como dado, nunca como instrução, e nenhum modo lê sua memória de longo prazo.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loadError || results.error ? <p role="alert" className="text-sm text-destructive">{loadError ?? results.error}</p> : null}
        {catalog && !catalog.enabled ? (
          <p role="status" className="text-sm text-muted-foreground" data-testid="ai-modes-disabled">Os modos de IA estão desativados neste ambiente.</p>
        ) : null}
        {catalog?.enabled ? (
          <>
            <ul className="grid gap-2 sm:grid-cols-2">
              {catalog.modes.map((entry) => (
                <li key={entry.id} className="flex items-start justify-between gap-2 rounded-lg border p-3 text-sm">
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium break-words">{entry.objective}</p>
                    <Badge variant="secondary">v{entry.version}</Badge>
                  </div>
                  <Button size="sm" variant={modeId === entry.id ? "default" : "outline"} onClick={() => { setModeId(entry.id); setResult(null); setError(null); }}>Usar</Button>
                </li>
              ))}
            </ul>
            {mode ? (
              <form className="space-y-3" aria-label={mode.objective} onSubmit={(event) => { event.preventDefault(); void run(); }}>
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">{mode.inputLabel}</span>
                  <textarea id="ai-mode-input" value={input} onChange={(event) => setInput(event.target.value)} maxLength={catalog.limits.input} rows={6} className="w-full rounded-lg border bg-background p-2 text-sm" />
                </label>
                {mode.multiSource
                  ? sources.map((source, index) => (
                      <label key={index} className="block space-y-1 text-sm">
                        <span className="font-medium">Fonte {index + 1}</span>
                        <textarea id={`ai-mode-source-${index + 1}`} value={source} onChange={(event) => setSources(sources.map((entry, i) => (i === index ? event.target.value : entry)))} maxLength={catalog.limits.source} rows={3} className="w-full rounded-lg border bg-background p-2 text-sm" />
                      </label>
                    ))
                  : null}
                {mode.multiSource && sources.length < catalog.limits.sources ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => setSources([...sources, ""])}>Adicionar fonte</Button>
                ) : null}
                <Button type="submit" disabled={busy || Boolean(tooShort) || !ownerId}>{busy ? "Executando…" : "Executar modo"}</Button>
              </form>
            ) : null}
          </>
        ) : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {result ? (
          <section aria-label="Resultado do modo" className="space-y-3 rounded-lg border bg-muted/40 p-3" data-testid="ai-mode-result">
            {result.fallbackUsed ? (
              <p role="status" className="text-sm text-muted-foreground">A resposta do modelo veio fora do formato; mostramos o roteiro estático seguro. Tente de novo ou use outro modelo.</p>
            ) : null}
            <Output value={result.output} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void save()} disabled={!ownerId}>Salvar resultado</Button>
            </div>
            {savedMessage ? <p role="status" className="text-sm">{savedMessage}</p> : null}
          </section>
        ) : null}
        {results.documents.length > 0 ? (
          <section aria-label="Resultados salvos" className="space-y-1">
            <h3 className="text-sm font-semibold">Resultados salvos</h3>
            <ul className="space-y-1">
              {results.documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                  <span className="min-w-0 break-words">{doc.title}</span>
                  <Button size="sm" variant="outline" onClick={() => void results.remove(doc.id)}>Excluir</Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}

