"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { formatUnits, questionKindLabels } from "../labels";
import type { ParticipantAttemptResult } from "./contracts";
import { GradingClient } from "./GradingClient";

export function ParticipantResultPanel({
  ownerId,
  applicationId,
  attemptId,
}: {
  ownerId: string;
  applicationId: string;
  attemptId: string;
}) {
  const [result, setResult] = useState<ParticipantAttemptResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void GradingClient.participantResult(ownerId, applicationId, attemptId)
      .then((data) => {
        if (active) setResult(data);
      })
      .catch(() => {
        if (active) setError("Não foi possível consultar o estado de resultado.");
      });
    return () => {
      active = false;
    };
  }, [applicationId, attemptId, ownerId]);

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  }
  if (!result) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Verificando situação do resultado…
      </p>
    );
  }

  if (result.invalidated) {
    return (
      <div role="alert" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-sm">
        <p className="font-semibold text-destructive">Tentativa invalidada</p>
        <p className="text-muted-foreground">{result.message}</p>
      </div>
    );
  }

  if (!result.released) {
    return (
      <div role="status" className="space-y-1 rounded-lg border border-dashed bg-muted/20 p-3.5 text-sm">
        <p className="font-medium">Aguardando liberação</p>
        <p className="text-xs text-muted-foreground">{result.message}</p>
      </div>
    );
  }

  return (
    <section aria-label="Resultado liberado" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <h4 className="text-base font-semibold">Resultado final</h4>
          <p className="text-xs text-muted-foreground">{result.message}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {result.rankPosition !== null && result.rankTotal !== null && (
            <Badge variant="outline" className="text-xs">
              Posição: {result.rankPosition}º de {result.rankTotal}
            </Badge>
          )}
          <Badge className="text-sm">
            {formatUnits(result.totalScore ?? 0)} / {formatUnits(result.maxTotalScore ?? 0)}
          </Badge>
        </div>
      </div>

      <ul className="space-y-3">
        {result.items.map((item, idx) => (
          <li key={item.itemId} className="space-y-2 rounded-md border bg-muted/20 p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Questão {idx + 1} · {questionKindLabels[item.kind]}
              </span>
              <Badge variant="outline">
                {formatUnits(item.finalScore ?? 0)} / {formatUnits(item.maxScore)}
              </Badge>
            </div>
            <p className="break-words font-medium">{item.prompt}</p>
            {item.feedback && (
              <p className="break-words text-xs text-muted-foreground">
                <strong>Feedback:</strong> {item.feedback}
              </p>
            )}
            {result.answerKeyReleased && item.expectedAnswer && (
              <div className="space-y-1 border-t pt-2 text-xs">
                <p className="break-words">
                  <strong>Gabarito:</strong> {item.expectedAnswer}
                </p>
                {item.explanation && (
                  <p className="break-words text-muted-foreground">
                    <strong>Explicação:</strong> {item.explanation}
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
