"use client";

import { useState } from "react";
import { CreatorPanel } from "@/features/creator/CreatorPanel";
import { KnowledgePanel } from "@/features/knowledge/KnowledgePanel";
import { AIModesPanel } from "@/features/ai-modes/AIModesPanel";
import { GamificationPanel } from "@/features/gamification/GamificationPanel";
import { MinigamesPanel } from "@/features/gamification/MinigamesPanel";
import { RpgPanel } from "@/features/gamification/RpgPanel";
import { useGamification } from "@/features/gamification/useGamification";
import { MediaPanel } from "@/features/media/MediaPanel";
import { AcademicStudioPanel } from "@/features/studio-suites/AcademicStudioPanel";
import { DomainStudioPanel } from "@/features/studio-suites/DomainStudioPanel";
import { ScenariosPanel } from "@/features/simulations/ScenariosPanel";
import { SimulationsPanel } from "@/features/simulations/SimulationsPanel";
import { StudyLensPanel } from "@/features/simulations/StudyLensPanel";

type TabId = "progresso" | "minijogos" | "rpg" | "laboratorios" | "lens" | "cenarios" | "midia" | "ia" | "academico" | "tecnicos" | "conhecimento" | "criador";

const TABS: { id: TabId; label: string }[] = [
  { id: "progresso", label: "Progresso" },
  { id: "minijogos", label: "Minijogos" },
  { id: "rpg", label: "RPG e cidade" },
  { id: "laboratorios", label: "Laboratórios" },
  { id: "lens", label: "Study Lens" },
  { id: "cenarios", label: "Cenários" },
  { id: "midia", label: "Mídia" },
  { id: "ia", label: "Modos de IA" },
  { id: "academico", label: "Estúdio acadêmico" },
  { id: "tecnicos", label: "Estúdios técnicos" },
  { id: "conhecimento", label: "Segundo cérebro" },
  { id: "criador", label: "Editor de ferramentas" },
];

export function ModulesHub({ initialTab }: { initialTab?: string }) {
  const game = useGamification();
  const [tab, setTab] = useState<TabId>(TABS.some((entry) => entry.id === initialTab) ? (initialTab as TabId) : "progresso");

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Módulos de estudo</h1>
        <p className="text-sm text-muted-foreground">Jogos de revisão, progresso e ferramentas avançadas, todos vinculados ao seu estudo real.</p>
      </header>
      {game.error ? <p role="alert" className="text-sm text-destructive">{game.error}</p> : null}
      {!game.ownerId && !game.loading ? (
        <p role="status" className="text-sm text-muted-foreground">Entre na sua conta para registrar progresso. Os minijogos de demonstração funcionam sem conta.</p>
      ) : null}
      <div role="tablist" aria-label="Módulos" className="flex flex-wrap gap-2">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            id={`modules-tab-${entry.id}`}
            aria-selected={tab === entry.id}
            aria-controls={`modules-panel-${entry.id}`}
            onClick={() => setTab(entry.id)}
            className={`min-h-11 rounded-lg border px-4 text-sm focus-visible:ring-[3px] focus-visible:ring-ring/40 ${tab === entry.id ? "bg-accent font-semibold" : "text-muted-foreground"}`}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`modules-panel-${tab}`} aria-labelledby={`modules-tab-${tab}`}>
        {tab === "progresso" ? <GamificationPanel game={game} /> : null}
        {tab === "minijogos" ? <MinigamesPanel game={game} /> : null}
        {tab === "rpg" ? <RpgPanel game={game} /> : null}
        {tab === "laboratorios" ? <SimulationsPanel game={game} /> : null}
        {tab === "lens" ? <StudyLensPanel /> : null}
        {tab === "cenarios" ? <ScenariosPanel game={game} /> : null}
        {tab === "midia" ? <MediaPanel game={game} /> : null}
        {tab === "ia" ? <AIModesPanel game={game} /> : null}
        {tab === "academico" ? <AcademicStudioPanel game={game} /> : null}
        {tab === "tecnicos" ? <DomainStudioPanel game={game} /> : null}
        {tab === "conhecimento" ? <KnowledgePanel game={game} /> : null}
        {tab === "criador" ? <CreatorPanel game={game} /> : null}
      </div>
    </div>
  );
}
