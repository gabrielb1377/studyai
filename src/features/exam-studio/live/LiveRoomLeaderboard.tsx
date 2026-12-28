"use client";

import { Trophy, Users } from "lucide-react";
import type { LiveLeaderboardEntry, LiveTeamStanding } from "./contracts";

function formatSeconds(ms: number) {
  return `${(ms / 1000).toFixed(1).replace(".", ",")}s`;
}

export function LiveRoomTeamStandings({
  standings,
  title = "Placar por equipe",
}: {
  standings: LiveTeamStanding[];
  title?: string;
}) {
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h4 className="flex items-center gap-1.5 text-sm font-semibold">
        <Users className="size-4 text-muted-foreground" aria-hidden="true" />
        {title}
      </h4>
      <ol className="space-y-2" data-testid="live-team-standings">
        {standings.map((team) => (
          <li
            key={team.teamKey}
            data-testid="live-team-row"
            className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg border bg-muted/20 px-3 py-2 text-sm"
          >
            <span className="font-semibold tabular-nums">{team.rank}º</span>
            <span className="min-w-0 break-words">
              <span className="font-medium">{team.teamLabel}</span>
              <span className="block text-xs text-muted-foreground">
                {team.memberCount} integrante(s) · média {String(team.averagePoints).replace(".", ",")} pts/integrante
              </span>
            </span>
            <span className="text-right font-semibold tabular-nums">{team.totalPoints} pts</span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">
        Vence a equipe com maior média por integrante (desempate: maior total e menor tempo nos acertos).
      </p>
    </section>
  );
}

export function LiveRoomLeaderboard({
  entries,
  limit,
  showRound = false,
  title = "Ranking",
}: {
  entries: LiveLeaderboardEntry[];
  limit?: number;
  showRound?: boolean;
  title?: string;
}) {
  const visible = limit ? entries.slice(0, limit) : entries;
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h4 className="flex items-center gap-1.5 text-sm font-semibold">
        <Trophy className="size-4 text-muted-foreground" aria-hidden="true" />
        {title}
      </h4>
      <ol className="space-y-1.5" data-testid="live-leaderboard">
        {visible.map((entry) => (
          <li
            key={entry.participantId}
            data-testid="live-leaderboard-row"
            data-self={entry.isSelf ? "true" : undefined}
            className={`grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg border px-3 py-2 text-sm ${
              entry.isSelf ? "border-primary/40 bg-primary/5" : "bg-muted/20"
            }`}
          >
            <span className="font-semibold tabular-nums">{entry.rank}º</span>
            <span className="min-w-0 break-words">
              <span className="font-medium">{entry.displayName}</span>
              {entry.isSelf && <span className="ml-1.5 text-xs text-muted-foreground">(você)</span>}
              {entry.teamLabel && <span className="block text-xs text-muted-foreground">{entry.teamLabel}</span>}
              {showRound && entry.roundPoints !== null && (
                <span className="block text-xs text-muted-foreground" data-testid="live-round-points">
                  Rodada: +{entry.roundPoints} pts
                  {entry.roundPoints > 0
                    ? ` (base ${entry.roundBasePoints} + velocidade ${entry.roundSpeedBonus}${
                        entry.roundResponseTimeMs !== null ? ` · ${formatSeconds(entry.roundResponseTimeMs)}` : ""
                      })`
                    : ""}
                </span>
              )}
            </span>
            <span className="text-right font-semibold tabular-nums">{entry.points} pts</span>
          </li>
        ))}
      </ol>
      {limit && entries.length > limit && (
        <p className="text-xs text-muted-foreground">Mostrando os {limit} primeiros de {entries.length}.</p>
      )}
    </section>
  );
}
