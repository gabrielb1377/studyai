"use client";

import { Medal } from "lucide-react";
import type { LiveLeaderboardEntry, LiveTeamStanding } from "./contracts";
import { LiveRoomLeaderboard, LiveRoomTeamStandings } from "./LiveRoomLeaderboard";
import { LiveStudyActions } from "./LiveStudyActions";

const placeStyles = [
  "border-amber-500/50 bg-amber-500/10",
  "border-slate-400/50 bg-slate-400/10",
  "border-orange-700/40 bg-orange-700/10",
];

export function LiveRoomPodium({
  leaderboard,
  teamStandings,
  study,
}: {
  leaderboard: LiveLeaderboardEntry[];
  teamStandings: LiveTeamStanding[] | null;
  /** Presente apenas para o participante em sala encerrada (ponte com o estudo). */
  study?: { ownerId: string; code: string; errorCount: number };
}) {
  const top = leaderboard.slice(0, 3);
  const winningTeam = teamStandings?.[0] ?? null;
  return (
    <div className="min-w-0 space-y-4" data-testid="live-podium">
      {winningTeam && (
        <p
          role="status"
          data-testid="live-winning-team"
          className="break-words rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm font-semibold"
        >
          Equipe campeã: {winningTeam.teamLabel} — {winningTeam.totalPoints} pts (média{" "}
          {String(winningTeam.averagePoints).replace(".", ",")} por integrante)
        </p>
      )}
      {top.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum participante pontuou nesta sala.</p>
      ) : (
        <ol className="grid gap-2 sm:grid-cols-3" aria-label="Pódio final">
          {top.map((entry, i) => (
            <li
              key={entry.participantId}
              data-testid="live-podium-place"
              className={`min-w-0 rounded-xl border p-3 text-center ${placeStyles[i]}`}
            >
              <Medal className="mx-auto size-5" aria-hidden="true" />
              <p className="mt-1 text-xs font-medium text-muted-foreground">{entry.rank}º lugar</p>
              <p className="break-words text-sm font-semibold">{entry.displayName}</p>
              <p className="text-base font-bold tabular-nums">{entry.points} pts</p>
            </li>
          ))}
        </ol>
      )}
      {teamStandings && <LiveRoomTeamStandings standings={teamStandings} title="Classificação das equipes" />}
      <LiveRoomLeaderboard entries={leaderboard} title="Classificação geral" />
      {study && <LiveStudyActions ownerId={study.ownerId} code={study.code} errorCount={study.errorCount} />}
    </div>
  );
}
