"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Clock, Copy, Play, Radio, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AnswerControl } from "../attempts/ExamAttemptWorkspace";
import type { AttemptAnswer } from "../attempts/contracts";
import { formatUnits, questionKindLabels } from "../labels";
import {
  computeRemainingSeconds,
  MAX_QUESTION_DURATION_SECONDS,
  MAX_TEAM_COUNT,
  MIN_QUESTION_DURATION_SECONDS,
  MIN_TEAM_COUNT,
  normalizeRoomCode,
  type LiveMatchMode,
  type LiveRoomState,
  type LiveRoomsDashboard,
  type LiveRoomStatus,
} from "./contracts";
import { LiveRoomApiError, LiveRoomClient } from "./LiveRoomClient";
import { LiveRoomLeaderboard, LiveRoomTeamStandings } from "./LiveRoomLeaderboard";
import { LiveChampionshipPanel } from "./LiveChampionshipPanel";
import { LiveRoomPodium } from "./LiveRoomPodium";
import { LiveRoomTeamPicker } from "./LiveRoomTeamPicker";

const statusLabels: Record<LiveRoomStatus, string> = {
  lobby: "Lobby",
  question_open: "Pergunta aberta",
  question_reveal: "Resposta revelada",
  finished: "Sala encerrada",
};

function describeLiveError(err: unknown): string {
  if (err instanceof LiveRoomApiError) {
    switch (err.code) {
      case "NOT_FOUND":
        return "Sala não encontrada ou acesso não autorizado.";
      case "ROOM_NOT_IN_LOBBY":
        return "Esta sala já foi iniciada ou encerrada; novas entradas não são permitidas após o lobby.";
      case "HOST_CANNOT_JOIN":
        return "Você é o host desta sala; abra a visualização de comando na lista de salas.";
      case "UNSUPPORTED_QUESTION_FORMAT":
        return "Apenas provas 100% compatíveis com correção objetiva determinística podem iniciar uma sala ao vivo.";
      case "QUESTION_EXPIRED":
        return "O tempo da pergunta já se encerrou no servidor.";
      case "QUESTION_NOT_OPEN":
        return "Esta rodada não está aberta para envio de respostas.";
      case "ALREADY_ANSWERED":
        return "Você já enviou sua resposta nesta rodada.";
      case "INVALID_ANSWER":
        return "Selecione ou preencha uma resposta válida antes de enviar.";
      case "TEAM_LOCKED":
        return "As equipes ficam travadas depois que a partida começa.";
      case "NOT_TEAM_MODE":
        return "Esta sala está no modo individual.";
      case "REVISION_CONFLICT":
        return "O estado da sala foi atualizado em outra ação; recarregue o estado atual.";
      default:
        return err.message;
    }
  }
  return "Não foi possível comunicar com o servidor.";
}

