"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/features/account/AuthProvider";
import { FutureApiError } from "./futureApi";
import { ModuleDocuments, type ModuleDocument, type ModuleDocumentSummary } from "./ModuleDocumentsClient";

export function useModuleDocuments(module: string, kind?: string) {
  const auth = useAuth();
  const ownerId = auth.session?.user.id ?? null;
  const [documents, setDocuments] = useState<ModuleDocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const reload = useCallback(async () => {
    if (!ownerId) return;
    const current = ++generation.current;
    try {
      const data = await ModuleDocuments.list(ownerId, module, kind);
      if (current !== generation.current) return;
      setDocuments(data.documents);
      setError(null);
    } catch {
      if (current === generation.current) setError("Não foi possível carregar seus registros agora.");
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [ownerId, module, kind]);

  useEffect(() => {
    generation.current += 1;
    setDocuments([]);
    if (auth.isLoading || !ownerId) {
      setLoading(auth.isLoading);
      return;
    }
    setLoading(true);
    void reload();
  }, [auth.isLoading, ownerId, reload]);

  const create = useCallback(
    async (input: { kind: string; title: string; content: unknown }): Promise<ModuleDocument | null> => {
      if (!ownerId) return null;
      try {
        const { document } = await ModuleDocuments.create(ownerId, module, input);
        setError(null);
        await reload();
        return document;
      } catch (caught) {
        setError(caught instanceof FutureApiError && caught.detail ? caught.detail : "Não foi possível salvar.");
        return null;
      }
    },
    [ownerId, module, reload],
  );

  const remove = useCallback(
    async (id: string) => {
      if (!ownerId) return;
      try {
        await ModuleDocuments.remove(ownerId, module, id);
        await reload();
      } catch {
        setError("Não foi possível excluir.");
      }
    },
    [ownerId, module, reload],
  );

  const open = useCallback(
    async (id: string) => {
      if (!ownerId) return null;
      try {
        return (await ModuleDocuments.get(ownerId, module, id)).document;
      } catch {
        setError("Não foi possível abrir o registro.");
        return null;
      }
    },
    [ownerId, module],
  );

  return { ownerId, documents, loading, error, setError, create, remove, open, reload };
}
