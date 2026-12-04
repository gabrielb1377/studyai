/**
 * EX-1C.5: Persistência em lote idempotente, cancelável e isolada por sessão.
 *
 * Semântica documentada:
 * - Persiste SOMENTE após confirmação explícita do usuário.
 * - Toda questão importada é criada como RASCUNHO (`POST /api/exam-studio/questions`,
 *   `latestVersionId === null`) — nunca aprovada automaticamente.
 * - Chave de idempotência estável por `(operationId, tempId)`: reenvio de falhas
 *   não duplica itens já confirmados.
 * - Cancelamento ou mudança de sessão interrompe imediatamente os itens pendentes,
 *   descarta respostas tardias da sessão anterior e NUNCA promete reversão dos
 *   rascunhos já confirmados pelo servidor (`alreadyConfirmedNotice: true`).
 */

import { SessionChangedError, type SessionOperation } from "@/features/account/SessionOperationManager";
import type { CreateRequest } from "../contracts";
import type { QuestionDraft, QuestionInput } from "../authoring";
import { ExamStudioApiError } from "../ExamStudioClient";
import { describeExamStudioError } from "../labels";
import type {
  CandidateQuestion,
  ImportBatchReport,
  ImportPersistItemResult,
  ImportProgress,
} from "./contracts";
import { hasUnresolvedExactDuplicate, isSkippedByDuplicate } from "./deduplication";

export function buildItemIdempotencyKey(operationId: string, tempId: string): string {
  // Validated to stay well under EX-1A's 128-char limit and match safe ASCII chars
  const cleanOp = operationId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  const cleanItem = tempId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
  return `ex1c_${cleanOp}_${cleanItem}`;
}

export type CreateQuestionFn = (
  payload: CreateRequest<QuestionInput>,
  operation: SessionOperation,
) => Promise<QuestionDraft>;

