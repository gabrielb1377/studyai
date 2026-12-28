"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { AISettings, aiProviderOptions, type AISettingsState } from "@/features/ai/AISettings";
import type { AIManagerStatus } from "@/features/ai/AIProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function TutorModelMenu() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<AISettingsState>();
  const [status, setStatus] = useState<AIManagerStatus | null>();
  useEffect(() => {
    const sync = () => setSettings(AISettings.load());
    sync();
    window.addEventListener("studyai:ai-settings-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("studyai:ai-settings-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setStatus(undefined);
    void fetch("/api/ai/manager", { cache: "no-store", signal: controller.signal })
      .then(async response => response.ok ? await response.json() as AIManagerStatus : null)
      .then(value => { if (!controller.signal.aborted) setStatus(value); })
      .catch(() => { if (!controller.signal.aborted) setStatus(null); });
    return () => controller.abort();
  }, [open]);
  if (!settings) return null;
  const { provider, mode, models } = settings;
  const active = status?.providers?.find(item => item.provider === provider);
  const label = aiProviderOptions.find(item => item.id === provider)?.label;
  const field = "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3";
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button size="sm" variant="outline" aria-label="Escolher provedor e modelo">
        <span className="max-w-36 truncate">{mode === "automatic" ? "Automático" : models[provider] || label}</span><ChevronDown />
      </Button>
    </DialogTrigger>
    <DialogContent>
      <DialogTitle>Provedor e modelo</DialogTitle>
      <DialogDescription>Esta preferência também vale para as próximas conversas neste dispositivo.</DialogDescription>
      <label className="grid min-w-0 gap-2 text-sm">Provedor
        <select className={field} value={mode === "automatic" ? mode : provider} onChange={event => {
          const choice = aiProviderOptions.find(item => item.id === event.target.value);
          if (choice) AISettings.save(choice.id);
          AISettings.saveMode(choice ? "manual" : "automatic");
        }}>
          <option value="automatic">Automático</option>
          {aiProviderOptions.map(item => <option key={item.id} value={item.id} disabled={!item.available}>{item.label}</option>)}
        </select>
      </label>
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <span aria-hidden="true" className={`size-2 rounded-full ${active?.available ? "bg-emerald-500" : "bg-amber-500"}`} />
        {status === undefined ? "Verificando provedor…" : !active ? "Status indisponível" : active.available ? `Online · última latência ${Math.round(active.latencyMs)} ms` : "Sem chave ou indisponível"}
      </p>
      {mode === "manual" && (active?.available && active.models.length ?
        <label className="grid min-w-0 gap-2 text-sm">Modelo
          <select className={field} value={models[provider] ?? active.models[0].name} onChange={event => AISettings.saveModel(provider, event.target.value)}>
            {models[provider] && !active.models.some(m => m.name === models[provider]) && <option disabled value={models[provider]}>Modelo salvo indisponível</option>}
            {active.models.map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
          </select>
        </label> : <p role="status" className="text-sm text-muted-foreground">{status === undefined ? "Buscando modelos…" : "Modelos indisponíveis. Verifique a conexão e o provedor em Configurações."}</p>)}
    </DialogContent>
  </Dialog>;
}
