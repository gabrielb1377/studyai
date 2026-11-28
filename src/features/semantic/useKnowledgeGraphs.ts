"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useOptionalAuth } from "@/features/account/AuthProvider";
import { STORAGE_UPDATED_EVENT } from "@/lib/storage/StorageManager";
import { KNOWLEDGE_UPDATED_EVENT, KnowledgeStorage } from "./KnowledgeStorage";
import type { KnowledgeGraph } from "./types";

export function useKnowledgeGraphs(studyId?: string) {
  const auth = useOptionalAuth();
  const authLoading = auth?.isLoading ?? false;
  const accountScope = auth?.session?.user.id ?? "offline";
  const [graphs, setGraphs] = useState<KnowledgeGraph[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const requestVersion = useRef(0);
  const refresh = useCallback(async (clear = false) => {
    const version = ++requestVersion.current;
    if (clear) {
      setGraphs([]);
      setIsLoading(true);
    }
    try {
      const records = studyId ? await KnowledgeStorage.getByStudyId(studyId) : await KnowledgeStorage.load();
      if (version !== requestVersion.current) return;
      setGraphs(records);
    } catch {
      if (version !== requestVersion.current) return;
      setGraphs([]);
    } finally {
      if (version === requestVersion.current) setIsLoading(false);
    }
  }, [studyId]);
  useEffect(() => {
    if (authLoading) {
      requestVersion.current += 1;
      setGraphs([]);
      setIsLoading(true);
      return;
    }
    void refresh(true);
    const onStorage = (event: Event) => {
      const detail = event instanceof CustomEvent ? (event.detail as { scopeChanged?: boolean; store?: string } | undefined) : undefined;
      if (detail?.scopeChanged) {
        void refresh(true);
      } else if (event.type === KNOWLEDGE_UPDATED_EVENT || detail?.store === "knowledge") {
        void refresh(false);
      }
    };
    window.addEventListener(KNOWLEDGE_UPDATED_EVENT, onStorage);
    window.addEventListener(STORAGE_UPDATED_EVENT, onStorage);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener(KNOWLEDGE_UPDATED_EVENT, onStorage);
      window.removeEventListener(STORAGE_UPDATED_EVENT, onStorage);
    };
  }, [accountScope, authLoading, refresh]);
  return { graphs, isLoading, refresh };
}
