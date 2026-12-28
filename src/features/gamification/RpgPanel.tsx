"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { COSMETICS, MASCOTS, SKILL_TREE, adventureFor, cityBuildings, skillPoints, type GameProfileData } from "./RpgEngine";
import type { GamificationApi } from "./useGamification";

function usedPoints(owned: readonly string[]) {
  return SKILL_TREE.filter((node) => owned.includes(node.id)).reduce((total, node) => total + node.cost, 0);
}

export function RpgPanel({ game }: { game: GamificationApi }) {
  const { summary, profile, saveProfile } = game;
  const disciplines = useMemo(() => Object.keys(summary?.disciplineXp ?? {}).sort(), [summary]);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!summary) return <p role="status" className="text-sm text-muted-foreground">Carregando progresso…</p>;

  const discipline = chosen && disciplines.includes(chosen) ? chosen : (disciplines[0] ?? null);
  const simplified = profile.settings.simplifiedMode;
  const spentCoins = COSMETICS.filter((item) => profile.mascot.cosmetics.includes(item.id)).reduce((total, item) => total + item.cost, 0);
  const update = (next: GameProfileData) => void saveProfile(next);
  const owned = discipline ? (profile.skills[discipline] ?? []) : [];
  const points = discipline ? skillPoints(summary.disciplineXp[discipline] ?? 0) - usedPoints(owned) : 0;
  const buildings = cityBuildings(summary);
  const unlockedCount = buildings.filter((building) => building.unlocked).length;

  const toggleNode = (id: string) => {
    if (!discipline) return;
    update({ ...profile, skills: { ...profile.skills, [discipline]: [...owned, id] } });
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        O progresso aqui só avança com estudo real registrado. Não há compra com dinheiro nem sorteio de recompensas.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Mascote companheiro</CardTitle>
          <CardDescription>{MASCOTS.find((mascot) => mascot.id === profile.mascot.id)?.trait}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="grid gap-2 sm:grid-cols-2" aria-label="Mascotes">
            {MASCOTS.map((mascot) => {
              const locked = summary.level < mascot.unlockLevel;
              const active = profile.mascot.id === mascot.id;
              return (
                <li key={mascot.id} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    {mascot.name} {locked ? <span className="text-muted-foreground">(nível {mascot.unlockLevel})</span> : null}
                  </span>
                  <Button size="sm" variant={active ? "default" : "outline"} disabled={locked || active} aria-pressed={active} onClick={() => update({ ...profile, mascot: { ...profile.mascot, id: mascot.id, nickname: mascot.name } })}>
                    {active ? "Ativo" : "Escolher"}
                  </Button>
                </li>
              );
            })}
          </ul>
          <div>
            <p className="mb-2 text-sm font-medium">Acessórios (apenas visuais) — moedas livres: {Math.max(0, summary.coins - spentCoins)}</p>
            <ul className="flex flex-wrap gap-2">
              {COSMETICS.map((item) => {
                const has = profile.mascot.cosmetics.includes(item.id);
                const affordable = summary.coins - spentCoins >= item.cost;
                return (
                  <li key={item.id}>
                    <Button size="sm" variant="outline" disabled={has || !affordable} onClick={() => update({ ...profile, mascot: { ...profile.mascot, cosmetics: [...profile.mascot.cosmetics, item.id] } })}>
                      {item.name} · {has ? "adquirido" : `${item.cost} moedas`}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Árvore de habilidades por disciplina</CardTitle>
          <CardDescription>A cada 40 XP em uma disciplina você ganha 1 ponto. Habilidades orientam sugestões de estudo, não dão pontos extras.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {disciplines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Estude com uma disciplina informada para liberar sua primeira árvore.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Disciplina">
                {disciplines.map((entry) => (
                  <Button key={entry} size="sm" variant={entry === discipline ? "default" : "outline"} aria-pressed={entry === discipline} onClick={() => setChosen(entry)}>
                    {entry}
                  </Button>
                ))}
              </div>
              <p className="text-sm">Pontos disponíveis: <strong data-testid="skill-points">{points}</strong></p>
              <ul className="space-y-2">
                {SKILL_TREE.map((node) => {
                  const has = owned.includes(node.id);
                  const ready = !has && node.requires.every((required) => owned.includes(required)) && points >= node.cost;
                  return (
                    <li key={node.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                      <div>
                        <p className="font-medium">{node.title} <Badge variant="secondary">{node.cost} pt</Badge></p>
                        <p className="text-muted-foreground">{node.description}{node.requires.length ? ` Requer: ${node.requires.join(", ")}.` : ""}</p>
                      </div>
                      <Button size="sm" variant="outline" disabled={!ready} onClick={() => toggleNode(node.id)}>
                        {has ? "Desbloqueada" : "Desbloquear"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {discipline ? (
                <div>
                  <p className="mb-1 text-sm font-medium">Aventura da trilha “{discipline}”</p>
                  <ol className="space-y-1 text-sm">
                    {adventureFor(summary, discipline).map((chapter) => (
                      <li key={chapter.index} className={chapter.unlocked ? "" : "text-muted-foreground"}>
                        {chapter.index}. {chapter.title} — {chapter.unlocked ? "liberado" : `requer ${chapter.requiredXp} XP na trilha`}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{profile.city.name}</CardTitle>
          <CardDescription>{unlockedCount} de {buildings.length} construções liberadas por metas reais de estudo.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className={simplified ? "space-y-1 text-sm" : "grid gap-2 sm:grid-cols-2 lg:grid-cols-3"}>
            {buildings.map((building) => (
              <li key={building.id} className={simplified ? "" : "rounded-lg border p-3 text-sm"}>
                <p className="font-medium">{building.name} {building.unlocked ? <Badge>Liberada</Badge> : <Badge variant="secondary">Bloqueada</Badge>}</p>
                <p className="text-muted-foreground">{building.goal}</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
