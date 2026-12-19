"use client";

import { Flame, Medal, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { levelProgress } from "./GamificationEngine";
import type { GamificationApi } from "./useGamification";

export function GamificationPanel({ game }: { game: GamificationApi }) {
  const { summary, profile, saveProfile } = game;
  if (!summary) return <p role="status" className="text-sm text-muted-foreground">Carregando progresso…</p>;

  if (!profile.settings.gamificationVisible) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Progresso oculto</CardTitle>
          <CardDescription>
            Você optou por não ver XP, níveis e conquistas. O registro continua em segundo plano e você pode reativar quando quiser.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button onClick={() => void saveProfile({ ...profile, settings: { ...profile.settings, gamificationVisible: true } })}>Mostrar progresso</Button>
        </CardContent>
      </Card>
    );
  }

  const progress = levelProgress(summary.xp);
  const percent = Math.min(100, Math.round((progress.into / progress.needed) * 100));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Nível {summary.level}</CardTitle>
          <CardDescription>
            {summary.xp} XP no total · faltam {progress.next - summary.xp} XP para o nível {summary.level + 1}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div role="progressbar" aria-label="Progresso até o próximo nível" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-3 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
          </div>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Moedas (não monetárias)</dt>
              <dd className="text-lg font-semibold" data-testid="game-coins">{summary.coins}</dd>
            </div>
            <div>
              <dt className="flex items-center gap-1 text-muted-foreground"><Flame className="size-4" aria-hidden="true" />Sequência</dt>
              <dd className="text-lg font-semibold" data-testid="game-streak">{summary.streak.current} dia(s) · melhor {summary.streak.best}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Hoje</dt>
              <dd className="text-lg font-semibold">{summary.streak.activeToday ? "Estudo registrado" : "Ainda sem atividade"}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Target className="size-4" aria-hidden="true" />Missões</CardTitle>
          <CardDescription>As missões mudam todos os dias; o bônus é só em moedas e não afeta seu nível.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {summary.missions.map((mission) => (
              <li key={mission.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium">{mission.title} <Badge variant="secondary">{mission.period === "daily" ? "Diária" : "Semanal"}</Badge></p>
                  <p className="text-muted-foreground">{mission.progress}/{mission.target}</p>
                </div>
                {mission.claimed ? (
                  <Badge>Resgatada</Badge>
                ) : (
                  <Button size="sm" variant="outline" disabled={!mission.completed} onClick={() => void game.claim(mission.id)}>
                    Resgatar +{mission.bonusCoins}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Medal className="size-4" aria-hidden="true" />Conquistas</CardTitle>
          <CardDescription>Cada conquista é calculada a partir de atividades registradas no servidor.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2">
            {summary.achievements.map((achievement) => (
              <li key={achievement.id} className="rounded-lg border p-3 text-sm">
                <p className="font-medium">{achievement.title} {achievement.unlocked ? <Badge>Desbloqueada</Badge> : null}</p>
                <p className="text-muted-foreground">{achievement.description} ({achievement.value}/{achievement.target})</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Preferências</CardTitle>
          <CardDescription>Controle como o progresso aparece. Nada aqui muda suas regras de pontuação.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={() => void saveProfile({ ...profile, settings: { ...profile.settings, gamificationVisible: false } })}>
            Ocultar XP e conquistas
          </Button>
          <Button variant="outline" aria-pressed={profile.settings.simplifiedMode} onClick={() => void saveProfile({ ...profile, settings: { ...profile.settings, simplifiedMode: !profile.settings.simplifiedMode } })}>
            Modo simplificado: {profile.settings.simplifiedMode ? "ligado" : "desligado"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
