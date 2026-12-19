import Link from "next/link";

export interface LearningSummaryData {
  criticalCount: number;
  attentionCount: number;
  pendingErrorsCount: number;
  reviewedErrorsCount: number;
  resolvedErrorsCount: number;
  recommendationsCount: number;
  masteredCount: number;
  insufficientCount: number;
}

export function LearningSummaryCards({ summary }: { summary: LearningSummaryData }) {
  return (
    <section aria-label="Resumo da aprendizagem" className="grid grid-cols-2 gap-x-4 gap-y-2 lg:grid-cols-4">
      <div className="min-w-0 space-y-1 border-t py-2">
        <div className="text-xs text-muted-foreground">
          <span>Pontos de atenção</span>
        </div>
        <p className="text-2xl font-semibold tracking-tight">
          {summary.criticalCount + summary.attentionCount}
        </p>
        <p className="text-xs text-muted-foreground">
          {summary.criticalCount} crítico(s) · {summary.attentionCount} em atenção
        </p>
      </div>

      <div className="min-w-0 space-y-1 border-t py-2">
        <div className="text-xs text-muted-foreground">
          <span>Erros pendentes</span>
        </div>
        <p className="text-2xl font-semibold tracking-tight">{summary.pendingErrorsCount}</p>
        <p className="text-xs text-muted-foreground">
          {summary.reviewedErrorsCount} revisado(s) · {summary.resolvedErrorsCount} resolvido(s)
        </p>
      </div>

      <div className="min-w-0 space-y-1 border-t py-2">
        <div className="text-xs text-muted-foreground">
          <span>Revisões direcionadas</span>
        </div>
        <p className="text-2xl font-semibold tracking-tight">{summary.recommendationsCount}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>Fila priorizada</span>
          <Link href="/planejamento" className="font-medium text-primary hover:underline">
            Ver planejamento
          </Link>
        </div>
      </div>

      <div className="min-w-0 space-y-1 border-t py-2">
        <div className="text-xs text-muted-foreground">
          <span>Domínio consolidado</span>
        </div>
        <p className="text-2xl font-semibold tracking-tight">{summary.masteredCount}</p>
        <p className="text-xs text-muted-foreground">
          {summary.insufficientCount} tema(s) sem dados suficientes
        </p>
      </div>
    </section>
  );
}
