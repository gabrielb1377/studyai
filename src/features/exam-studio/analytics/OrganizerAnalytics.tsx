"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BarChart3, RefreshCw, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateShort, formatUnits, questionKindLabels } from "../labels";
import { AnalyticsClient } from "./AnalyticsClient";
import { formatDurationCompact, type ExamApplicationAnalytics } from "./contracts";

export function OrganizerAnalytics({
  ownerId,
  applicationId,
  refreshKey = 0,
}: {
  ownerId: string;
  applicationId: string;
  refreshKey?: number;
}) {
  const [data, setData] = useState<ExamApplicationAnalytics | null>(null);
  const [questionSort, setQuestionSort] = useState<"exam_order" | "hardest">("exam_order");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await AnalyticsClient.load(ownerId, applicationId);
      setData(next);
    } catch {
      setError("Não foi possível carregar os indicadores e o ranking.");
    } finally {
      setBusy(false);
    }
  }, [applicationId, ownerId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const sortedQuestions = useMemo(() => {
    if (!data) return [];
    const list = [...data.questions];
    if (questionSort === "hardest") {
      list.sort((a, b) => {
        const rateA = a.accuracyRate ?? Number.POSITIVE_INFINITY;
        const rateB = b.accuracyRate ?? Number.POSITIVE_INFINITY;
        if (rateA !== rateB) return rateA - rateB;
        return a.position - b.position;
      });
    }
    return list;
  }, [data, questionSort]);

  return (
    <section aria-labelledby="ex2ef-analytics-heading" className="min-w-0 space-y-5 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="ex2ef-analytics-heading" className="flex items-center gap-2 text-base font-semibold">
            <BarChart3 className="size-4 text-muted-foreground" aria-hidden="true" />
            Resultados e Ranking
          </h3>
          <p className="text-xs text-muted-foreground">
            Funil da aplicação, desempenho sobre tentativas válidas corrigidas e ranking determinístico.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Atualizar análises
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {!data ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando indicadores analíticos…
        </p>
      ) : (
        <div className="space-y-6">
          {/* Funnel summary */}
          <div className="space-y-2">
            <h4 className="text-sm font-medium">Funil de participação</h4>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Autorizados</dt>
                <dd className="text-lg font-semibold tabular-nums">{data.funnel.authorizedParticipants}</dd>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Iniciadas</dt>
                <dd className="text-lg font-semibold tabular-nums">{data.funnel.startedAttempts}</dd>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Enviadas / Expiradas</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {data.funnel.submittedAttempts} / {data.funnel.expiredAttempts}
                </dd>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Pendentes de correção</dt>
                <dd className="text-lg font-semibold tabular-nums">{data.funnel.pendingGradingAttempts}</dd>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Corrigidas válidas</dt>
                <dd className="text-lg font-semibold tabular-nums">{data.funnel.gradedAttempts}</dd>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Liberadas</dt>
                <dd className="text-lg font-semibold tabular-nums">{data.funnel.releasedAttempts}</dd>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Invalidadas (EX-2C)</dt>
                <dd className="text-lg font-semibold tabular-nums">{data.funnel.invalidatedAttempts}</dd>
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <dt className="text-xs text-muted-foreground">Convites ativos</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {data.funnel.activeInvites} / {data.funnel.invitesTotal}
                </dd>
              </div>
            </dl>
          </div>

          {/* Performance KPIs + Bands */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium">Desempenho geral (tentativas válidas corrigidas)</h4>
            {data.performance.validGradedCount === 0 ? (
              <p className="rounded-lg border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground">
                Nenhuma tentativa válida corrigida contabilizada até o momento.
              </p>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                  <div className="rounded-lg border bg-muted/20 p-3">
                    <dt className="text-xs text-muted-foreground">Média</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatUnits(data.performance.meanScore ?? 0)}{" "}
                      <span className="text-xs font-normal text-muted-foreground">
                        ({data.performance.meanPercent ?? 0}%)
                      </span>
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/20 p-3">
                    <dt className="text-xs text-muted-foreground">Mediana</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatUnits(data.performance.medianScore ?? 0)}{" "}
                      <span className="text-xs font-normal text-muted-foreground">
                        ({data.performance.medianPercent ?? 0}%)
                      </span>
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/20 p-3">
                    <dt className="text-xs text-muted-foreground">Menor nota</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatUnits(data.performance.minScore ?? 0)}{" "}
                      <span className="text-xs font-normal text-muted-foreground">
                        ({data.performance.minPercent ?? 0}%)
                      </span>
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/20 p-3">
                    <dt className="text-xs text-muted-foreground">Maior nota</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatUnits(data.performance.maxScore ?? 0)}{" "}
                      <span className="text-xs font-normal text-muted-foreground">
                        ({data.performance.maxPercent ?? 0}%)
                      </span>
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2 rounded-lg border bg-muted/10 p-3">
                  <p className="text-xs font-medium text-muted-foreground">Distribuição por faixa de aproveitamento</p>
                  <ul className="space-y-2">
                    {data.bands.map((band) => (
                      <li key={band.id} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span>{band.label}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {band.count} ({band.percentOfGraded}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
                            style={{ width: `${Math.min(100, Math.max(0, band.percentOfGraded))}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>

          {/* Per-question analysis */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-medium">Desempenho por questão ({data.questions.length})</h4>
              {data.questions.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={questionSort === "exam_order" ? "secondary" : "outline"}
                    onClick={() => setQuestionSort("exam_order")}
                  >
                    Ordem da prova
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={questionSort === "hardest" ? "secondary" : "outline"}
                    onClick={() => setQuestionSort("hardest")}
                  >
                    Mais erradas
                  </Button>
                </div>
              )}
            </div>

            {sortedQuestions.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma questão encontrada nesta versão publicada.</p>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Questão
                        </th>
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Tipo
                        </th>
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Média
                        </th>
                        <th scope="col" className="py-2 font-medium">
                          Aproveitamento
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedQuestions.map((q) => (
                        <tr key={q.itemId} className="border-b last:border-b-0">
                          <td className="max-w-md py-2.5 pr-3">
                            <span className="font-medium">Q{q.position}:</span>{" "}
                            <span className="break-words text-muted-foreground">{q.prompt}</span>
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-muted-foreground">{questionKindLabels[q.kind]}</td>
                          <td className="py-2.5 pr-3 tabular-nums">
                            {q.averageScore === null ? "—" : `${formatUnits(q.averageScore)} / ${formatUnits(q.maxScore)}`}
                          </td>
                          <td className="min-w-40 py-2.5">
                            {q.accuracyRate === null ? (
                              <span className="text-xs text-muted-foreground">Sem correções válidas</span>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-xs tabular-nums">
                                  <span>{q.accuracyRate}%</span>
                                  <span className="text-muted-foreground">
                                    {q.fullScoreCount}/{q.gradedCount} notas máximas
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                                  <div
                                    className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
                                    style={{ width: `${Math.min(100, Math.max(0, q.accuracyRate))}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="space-y-2 md:hidden">
                  {sortedQuestions.map((q) => (
                    <li key={q.itemId} className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          Q{q.position} · {questionKindLabels[q.kind]}
                        </span>
                        <Badge variant="outline">
                          {q.accuracyRate === null ? "Sem nota" : `${q.accuracyRate}%`}
                        </Badge>
                      </div>
                      <p className="break-words text-xs text-muted-foreground">{q.prompt}</p>
                      <p className="text-xs tabular-nums">
                        Média:{" "}
                        {q.averageScore === null
                          ? "—"
                          : `${formatUnits(q.averageScore)} / ${formatUnits(q.maxScore)} (${q.fullScoreCount}/${q.gradedCount} máx.)`}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          {/* Deterministic Ranking */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-sm font-medium">
                <Trophy className="size-4 text-muted-foreground" aria-hidden="true" />
                Ranking válido da aplicação ({data.ranking.length})
              </h4>
              <p className="text-xs text-muted-foreground">
                Ordenado por maior nota, menor duração e envio mais cedo.
              </p>
            </div>

            {data.ranking.length === 0 ? (
              <p className="rounded-lg border border-dashed bg-muted/20 p-3 text-sm text-muted-foreground">
                Nenhuma tentativa válida corrigida elegível para o ranking.
              </p>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Posição
                        </th>
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Participante
                        </th>
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Nota
                        </th>
                        <th scope="col" className="py-2 pr-3 font-medium">
                          Duração
                        </th>
                        <th scope="col" className="py-2 font-medium">
                          Envio
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.ranking.map((entry) => (
                        <tr key={entry.attemptId} className="border-b last:border-b-0">
                          <td className="py-2.5 pr-3 font-semibold tabular-nums">{entry.rank}º</td>
                          <td className="py-2.5 pr-3">
                            <span className="font-medium">{entry.displayName}</span>
                            <span className="block text-xs text-muted-foreground">
                              {entry.email} · tentativa #{entry.attemptNumber}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums">
                            {formatUnits(entry.totalScore)} / {formatUnits(entry.maxTotalScore)}{" "}
                            <span className="text-xs text-muted-foreground">({entry.percent}%)</span>
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums">{formatDurationCompact(entry.durationSeconds)}</td>
                          <td className="py-2.5 text-xs text-muted-foreground">
                            {entry.finishedAt ? formatDateShort(entry.finishedAt) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="space-y-2 md:hidden">
                  {data.ranking.map((entry) => (
                    <li key={entry.attemptId} className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          {entry.rank}º · {entry.displayName}
                        </span>
                        <Badge>
                          {formatUnits(entry.totalScore)} / {formatUnits(entry.maxTotalScore)}
                        </Badge>
                      </div>
                      <p className="break-all text-xs text-muted-foreground">
                        {entry.email} · tentativa #{entry.attemptNumber}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Aproveitamento: {entry.percent}% · Duração: {formatDurationCompact(entry.durationSeconds)}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          {/* Separated Invalidated Attempts */}
          {data.invalidatedAttempts.length > 0 && (
            <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <h4 className="flex items-center gap-1.5 text-sm font-medium text-destructive">
                <AlertTriangle className="size-4" aria-hidden="true" />
                Tentativas invalidadas fora do ranking ({data.invalidatedAttempts.length})
              </h4>
              <ul className="space-y-1.5 text-xs">
                {data.invalidatedAttempts.map((item) => (
                  <li key={item.attemptId} className="break-words text-muted-foreground">
                    <strong className="text-foreground">{item.displayName}</strong> ({item.email}, tentativa #
                    {item.attemptNumber}) — {item.reason}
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
