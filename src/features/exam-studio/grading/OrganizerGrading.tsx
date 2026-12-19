"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, RefreshCw, Send, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { AttemptAnswer } from "../attempts/contracts";
import { formatUnits, questionKindLabels } from "../labels";
import type { OrganizerGradingAttempt, OrganizerGradingOverview } from "./contracts";
import { GradingClient } from "./GradingClient";

const gradingStatusLabels: Record<OrganizerGradingAttempt["gradingStatus"], string> = {
  pending: "Pendente",
  partial: "Parcial",
  graded: "Corrigida",
  released: "Liberada",
};

function renderAnswerSummary(answer: AttemptAnswer | null): string {
  if (!answer) return "(Sem resposta registrada)";
  let main = "";
  switch (answer.kind) {
    case "single_choice":
      main = `Alternativa: ${answer.optionId}`;
      break;
    case "multiple_choice":
      main = `Alternativas: ${answer.optionIds.join(", ") || "nenhuma"}`;
      break;
    case "true_false":
      main = answer.value ? "Verdadeiro" : "Falso";
      break;
    case "matching":
      main = answer.pairs.map((p) => `${p.leftId}→${p.rightId}`).join("; ");
      break;
    case "ordering":
      main = answer.entryIds.join(" → ");
      break;
    case "fill_blank":
      main = Object.entries(answer.values)
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ");
      break;
    case "short_answer":
    case "essay":
    case "programming":
      main = answer.text || "(Em branco)";
      break;
    case "calculation":
      main = answer.value === null ? "(Em branco)" : `${answer.value}${answer.unit ? ` ${answer.unit}` : ""}`;
      break;
  }
  return answer.justification ? `${main}\nJustificativa: ${answer.justification}` : main;
}