export function LiveRoomWorkspace({ ownerId, initialCode }: { ownerId: string; initialCode?: string }) {
  const [dashboard, setDashboard] = useState<LiveRoomsDashboard | null>(null);
  const [activeCode, setActiveCode] = useState<string | null>(() => normalizeRoomCode(initialCode) ?? null);
  const [roomState, setRoomState] = useState<LiveRoomState | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Host setup state
  const [selectedExamVersionId, setSelectedExamVersionId] = useState<string>("");
  const [roomTitle, setRoomTitle] = useState<string>("Sala ao vivo");
  const [durationSeconds, setDurationSeconds] = useState<string>("30");
  const [matchMode, setMatchMode] = useState<LiveMatchMode>("individual");
  const [teamCount, setTeamCount] = useState<number>(2);

  // Participant join state
  const [joinCodeInput, setJoinCodeInput] = useState<string>("");

  // Active question draft & clock sync state
  const [draftAnswer, setDraftAnswer] = useState<AttemptAnswer | undefined>(undefined);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const clockOffsetRef = useRef<number>(0);
  const lastQuestionIndexRef = useRef<number>(-1);
  const answerRequestKeyRef = useRef<string | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const data = await LiveRoomClient.dashboard(ownerId);
      setDashboard(data);
      setSelectedExamVersionId((prev) => {
        if (prev && data.eligibleExams.some((e) => e.examVersionId === prev)) return prev;
        return data.eligibleExams.find((e) => e.compatible)?.examVersionId ?? data.eligibleExams[0]?.examVersionId ?? "";
      });
    } catch (err) {
      setError(describeLiveError(err));
    }
  }, [ownerId]);

  const loadRoomState = useCallback(
    async (code: string) => {
      try {
        const next = await LiveRoomClient.getState(ownerId, code);
        const serverMs = Date.parse(next.room.serverNow);
        if (Number.isFinite(serverMs)) {
          clockOffsetRef.current = serverMs - Date.now();
        }
        if (lastQuestionIndexRef.current !== next.room.currentQuestionIndex) {
          lastQuestionIndexRef.current = next.room.currentQuestionIndex;
          setDraftAnswer(undefined);
          answerRequestKeyRef.current = null;
        }
        setRoomState(next);
        setRemainingSeconds(
          computeRemainingSeconds(next.room.serverNow, next.room.questionEndsAt, Date.now(), clockOffsetRef.current),
        );
      } catch (err) {
        setError(describeLiveError(err));
      }
    },
    [ownerId],
  );

  useEffect(() => {
    if (!activeCode) {
      void loadDashboard();
      return;
    }
    void loadRoomState(activeCode);
  }, [activeCode, loadDashboard, loadRoomState]);

  // Synchronized polling while room is active
  useEffect(() => {
    if (!activeCode || roomState?.room.status === "finished") return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      if (!cancelled) {
        void loadRoomState(activeCode);
      }
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeCode, loadRoomState, roomState?.room.status]);

  // Client countdown synchronized to server offset
  useEffect(() => {
    if (!roomState || roomState.room.status !== "question_open" || !roomState.room.questionEndsAt) {
      setRemainingSeconds(0);
      return;
    }
    const tick = () => {
      setRemainingSeconds(
        computeRemainingSeconds(
          roomState.room.serverNow,
          roomState.room.questionEndsAt,
          Date.now(),
          clockOffsetRef.current,
        ),
      );
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [roomState]);

  const selectedExam = useMemo(
    () => dashboard?.eligibleExams.find((e) => e.examVersionId === selectedExamVersionId) ?? null,
    [dashboard, selectedExamVersionId],
  );

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSecs = Number(durationSeconds);
    if (!selectedExamVersionId) {
      setError("Selecione uma prova publicada compatível.");
      return;
    }
    if (
      !Number.isInteger(parsedSecs) ||
      parsedSecs < MIN_QUESTION_DURATION_SECONDS ||
      parsedSecs > MAX_QUESTION_DURATION_SECONDS
    ) {
      setError(`Informe um tempo entre ${MIN_QUESTION_DURATION_SECONDS} e ${MAX_QUESTION_DURATION_SECONDS} segundos.`);
      return;
    }
    setBusyKey("create");
    setError(null);
    setNotice(null);
    try {
      const created = await LiveRoomClient.createRoom(ownerId, {
        examVersionId: selectedExamVersionId,
        title: roomTitle.trim() || "Sala ao vivo",
        questionDurationSeconds: parsedSecs,
        matchMode,
        ...(matchMode === "teams" ? { teamCount } : {}),
        requestId: crypto.randomUUID(),
      });
      setActiveCode(created.code);
      setNotice(`Sala ${created.code} criada no lobby.`);
    } catch (err) {
      setError(describeLiveError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSelectTeam = async (teamKey: string) => {
    if (!activeCode) return;
    setBusyKey("team");
    setError(null);
    try {
      await LiveRoomClient.setTeam(ownerId, activeCode, teamKey);
      setRoomState(await LiveRoomClient.getState(ownerId, activeCode));
    } catch (err) {
      setError(describeLiveError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeRoomCode(joinCodeInput);
    if (!code) {
      setError("Informe um código de sala válido (6 a 8 caracteres).");
      return;
    }
    setBusyKey("join");
    setError(null);
    setNotice(null);
    try {
      const joined = await LiveRoomClient.joinRoom(ownerId, code, crypto.randomUUID());
      setActiveCode(joined.code);
      setJoinCodeInput("");
    } catch (err) {
      setError(describeLiveError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAdvance = async () => {
    if (!roomState || !activeCode) return;
    setBusyKey("advance");
    setError(null);
    setNotice(null);
    try {
      await LiveRoomClient.advanceRoom(ownerId, activeCode, {
        expectedRevision: roomState.room.revision,
        action: "advance",
      });
      await loadRoomState(activeCode);
    } catch (err) {
      setError(describeLiveError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitAnswer = async () => {
    if (!roomState || !activeCode || !draftAnswer || roomState.currentQuestion === null) return;
    setBusyKey("answer");
    setError(null);
    setNotice(null);
    try {
      const requestId = answerRequestKeyRef.current ?? crypto.randomUUID();
      answerRequestKeyRef.current = requestId;
      await LiveRoomClient.submitAnswer(ownerId, activeCode, {
        questionIndex: roomState.currentQuestion.questionIndex,
        answer: draftAnswer,
        requestId,
      });
      await loadRoomState(activeCode);
      setNotice("Resposta registrada na rodada.");
    } catch (err) {
      setError(describeLiveError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyCode = async () => {
    if (!roomState) return;
    try {
      await navigator.clipboard.writeText(roomState.room.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleExitRoom = () => {
    setActiveCode(null);
    setRoomState(null);
    setDraftAnswer(undefined);
    setError(null);
    setNotice(null);
    void loadDashboard();
  };

  return (
    <div className="min-w-0 max-w-full space-y-5">
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-700 dark:text-emerald-300"
        >
          {notice}
        </p>
      )}

      {!activeCode ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Participant join */}
          <section aria-labelledby="ex3a-join-heading" className="min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <div>
              <h2 id="ex3a-join-heading" className="text-base font-semibold">
                Entrar como participante
              </h2>
              <p className="text-xs text-muted-foreground">
                Informe o código compartilhado pelo organizador enquanto a sala estiver no lobby.
              </p>
            </div>

            <form onSubmit={(e) => void handleJoinRoom(e)} className="space-y-3">
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                Código da sala
                <Input
                  value={joinCodeInput}
                  maxLength={8}
                  placeholder="Ex.: K7M9P2"
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                />
              </label>
              <Button type="submit" disabled={busyKey !== null || joinCodeInput.trim().length < 6}>
                Entrar no lobby
              </Button>
            </form>
          </section>

          {/* Host create */}
          <section aria-labelledby="ex3a-create-heading" className="min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <div>
              <h2 id="ex3a-create-heading" className="text-base font-semibold">
                Criar sala ao vivo (Host)
              </h2>
              <p className="text-xs text-muted-foreground">
                Reutiliza provas publicadas compatíveis com correção objetiva determinística e cronômetro sincronizado no servidor.
              </p>
            </div>

            {!dashboard ? (
              <p role="status" className="text-sm text-muted-foreground">
                Carregando provas publicadas…
              </p>
            ) : dashboard.eligibleExams.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma prova publicada encontrada. Publique uma prova objetiva antes de iniciar uma sala ao vivo.
              </p>
            ) : (
              <form onSubmit={(e) => void handleCreateRoom(e)} className="space-y-3">
                <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                  Prova publicada
                  <select
                    aria-label="Prova publicada para sala ao vivo"
                    className="h-9 w-full max-w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm"
                    value={selectedExamVersionId}
                    onChange={(e) => setSelectedExamVersionId(e.target.value)}
                  >
                    {dashboard.eligibleExams.map((exam) => (
                      <option key={exam.examVersionId} value={exam.examVersionId}>
                        {exam.title} (v{exam.versionNumber} · {exam.questionCount} questões)
                        {exam.compatible ? "" : " — Incompatível"}
                      </option>
                    ))}
                  </select>
                </label>

                {selectedExam && !selectedExam.compatible && (
                  <p role="status" className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive">
                    {selectedExam.incompatibilityReason}
                  </p>
                )}

                <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                  Nome da sala
                  <Input
                    value={roomTitle}
                    maxLength={140}
                    onChange={(e) => setRoomTitle(e.target.value)}
                  />
                </label>

                <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                  Tempo por pergunta (10 a 120 segundos)
                  <Input
                    type="number"
                    min={MIN_QUESTION_DURATION_SECONDS}
                    max={MAX_QUESTION_DURATION_SECONDS}
                    value={durationSeconds}
                    onChange={(e) => setDurationSeconds(e.target.value)}
                  />
                </label>

                <fieldset className="min-w-0 space-y-2">
                  <legend className="text-sm font-medium">Modo de disputa</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ["individual", "Individual"],
                        ["teams", "Batalha de equipes"],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={matchMode === mode}
                        data-testid={`live-mode-${mode}`}
                        onClick={() => setMatchMode(mode)}
                        className={`min-w-0 break-words rounded-lg border px-2 py-2 text-sm font-medium ${
                          matchMode === mode ? "border-primary bg-primary/10" : "bg-background hover:bg-muted"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {matchMode === "teams" && (
                    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                      Número de equipes ({MIN_TEAM_COUNT} a {MAX_TEAM_COUNT})
                      <select
                        aria-label="Número de equipes"
                        className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm"
                        value={teamCount}
                        onChange={(e) => setTeamCount(Number(e.target.value))}
                      >
                        {Array.from({ length: MAX_TEAM_COUNT - MIN_TEAM_COUNT + 1 }, (_, i) => MIN_TEAM_COUNT + i).map((n) => (
                          <option key={n} value={n}>
                            {n} equipes
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </fieldset>

                <Button
                  type="submit"
                  disabled={busyKey !== null || !selectedExam || !selectedExam.compatible}
                >
                  <Radio className="mr-1.5 size-4" aria-hidden="true" />
                  Criar sala ao vivo
                </Button>
              </form>
            )}
          </section>

          {dashboard && dashboard.rooms.length > 0 && (
            <section aria-labelledby="ex3a-recent-heading" className="min-w-0 space-y-3 rounded-xl border bg-card p-4 sm:p-5 lg:col-span-2">
              <h3 id="ex3a-recent-heading" className="text-sm font-semibold">
                Suas salas ao vivo ({dashboard.rooms.length})
              </h3>
              <ul className="space-y-2">
                {dashboard.rooms.map((room) => (
                  <li
                    key={room.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-3 text-sm"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="break-words font-medium">
                        {room.title} · Código <span className="font-mono">{room.code}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {room.viewerRole === "host" ? "Host" : "Participante"} · {statusLabels[room.status]} ·{" "}
                        {room.participantCount} participante(s) · {room.questionDurationSeconds}s/pergunta
                        {room.matchMode === "teams" ? ` · ${room.teamCount} equipes` : ""}
                      </p>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => setActiveCode(room.code)}>
                      Abrir sala
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <LiveChampionshipPanel
            ownerId={ownerId}
            eligibleExams={dashboard?.eligibleExams ?? []}
            onOpenRoom={(code) => setActiveCode(code)}
          />
        </div>
      ) : !roomState ? (
        <p role="status" className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          Sincronizando sala {activeCode}…
        </p>
      ) : (
        <section aria-labelledby="ex3a-room-heading" className="min-w-0 space-y-5 rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="ex3a-room-heading" className="break-words text-lg font-semibold">
                  {roomState.room.title}
                </h2>
                <Badge>{statusLabels[roomState.room.status]}</Badge>
                <Badge variant="outline">
                  {roomState.viewerRole === "host" ? "Visão do Host" : "Participante"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Código da sala: <strong className="font-mono text-foreground">{roomState.room.code}</strong> ·{" "}
                {roomState.room.questionCount} questão(ões) · {roomState.room.questionDurationSeconds}s por pergunta ·{" "}
                {roomState.room.matchMode === "teams" ? `Batalha de ${roomState.room.teamCount} equipes` : "Individual"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyCode()}>
                <Copy className="mr-1.5 size-3.5" aria-hidden="true" />
                {copiedCode ? "Código copiado" : "Copiar código"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={handleExitRoom}>
                Voltar às salas
              </Button>
            </div>
          </div>

          {roomState.room.status === "lobby" && (
            <div className="space-y-4">
              {roomState.room.matchMode === "teams" && (
                <LiveRoomTeamPicker
                  state={roomState}
                  busy={busyKey !== null}
                  onSelect={(key) => void handleSelectTeam(key)}
                />
              )}

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Users className="size-4 text-muted-foreground" aria-hidden="true" />
                  Participantes no lobby ({roomState.participants.length})
                </h3>
                {roomState.participants.length === 0 ? (
                  <p className="rounded-lg border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground">
                    Nenhum participante ingressou ainda. Compartilhe o código{" "}
                    <strong className="font-mono">{roomState.room.code}</strong>.
                  </p>
                ) : (
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {roomState.participants.map((p) => (
                      <li key={p.participantId} className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
                        <span className="font-medium">{p.displayName}</span>
                        {p.isSelf && <span className="ml-2 text-xs text-muted-foreground">(você)</span>}
                        {p.teamLabel && <span className="block text-xs text-muted-foreground">{p.teamLabel}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {roomState.viewerRole === "host" ? (
                <Button type="button" disabled={busyKey !== null} onClick={() => void handleAdvance()}>
                  <Play className="mr-1.5 size-4" aria-hidden="true" />
                  Iniciar Pergunta 1
                </Button>
              ) : (
                <p role="status" className="rounded-lg border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground">
                  Aguardando o host iniciar a primeira pergunta…
                </p>
              )}
            </div>
          )}

          {roomState.room.status === "question_open" && roomState.currentQuestion && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">
                  Pergunta {roomState.currentQuestion.questionIndex + 1} de {roomState.room.questionCount} ·{" "}
                  {questionKindLabels[roomState.currentQuestion.question.kind]} ·{" "}
                  {formatUnits(roomState.currentQuestion.maxUnits)}
                </p>
                <Badge variant={remainingSeconds <= 5 ? "destructive" : "secondary"} className="tabular-nums">
                  <Clock className="mr-1 size-3.5" aria-hidden="true" />
                  Tempo restante: {remainingSeconds}s
                </Badge>
              </div>

              <div className="rounded-lg border bg-muted/10 p-4">
                <p className="break-words text-base font-medium">{roomState.currentQuestion.question.prompt}</p>
              </div>

              {roomState.viewerRole === "participant" ? (
                roomState.myAnswer ? (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-lg border border-emerald-600/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-700 dark:text-emerald-300"
                  >
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                    <span>Resposta enviada nesta rodada — aguardando o host revelar o gabarito.</span>
                  </div>
                ) : remainingSeconds === 0 ? (
                  <p role="status" className="rounded-lg border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground">
                    Tempo encerrado no cronômetro — aguardando o host revelar a rodada.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <AnswerControl
                      question={roomState.currentQuestion.question}
                      answer={draftAnswer}
                      onChange={setDraftAnswer}
                    />
                    <Button
                      type="button"
                      disabled={busyKey !== null || !draftAnswer}
                      onClick={() => void handleSubmitAnswer()}
                    >
                      Enviar resposta
                    </Button>
                  </div>
                )
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                  <p className="text-sm text-muted-foreground">
                    Respostas recebidas nesta rodada:{" "}
                    <strong className="text-foreground tabular-nums">
                      {roomState.responseCountForRound} / {roomState.participants.length}
                    </strong>
                  </p>
                  <Button type="button" disabled={busyKey !== null} onClick={() => void handleAdvance()}>
                    Revelar resposta
                  </Button>
                </div>
              )}

              {roomState.leaderboard && (
                <div className="space-y-3 border-t pt-3">
                  <p className="text-xs text-muted-foreground">
                    Placar consolidado das rodadas anteriores (a rodada atual só aparece na revelação).
                  </p>
                  <LiveRoomLeaderboard entries={roomState.leaderboard} limit={5} title="Ranking até a rodada anterior" />
                </div>
              )}
            </div>
          )}

          {roomState.room.status === "question_reveal" && roomState.currentQuestion && roomState.reveal && (
            <div className="space-y-4">
              <p className="text-xs font-medium text-muted-foreground">
                Rodada {roomState.currentQuestion.questionIndex + 1} de {roomState.room.questionCount} revelada
              </p>

              <div className="space-y-2 rounded-lg border bg-muted/10 p-4 text-sm">
                <p className="break-words font-medium">{roomState.currentQuestion.question.prompt}</p>
                <p className="break-words">
                  <strong>Gabarito:</strong> {roomState.reveal.expectedAnswer}
                </p>
                {roomState.reveal.explanation && (
                  <p className="break-words text-xs text-muted-foreground">
                    <strong>Explicação:</strong> {roomState.reveal.explanation}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Acertos na rodada:{" "}
                  <strong className="text-foreground tabular-nums">
                    {roomState.reveal.correctCount} de {roomState.reveal.totalResponses} resposta(s)
                  </strong>
                </p>
              </div>

              {roomState.viewerRole === "participant" && (
                <div role="status" className="rounded-lg border bg-muted/20 p-3 text-sm">
                  {roomState.myAnswer ? (
                    roomState.myAnswer.isCorrect ? (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300" data-testid="live-my-points">
                        Você acertou esta rodada! +{roomState.myAnswer.pointsAwarded ?? 0} pts (base{" "}
                        {roomState.myAnswer.basePoints ?? 0} + velocidade {roomState.myAnswer.speedBonus ?? 0})
                      </span>
                    ) : (
                      <span className="font-semibold text-destructive">
                        Resposta incorreta nesta rodada.
                      </span>
                    )
                  ) : (
                    <span className="text-muted-foreground">Você não enviou resposta dentro do prazo desta rodada.</span>
                  )}
                </div>
              )}

              {roomState.leaderboard && (
                <div className="space-y-3">
                  <LiveRoomLeaderboard entries={roomState.leaderboard} limit={5} showRound title="Ranking parcial" />
                  {roomState.teamStandings && <LiveRoomTeamStandings standings={roomState.teamStandings} />}
                </div>
              )}

              {roomState.viewerRole === "host" && (
                <Button type="button" disabled={busyKey !== null} onClick={() => void handleAdvance()}>
                  {roomState.currentQuestion.questionIndex + 1 < roomState.room.questionCount
                    ? "Próxima pergunta"
                    : "Encerrar sala"}
                </Button>
              )}
            </div>
          )}

          {roomState.room.status === "finished" && (
            <div className="space-y-3 rounded-lg border bg-muted/20 p-4 text-sm">
              <h3 className="text-base font-semibold">Sala encerrada</h3>
              <p className="text-muted-foreground">
                Todas as {roomState.room.questionCount} questão(ões) foram concluídas com{" "}
                {roomState.participants.length} participante(s) conectado(s).
              </p>
              {roomState.leaderboard && (
                <LiveRoomPodium
                  leaderboard={roomState.leaderboard}
                  teamStandings={roomState.teamStandings}
                  study={
                    roomState.viewerRole === "participant" && roomState.myErrorCount !== null
                      ? { ownerId, code: roomState.room.code, errorCount: roomState.myErrorCount }
                      : undefined
                  }
                />
              )}
              <Button type="button" variant="outline" onClick={handleExitRoom}>
                Voltar para Ao Vivo
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
