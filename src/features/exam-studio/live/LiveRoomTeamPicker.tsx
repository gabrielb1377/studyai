"use client";

import type { LiveRoomState } from "./contracts";

export function LiveRoomTeamPicker({
  state,
  busy,
  onSelect,
}: {
  state: LiveRoomState;
  busy: boolean;
  onSelect: (teamKey: string) => void;
}) {
  const self = state.participants.find((p) => p.isSelf) ?? null;
  const isParticipant = state.viewerRole === "participant" && self !== null;
  return (
    <div className="space-y-3" data-testid="live-team-lobby">
      {isParticipant && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-semibold">Sua equipe</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {state.teams.map((team) => (
              <button
                key={team.key}
                type="button"
                disabled={busy}
                aria-pressed={self.teamKey === team.key}
                data-testid={`live-team-pick-${team.key}`}
                onClick={() => onSelect(team.key)}
                className={`min-w-0 break-words rounded-lg border px-2 py-2 text-sm font-medium transition-colors ${
                  self.teamKey === team.key ? "border-primary bg-primary/10" : "bg-background hover:bg-muted"
                }`}
              >
                {team.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Você pode trocar de equipe até o host iniciar a partida.</p>
        </fieldset>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {state.teams.map((team) => {
          const members = state.participants.filter((p) => p.teamKey === team.key);
          return (
            <section
              key={team.key}
              aria-label={team.label}
              data-testid={`live-team-members-${team.key}`}
              className="min-w-0 rounded-lg border bg-muted/20 p-3 text-sm"
            >
              <h4 className="font-semibold">
                {team.label} ({members.length})
              </h4>
              {members.length === 0 ? (
                <p className="text-xs text-muted-foreground">Sem integrantes.</p>
              ) : (
                <ul className="mt-1 space-y-0.5">
                  {members.map((m) => (
                    <li key={m.participantId} className="break-words">
                      {m.displayName}
                      {m.isSelf && <span className="ml-1.5 text-xs text-muted-foreground">(você)</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