export async function persistImportBatch(input: {
  operationId: string;
  operation: SessionOperation;
  candidates: readonly CandidateQuestion[];
  previousReport?: ImportBatchReport | null;
  cancelSignal?: AbortSignal;
  onProgress?: (progress: ImportProgress) => void;
  createQuestion: CreateQuestionFn;
}): Promise<ImportBatchReport> {
  const { operationId, operation, candidates, previousReport, cancelSignal, onProgress, createQuestion } = input;
  const previousCreated = new Map<string, ImportPersistItemResult>();
  if (previousReport) {
    for (const item of previousReport.items) {
      if (item.status === "created") previousCreated.set(item.tempId, item);
    }
  }

  const results: ImportPersistItemResult[] = [];
  let created = 0;
  let skipped = 0;
  let failed = 0;
  let cancelled = 0;
  let aborted = false;

  const totalSelected = candidates.filter((c) => c.selected).length;
  let processedSelected = 0;

  for (const cand of candidates) {
    const idempotencyKey = buildItemIdempotencyKey(operationId, cand.tempId);

    // Preserve already-confirmed drafts on idempotent retry without re-sending
    const alreadyDone = previousCreated.get(cand.tempId);
    if (alreadyDone) {
      results.push(alreadyDone);
      created += 1;
      if (cand.selected) processedSelected += 1;
      continue;
    }

    if (!cand.selected) {
      results.push({
        tempId: cand.tempId,
        title: cand.draft.title,
        kind: cand.draft.kind,
        idempotencyKey,
        status: "skipped_unselected",
      });
      skipped += 1;
      continue;
    }

    if (isSkippedByDuplicate(cand) || hasUnresolvedExactDuplicate(cand)) {
      results.push({
        tempId: cand.tempId,
        title: cand.draft.title,
        kind: cand.draft.kind,
        idempotencyKey,
        status: "skipped_duplicate",
      });
      skipped += 1;
      processedSelected += 1;
      continue;
    }

    if (cand.incomplete) {
      results.push({
        tempId: cand.tempId,
        title: cand.draft.title,
        kind: cand.draft.kind,
        idempotencyKey,
        status: "skipped_incomplete",
        errorMessage: `Questão incompleta: ${cand.missingFields.join("; ")}`,
      });
      skipped += 1;
      processedSelected += 1;
      continue;
    }

    if (aborted || cancelSignal?.aborted || operation.signal.aborted) {
      aborted = true;
      results.push({
        tempId: cand.tempId,
        title: cand.draft.title,
        kind: cand.draft.kind,
        idempotencyKey,
        status: "cancelled",
      });
      cancelled += 1;
      continue;
    }

    // Verify session still matches before sending request
    try {
      operation.assertCurrent();
    } catch {
      aborted = true;
      results.push({
        tempId: cand.tempId,
        title: cand.draft.title,
        kind: cand.draft.kind,
        idempotencyKey,
        status: "cancelled",
        errorCode: "SESSION_CHANGED",
        errorMessage: "Sessão alterada antes do envio.",
      });
      cancelled += 1;
      continue;
    }

    processedSelected += 1;
    onProgress?.({
      phase: "persisting",
      currentItem: processedSelected,
      totalItems: Math.max(1, totalSelected),
      percent: Math.round((processedSelected / Math.max(1, totalSelected)) * 100),
      message: `Salvando rascunho ${processedSelected} de ${totalSelected}: ${cand.draft.title}`,
    });

    // Combine session signal and user cancel signal
    const linkedController = new AbortController();
    const onCancel = () => linkedController.abort(new DOMException("Envio cancelado.", "AbortError"));
    cancelSignal?.addEventListener("abort", onCancel, { once: true });
    operation.signal.addEventListener("abort", onCancel, { once: true });

    const scopedOp: SessionOperation = {
      ...operation,
      signal: linkedController.signal,
      assertCurrent: () => {
        if (cancelSignal?.aborted) throw new DOMException("Envio cancelado.", "AbortError");
        operation.assertCurrent();
      },
    };

    try {
      const { fileId, page: provPage, reference } = cand.draft.provenance;
      const payload: CreateRequest<QuestionInput> = {
        idempotencyKey,
        draft: {
          ...cand.draft,
          provenance: {
            kind: "import",
            ...(fileId ? { fileId, ...(provPage ? { page: provPage } : {}) } : {}),
            ...(reference ? { reference } : {}),
          },
        },
      };
      const saved = await createQuestion(payload, scopedOp);

      // Re-verify session after server response to discard late responses on session switch
      operation.assertCurrent();

      results.push({
        tempId: cand.tempId,
        title: saved.draft.title,
        kind: saved.draft.kind,
        idempotencyKey,
        status: "created",
        questionId: saved.id,
        revision: saved.revision,
      });
      created += 1;
    } catch (error) {
      if (error instanceof SessionChangedError || operation.signal.aborted) {
        aborted = true;
        results.push({
          tempId: cand.tempId,
          title: cand.draft.title,
          kind: cand.draft.kind,
          idempotencyKey,
          status: "cancelled",
          errorCode: "SESSION_CHANGED",
          errorMessage: "Sessão alterada durante o envio; resposta tardia descartada.",
          retryable: false,
        });
        cancelled += 1;
      } else if (
        (error instanceof DOMException && error.name === "AbortError") ||
        cancelSignal?.aborted
      ) {
        aborted = true;
        results.push({
          tempId: cand.tempId,
          title: cand.draft.title,
          kind: cand.draft.kind,
          idempotencyKey,
          status: "cancelled",
          errorCode: "CANCELLED",
          errorMessage: "Envio cancelado pelo usuário.",
          retryable: true,
        });
        cancelled += 1;
      } else if (error instanceof ExamStudioApiError) {
        results.push({
          tempId: cand.tempId,
          title: cand.draft.title,
          kind: cand.draft.kind,
          idempotencyKey,
          status: "failed",
          errorCode: error.code,
          errorMessage: describeExamStudioError(error),
          retryable: error.status >= 500 || error.status === 429,
        });
        failed += 1;
      } else {
        results.push({
          tempId: cand.tempId,
          title: cand.draft.title,
          kind: cand.draft.kind,
          idempotencyKey,
          status: "failed",
          errorCode: "NETWORK_ERROR",
          errorMessage: error instanceof Error ? error.message : "Falha de rede ao salvar rascunho.",
          retryable: true,
        });
        failed += 1;
      }
    } finally {
      cancelSignal?.removeEventListener("abort", onCancel);
      operation.signal.removeEventListener("abort", onCancel);
    }
  }

  return {
    operationId,
    sessionUserId: operation.userId,
    sessionGeneration: operation.generation,
    totalCandidates: candidates.length,
    totalSelected,
    created,
    skipped,
    failed,
    cancelled,
    alreadyConfirmedNotice: created > 0 && (cancelled > 0 || failed > 0),
    items: results,
  };
}