export function OrganizerGrading({
  ownerId,
  applicationId,
  onUpdated,
}: {
  ownerId: string;
  applicationId: string;
  onUpdated?: () => void;
}) {
  const [overview, setOverview] = useState<OrganizerGradingOverview | null>(null);
  const [selectedAttemptId, setSelectedAttemptId] = useState<string>("");
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [draftFeedbacks, setDraftFeedbacks] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await GradingClient.overview(ownerId, applicationId);
      setOverview(data);
      setSelectedAttemptId((prev) => {
        if (prev && data.attempts.some((a) => a.attemptId === prev)) return prev;
        return data.attempts[0]?.attemptId ?? "";
      });
    } catch {
      setError("Não foi possível carregar a correção das tentativas.");
    }
  }, [applicationId, ownerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedAttempt = useMemo(
    () => overview?.attempts.find((a) => a.attemptId === selectedAttemptId) ?? null,
    [overview, selectedAttemptId],
  );

  useEffect(() => {
    if (!selectedAttempt) return;
    const scores: Record<string, string> = {};
    const feedbacks: Record<string, string> = {};
    for (const item of selectedAttempt.items) {
      scores[item.itemId] = item.finalScore === null ? "" : String(item.finalScore);
      feedbacks[item.itemId] = item.feedback;
    }
    setDraftScores(scores);
    setDraftFeedbacks(feedbacks);
  }, [selectedAttempt]);

  const handleSaveItem = async (attemptId: string, itemId: string, maxScore: number) => {
    const raw = (draftScores[itemId] ?? "").trim();
    const parsed = Number(raw);
    if (!raw || !Number.isInteger(parsed) || parsed < 0 || parsed > maxScore) {
      setError(`Informe uma nota inteira entre 0 e ${maxScore} para a questão.`);
      return;
    }
    setBusyKey(`save:${itemId}`);
    setError(null);
    setMessage(null);
    try {
      await GradingClient.saveManualGrade(ownerId, applicationId, attemptId, {
        itemId,
        finalScore: parsed,
        feedback: draftFeedbacks[itemId] ?? "",
      });
      await load();
      onUpdated?.();
      setMessage("Nota e feedback salvos.");
    } catch {
      setError("Não foi possível salvar a nota da questão.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleAiAssist = async (attemptId: string, itemId: string) => {
    setBusyKey(`ai:${itemId}`);
    setError(null);
    setMessage(null);
    try {
      await GradingClient.aiAssistItem(ownerId, applicationId, attemptId, {
        itemId,
        requestId: crypto.randomUUID(),
      });
      await load();
      onUpdated?.();
      setMessage("Sugestão assistida por IA registrada. Revise e ajuste se necessário.");
    } catch {
      setError("Correção assistida indisponível no momento; preencha a nota manualmente.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleRelease = async (attemptIds?: string[]) => {
    setBusyKey(attemptIds ? "release-one" : "release-all");
    setError(null);
    setMessage(null);
    try {
      const res = await GradingClient.releaseResults(ownerId, applicationId, attemptIds);
      await load();
      onUpdated?.();
      setMessage(
        res.releasedCount > 0
          ? `${res.releasedCount} resultado(s) liberado(s) para o(s) participante(s).`
          : "Nenhuma tentativa elegível para liberação (verifique se todas as questões têm nota).",
      );
    } catch {
      setError("Não foi possível liberar o resultado. Conclua a correção de todas as questões.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section aria-labelledby="ex2d-grading-heading" className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="ex2d-grading-heading" className="text-base font-semibold">
            Correção e liberação de resultados
          </h3>
          <p className="text-xs text-muted-foreground">
            Objetivas corrigidas automaticamente pelo motor determinístico; discursivas com apoio opcional de IA e revisão humana.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busyKey !== null} onClick={() => void load()}>
            <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
            Atualizar
          </Button>
          {overview && overview.attempts.some((a) => a.gradingStatus === "graded" && a.status !== "invalidated") && (
            <Button
              type="button"
              size="sm"
              disabled={busyKey !== null}
              onClick={() => void handleRelease()}
            >
              <Send className="mr-1.5 size-3.5" aria-hidden="true" />
              Liberar resultados prontos
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {message && (
        <p role="status" aria-live="polite" className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          {message}
        </p>
      )}

      {!overview ? (
        <p className="text-sm text-muted-foreground">Carregando tentativas finalizadas…</p>
      ) : overview.attempts.length === 0 ? (
        <p className="border-t pt-3 text-sm text-muted-foreground">
          Nenhuma tentativa finalizada disponível para correção ainda.
        </p>
      ) : (
        <div className="space-y-4 border-t pt-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <label className="grid min-w-0 gap-1 text-sm font-medium sm:min-w-80">
              Tentativa finalizada
              <select
                aria-label="Tentativa para correção"
                className="h-9 w-full max-w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm"
                value={selectedAttemptId}
                onChange={(e) => setSelectedAttemptId(e.target.value)}
              >
                {overview.attempts.map((a) => (
                  <option key={a.attemptId} value={a.attemptId}>
                    {a.displayName} (tentativa {a.attemptNumber}) — {gradingStatusLabels[a.gradingStatus]} (
                    {a.totalScore ?? 0}/{a.maxTotalScore} pts)
                  </option>
                ))}
              </select>
            </label>

            {selectedAttempt && selectedAttempt.status !== "invalidated" && (
              <Button
                type="button"
                size="sm"
                variant={selectedAttempt.gradingStatus === "released" ? "outline" : "default"}
                disabled={
                  busyKey !== null ||
                  selectedAttempt.gradingStatus === "released" ||
                  selectedAttempt.items.some((i) => i.finalScore === null)
                }
                onClick={() => void handleRelease([selectedAttempt.attemptId])}
              >
                <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                {selectedAttempt.gradingStatus === "released" ? "Resultado liberado" : "Liberar resultado desta tentativa"}
              </Button>
            )}
          </div>

          {selectedAttempt && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={selectedAttempt.status === "invalidated" ? "destructive" : "outline"}>
                  {selectedAttempt.status}
                </Badge>
                <Badge variant="secondary">{gradingStatusLabels[selectedAttempt.gradingStatus]}</Badge>
                <span>
                  Total atual: <strong>{formatUnits(selectedAttempt.totalScore ?? 0)}</strong> / {formatUnits(selectedAttempt.maxTotalScore)}
                </span>
              </div>

              <ul className="space-y-3">
                {selectedAttempt.items.map((item, idx) => (
                  <li key={item.itemId} className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-medium text-muted-foreground">
                          Questão {idx + 1} · {questionKindLabels[item.kind]} · Máximo {formatUnits(item.maxScore)}
                        </p>
                        <p className="break-words text-sm font-medium">{item.prompt}</p>
                      </div>
                      <Badge variant="outline">{item.gradingSource}</Badge>
                    </div>

                    <div className="rounded border bg-background p-2.5 text-xs whitespace-pre-wrap break-words">
                      <span className="font-semibold text-muted-foreground">Resposta enviada:</span>{" "}
                      {renderAnswerSummary(item.answer)}
                    </div>

                    {item.aiRationale && (
                      <div className="rounded border border-primary/30 bg-primary/5 p-2.5 text-xs">
                        <span className="font-semibold">Sugestão IA ({item.aiSuggestedScore ?? 0}/{item.maxScore}):</span>{" "}
                        {item.aiRationale}
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                      <div className="space-y-1">
                        <label htmlFor={`ex2d-score-${item.itemId}`} className="text-xs font-medium">
                          Nota (0–{item.maxScore})
                        </label>
                        <Input
                          id={`ex2d-score-${item.itemId}`}
                          type="number"
                          min={0}
                          max={item.maxScore}
                          value={draftScores[item.itemId] ?? ""}
                          onChange={(e) => setDraftScores((prev) => ({ ...prev, [item.itemId]: e.target.value }))}
                          className="h-9"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor={`ex2d-feedback-${item.itemId}`} className="text-xs font-medium">
                          Feedback pedagógico
                        </label>
                        <Textarea
                          id={`ex2d-feedback-${item.itemId}`}
                          rows={2}
                          maxLength={2000}
                          value={draftFeedbacks[item.itemId] ?? ""}
                          onChange={(e) => setDraftFeedbacks((prev) => ({ ...prev, [item.itemId]: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2">
                      {item.needsManualOrAi && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyKey !== null}
                          onClick={() => void handleAiAssist(selectedAttempt.attemptId, item.itemId)}
                        >
                          <Sparkles className="mr-1.5 size-3.5" aria-hidden="true" />
                          {busyKey === `ai:${item.itemId}` ? "Analisando…" : "Sugerir com IA"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyKey !== null}
                        onClick={() => void handleSaveItem(selectedAttempt.attemptId, item.itemId, item.maxScore)}
                      >
                        {busyKey === `save:${item.itemId}` ? "Salvando…" : "Salvar nota"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
