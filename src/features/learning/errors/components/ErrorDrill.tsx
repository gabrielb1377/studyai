"use client";

import { useState } from "react";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ErrorNotebookEntry, ErrorReviewStatus } from "../types";

/** Fila agrupada por disciplina e tema, dos erros mais repetidos para os menos. */
export function buildDrillQueue(entries: readonly ErrorNotebookEntry[]) {
  return entries
    .filter((entry) => entry.status === "pending" && entry.correctAnswer)
    .sort((a, b) => a.subject.localeCompare(b.subject, "pt-BR") || a.topic.localeCompare(b.topic, "pt-BR") || b.occurrences - a.occurrences);
}

/** Modo relâmpago: refaz só o que foi errado, uma pergunta por vez. */
export function ErrorDrill({ entries, onMarkErrorStatus, disabled }: {
  entries: readonly ErrorNotebookEntry[];
  onMarkErrorStatus: (id: string, status: ErrorReviewStatus) => Promise<void>;
  disabled?: boolean;
}) {
  const [queue, setQueue] = useState<ErrorNotebookEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [hits, setHits] = useState(0);
  const pending = buildDrillQueue(entries);
  const current = queue?.[index];

  const next = (hit: boolean) => {
    if (!current) return;
    if (hit) {
      setHits((value) => value + 1);
      void onMarkErrorStatus(current.id, "resolved");
    }
    setRevealed(false);
    setIndex((value) => value + 1);
  };

  if (!queue) {
    return pending.length > 0 ? (
      <Button type="button" size="sm" onClick={() => { setQueue(pending); setIndex(0); setHits(0); setRevealed(false); }}>
        <Zap className="size-4" aria-hidden="true" />Modo relâmpago ({pending.length})
      </Button>
    ) : null;
  }

  return (
    <Card role="group" aria-label="Modo relâmpago" className="gap-3 p-4 shadow-none">
      {current ? (
        <>
          <p className="type-caption">{index + 1} de {queue.length} · {current.subject} · {current.topic}</p>
          <p className="text-base font-semibold leading-relaxed">{current.questionPrompt}</p>
          {revealed ? (
            <>
              <p className="card-reveal text-sm"><span className="font-semibold">Resposta: </span>{current.correctAnswer}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={disabled} onClick={() => next(false)}>Errei de novo</Button>
                <Button type="button" disabled={disabled} onClick={() => next(true)}>Acertei</Button>
              </div>
            </>
          ) : (
            <Button type="button" variant="outline" onClick={() => setRevealed(true)}>Mostrar resposta</Button>
          )}
        </>
      ) : (
        <p role="status" className="text-sm">Rodada concluída: {hits} de {queue.length} resolvidos.</p>
      )}
      <Button type="button" size="sm" variant="ghost" className="w-fit" onClick={() => setQueue(null)}>Fechar</Button>
    </Card>
  );
}
