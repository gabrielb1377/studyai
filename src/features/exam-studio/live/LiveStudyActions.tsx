"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpenCheck, CalendarClock, GraduationCap, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LiveRoomApiError, LiveRoomClient } from "./LiveRoomClient";
import { applyLiveStudyResult } from "./LiveStudyBridgeClient";
import type { StudyActionType } from "./studyBridgeContracts";

const actions: Array<{ id: StudyActionType; label: string; icon: typeof CalendarClock; testId: string }> = [
  { id: "spaced_review", label: "Agendar na Revisão Espaçada", icon: CalendarClock, testId: "live-study-spaced_review" },
  { id: "flashcards", label: "Criar Flashcards dos Erros", icon: Layers, testId: "live-study-flashcards" },
  { id: "tutor_context", label: "Tirar dúvida no Tutor", icon: GraduationCap, testId: "live-study-tutor_context" },
];

export function LiveStudyActions({
  ownerId,
  code,
  errorCount,
}: {
  ownerId: string;
  code: string;
  errorCount: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<StudyActionType | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const run = async (action: StudyActionType) => {
    setBusy(action);
    setMessage(null);
    setFailure(null);
    try {
      const result = await LiveRoomClient.studyAction(ownerId, code, action);
      if (result.status === "no_errors") {
        setMessage("Nenhum erro registrado nesta partida.");
        return;
      }
      await applyLiveStudyResult(result);
      const repeated = result.alreadyApplied ? " (já registrado antes; nada foi duplicado)" : "";
      if (action === "spaced_review") {
        setMessage(`${result.errorCount} erro(s) enviados ao Caderno de Erros e à Revisão Espaçada${repeated}.`);
      } else if (action === "flashcards") {
        setMessage(`Deck "${result.study.title}" com ${result.errorCount} flashcard(s) disponível em Estudo${repeated}.`);
      } else {
        router.push("/tutor");
      }
    } catch (err) {
      setFailure(
        err instanceof LiveRoomApiError && err.code === "ROOM_NOT_FINISHED"
          ? "As ações de estudo só ficam disponíveis depois que a sala é encerrada."
          : "Não foi possível concluir a ação agora. Tente novamente.",
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="live-study-heading" className="min-w-0 space-y-3 rounded-lg border bg-muted/20 p-3" data-testid="live-study-actions">
      <h4 id="live-study-heading" className="flex items-center gap-1.5 text-sm font-semibold">
        <BookOpenCheck className="size-4 text-muted-foreground" aria-hidden="true" />
        Revisar meus erros desta partida
      </h4>
      {errorCount === 0 ? (
        <p role="status" className="text-sm text-muted-foreground" data-testid="live-study-no-errors">
          Nenhum erro registrado nesta partida.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {errorCount} questão(ões) errada(s). As ações usam só o conteúdo da prova, sem chamadas pagas de IA.
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        {actions.map(({ id, label, icon: Icon, testId }) => (
          <Button
            key={id}
            type="button"
            variant="outline"
            size="sm"
            data-testid={testId}
            disabled={errorCount === 0 || busy !== null}
            onClick={() => void run(id)}
            className="h-auto min-w-0 justify-start whitespace-normal py-2 text-left"
          >
            <Icon className="mr-1.5 size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{label}</span>
          </Button>
        ))}
      </div>
      {message && (
        <p role="status" data-testid="live-study-message" className="break-words text-sm text-emerald-700 dark:text-emerald-300">
          {message}
        </p>
      )}
      {failure && (
        <p role="alert" className="break-words text-sm text-destructive">
          {failure}
        </p>
      )}
    </section>
  );
}
