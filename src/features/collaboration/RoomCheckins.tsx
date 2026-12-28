import { Button } from "@/components/ui/button";
import type { StudyRoomSnapshot } from "./types";

export function RoomCheckins({ snapshot, currentUserId, busy, onCheckin, onGoal }: {
  snapshot: StudyRoomSnapshot;
  currentUserId: string;
  busy: boolean;
  onCheckin: () => void;
  onGoal: (days: number) => void;
}) {
  const goal = snapshot.room.weeklyGoal;
  const today = new Date().toISOString().slice(0, 10);
  const done = snapshot.checkins.some((item) => item.userId === currentUserId && item.day === today);
  return (
    <section aria-label="Meta semanal da sala" className="space-y-3 rounded-xl bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Meta da semana</h2>
        {snapshot.currentRole === "admin" ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Dias por semana
            <select className="h-9 rounded-md border bg-background px-2 text-sm" value={goal} disabled={busy} onChange={(event) => onGoal(Number(event.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map((days) => <option key={days} value={days}>{days}</option>)}
            </select>
          </label>
        ) : <span className="text-xs text-muted-foreground">{goal} dias por semana</span>}
        <Button type="button" size="sm" disabled={busy || done} onClick={onCheckin}>{done ? "Check-in de hoje feito" : "Fazer check-in"}</Button>
      </div>
      <ul className="space-y-1">
        {[...snapshot.members].sort((a,b) => snapshot.checkins.filter(i => i.userId===b.userId).length - snapshot.checkins.filter(i => i.userId===a.userId).length).map((member,rank) => {
          const days = snapshot.checkins.filter((item) => item.userId === member.userId).length;
          const online = snapshot.presence.some((item) => item.userId === member.userId);
          return (
            <li key={member.userId} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{rank+1} · {member.name}{online ? " · ativo agora" : ""}</span>
              <span className="text-xs text-muted-foreground">{days} de {goal}{days >= goal ? " · meta cumprida" : ""}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
