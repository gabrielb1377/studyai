"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";

import { StudioAssistClient, type StudioAssistAction, type StudioAssistResponse } from "../services/StudioAssistClient";

/**
 * Orquestra a assistência contextual do Studio.
 *
 * A proposta da IA é devolvida separadamente para que a interface a exiba
 * antes de qualquer alteração: o conteúdo original nunca é sobrescrito
 * silenciosamente.
 */
export function useStudioAssist() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<StudioAssistResponse | null>(null);
  const controller = useRef<AbortController | null>(null);
  const proposalGeneration = useRef<number | undefined>(undefined);

  useEffect(() => () => controller.current?.abort(), []);

  const request = useCallback(async (input: { action: StudioAssistAction; text: string; context?: string }) => {
    if (controller.current) return null;
    const scope = SessionOperationManager.current();
    if (scope.suspended) return null;
    const operation = scope.userId ? SessionOperationManager.start(scope.userId) : undefined;
    const pending = new AbortController();
    controller.current = pending;
    setIsLoading(true);
    setError(null);
    setProposal(null);
    try {
      const signal = operation ? AbortSignal.any([operation.signal, pending.signal]) : pending.signal;
      const result = await StudioAssistClient.assist(input, signal);
      if (signal.aborted || SessionOperationManager.current().generation !== scope.generation) return null;
      proposalGeneration.current = scope.generation;
      setProposal(result);
      return result;
    } catch (cause) {
      if (!pending.signal.aborted && SessionOperationManager.current().generation === scope.generation) {
        setError(cause instanceof Error ? cause.message : "Não foi possível consultar a assistência de IA.");
      }
      return null;
    } finally {
      operation?.release();
      if (controller.current === pending) {
        controller.current = null;
        setIsLoading(false);
      }
    }
  }, []);

  const dismiss = useCallback(() => {
    setProposal(null);
    setError(null);
  }, []);

  const cancel = useCallback(() => {
    const pending = controller.current;
    controller.current = null;
    pending?.abort();
    setIsLoading(false);
    dismiss();
  }, [dismiss]);

  const isProposalCurrent = () => {
    const scope = SessionOperationManager.current();
    return !scope.suspended && scope.generation === proposalGeneration.current;
  };

  return { isLoading, error, proposal, request, dismiss, cancel, isProposalCurrent };
}
