"use client";

import { useCallback, useEffect, useState } from "react";
import { Medal, Swords } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  ChampionshipDetail,
  ChampionshipsDashboard,
  ChampionshipStandingView,
} from "./championshipContracts";
import type { EligibleLiveExamVersion } from "./contracts";
import { LiveRoomApiError, LiveRoomClient } from "./LiveRoomClient";

function describeError(err: unknown): string {
  if (err instanceof LiveRoomApiError) {
    switch (err.code) {
      case "NOT_FOUND":
        return "Campeonato ou sala não encontrados.";
      case "ROOM_ALREADY_LINKED":
        return "Esta sala já pertence a um campeonato.";
      case "CHAMPIONSHIP_FINISHED":
        return "O campeonato já foi encerrado.";
      case "OPEN_STAGES":
        return "Encerre todas as etapas antes de finalizar o campeonato.";
      case "NO_STAGES":
        return "Adicione ao menos uma etapa antes de encerrar.";
      default:
        return "Não foi possível concluir a ação.";
    }
  }
  return "Não foi possível comunicar com o servidor.";
}

function Standings({ rows, title }: { rows: ChampionshipStandingView[]; title: string }) {
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h4 className="flex items-center gap-1.5 text-sm font-semibold">
        <Medal className="size-4 text-muted-foreground" aria-hidden="true" />
        {title}
      </h4>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma etapa encerrada com pontuação ainda.</p>
      ) : (
        <ol className="space-y-1.5" data-testid="championship-standings">
          {rows.map((row) => (
            <li
              key={`${row.rank}-${row.displayName}`}
              data-testid="championship-standing-row"
              className={`grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg border px-3 py-2 text-sm ${
                row.isSelf ? "border-primary/40 bg-primary/5" : "bg-muted/20"
              }`}
            >
              <span className="font-semibold tabular-nums">{row.rank}º</span>
              <span className="min-w-0 break-words">
                <span className="font-medium">{row.displayName}</span>
                {row.isSelf && <span className="ml-1.5 text-xs text-muted-foreground">(você)</span>}
                <span className="block text-xs text-muted-foreground">
                  {row.stageWins} vitória(s) · {row.correctCount} acerto(s) · {row.stagesPlayed} etapa(s)
                </span>
              </span>
              <span className="text-right font-semibold tabular-nums">
                {String(row.weightedPoints).replace(".", ",")} pts
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function LiveChampionshipPanel({
  ownerId,
  eligibleExams,
  onOpenRoom,
}: {
  ownerId: string;
  eligibleExams: EligibleLiveExamVersion[];
  onOpenRoom: (code: string) => void;
}) {
  const [dashboard, setDashboard] = useState<ChampionshipsDashboard | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChampionshipDetail | null>(null);
  const [title, setTitle] = useState("Campeonato");
  const [linkCode, setLinkCode] = useState("");
  const [weight, setWeight] = useState("1");
  const [newExam, setNewExam] = useState("");
  const [newTitle, setNewTitle] = useState("Etapa");
  const [newSeconds, setNewSeconds] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      setDashboard(await LiveRoomClient.championships(ownerId));
    } catch (err) {
      setError(describeError(err));
    }
  }, [ownerId]);

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        setDetail(await LiveRoomClient.championship(ownerId, id));
      } catch (err) {
        setError(describeError(err));
      }
    },
    [ownerId],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      return;
    }
    void loadDetail(activeId);
    const timer = window.setInterval(() => void loadDetail(activeId), 3000);
    return () => window.clearInterval(timer);
  }, [activeId, loadDetail]);

  useEffect(() => {
    setNewExam((prev) => prev || eligibleExams.find((e) => e.compatible)?.examVersionId || "");
  }, [eligibleExams]);

  const act = async (fn: () => Promise<unknown>, refreshId?: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await loadDashboard();
      if (refreshId) await loadDetail(refreshId);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const isHost = detail?.viewerRole === "host";
  const active = detail?.championship.status === "active";

  return (
    <section
      aria-labelledby="ex3c-championship-heading"
      data-testid="championship-panel"
      className="min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-5 lg:col-span-2"
    >
      <div>
        <h2 id="ex3c-championship-heading" className="flex items-center gap-1.5 text-base font-semibold">
          <Swords className="size-4 text-muted-foreground" aria-hidden="true" />
          Campeonatos
        </h2>
        <p className="text-xs text-muted-foreground">
          Encadeie várias salas em etapas. Só etapas encerradas entram na classificação geral.
        </p>
      </div>

      {error && (
        <p role="alert" className="break-words rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 text-sm text-destructive">
          {error}
        </p>
      )}

      {!activeId ? (
        <div className="space-y-4">
          <form
            className="flex min-w-0 flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                const created = await LiveRoomClient.createChampionship(ownerId, {
                  title: title.trim() || "Campeonato",
                  requestId: crypto.randomUUID(),
                });
                setActiveId(created.id);
              });
            }}
          >
            <label className="grid min-w-0 flex-1 gap-1.5 text-sm font-medium">
              Nome do campeonato
              <Input value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <Button type="submit" disabled={busy} data-testid="championship-create">
              Criar campeonato
            </Button>
          </form>

          {dashboard && dashboard.championships.length > 0 && (
            <ul className="space-y-2" data-testid="championship-list">
              {dashboard.championships.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="break-words font-medium">{c.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.viewerRole === "host" ? "Host" : "Participante"} · {c.stageCount} etapa(s) ·{" "}
                      {c.status === "finished" ? "Encerrado" : "Em andamento"}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => setActiveId(c.id)}>
                    Abrir campeonato
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : !detail ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando campeonato…
        </p>
      ) : (
        <div className="min-w-0 space-y-4" data-testid="championship-detail">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="break-words text-base font-semibold">{detail.championship.title}</h3>
              <Badge variant={active ? "secondary" : "default"}>{active ? "Em andamento" : "Encerrado"}</Badge>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setActiveId(null)}>
              Voltar aos campeonatos
            </Button>
          </div>

          <section aria-label="Etapas" className="space-y-2">
            <h4 className="text-sm font-semibold">Etapas ({detail.stages.length})</h4>
            {detail.stages.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma etapa vinculada.</p>
            ) : (
              <ol className="space-y-1.5" data-testid="championship-stages">
                {detail.stages.map((s) => (
                  <li
                    key={s.roomId}
                    data-testid="championship-stage-row"
                    className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      <span className="font-medium">
                        Etapa {s.stageOrder}: {s.roomTitle}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {s.roomStatus === "finished" ? "Encerrada" : "Em andamento"} · peso {String(s.weight).replace(".", ",")}
                      </span>
                    </span>
                    {s.roomCode && s.roomStatus !== "finished" && (
                      <Button type="button" size="sm" variant="outline" onClick={() => onOpenRoom(s.roomCode!)}>
                        Abrir sala
                      </Button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {isHost && active && (
            <div className="grid min-w-0 gap-3 rounded-lg border bg-muted/10 p-3 md:grid-cols-2">
              <form
                className="min-w-0 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const w = Number(weight);
                  void act(
                    () =>
                      LiveRoomClient.addChampionshipStage(ownerId, detail.championship.id, {
                        roomCode: linkCode,
                        ...(Number.isFinite(w) ? { weightMultiplier: w } : {}),
                      }),
                    detail.championship.id,
                  );
                }}
              >
                <h4 className="text-sm font-semibold">Vincular sala existente</h4>
                <select
                  aria-label="Sala para vincular"
                  className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm"
                  value={linkCode}
                  onChange={(e) => setLinkCode(e.target.value)}
                >
                  <option value="">Selecione uma sala</option>
                  {(dashboard?.linkableRooms ?? []).map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.title} · {r.code}
                    </option>
                  ))}
                </select>
                <label className="grid min-w-0 gap-1 text-xs font-medium">
                  Peso da etapa (0,1 a 10)
                  <Input value={weight} inputMode="decimal" onChange={(e) => setWeight(e.target.value)} />
                </label>
                <Button type="submit" size="sm" disabled={busy || !linkCode} data-testid="championship-link-stage">
                  Vincular etapa
                </Button>
              </form>

              <form
                className="min-w-0 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(
                    () =>
                      LiveRoomClient.addChampionshipStage(ownerId, detail.championship.id, {
                        newRoom: {
                          examVersionId: newExam,
                          title: newTitle.trim() || "Etapa",
                          questionDurationSeconds: Number(newSeconds),
                          requestId: crypto.randomUUID(),
                        },
                      }),
                    detail.championship.id,
                  );
                }}
              >
                <h4 className="text-sm font-semibold">Criar nova etapa</h4>
                <select
                  aria-label="Prova da nova etapa"
                  className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm"
                  value={newExam}
                  onChange={(e) => setNewExam(e.target.value)}
                >
                  {eligibleExams
                    .filter((x) => x.compatible)
                    .map((x) => (
                      <option key={x.examVersionId} value={x.examVersionId}>
                        {x.title} (v{x.versionNumber})
                      </option>
                    ))}
                </select>
                <Input aria-label="Nome da nova etapa" value={newTitle} maxLength={140} onChange={(e) => setNewTitle(e.target.value)} />
                <Input aria-label="Segundos por pergunta da etapa" type="number" min={10} max={120} value={newSeconds} onChange={(e) => setNewSeconds(e.target.value)} />
                <Button type="submit" size="sm" disabled={busy || !newExam} data-testid="championship-new-stage">
                  Criar etapa
                </Button>
              </form>
            </div>
          )}

          <Standings rows={detail.standings} title="Classificação geral" />

          {detail.podium && detail.podium.length > 0 && (
            <div data-testid="championship-podium" className="space-y-2">
              <Standings rows={detail.podium} title="Pódio do campeonato" />
            </div>
          )}

          {isHost && active && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              data-testid="championship-finish"
              onClick={() => void act(() => LiveRoomClient.finishChampionship(ownerId, detail.championship.id), detail.championship.id)}
            >
              Encerrar campeonato
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
