"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOptionalAuth } from "@/features/account/AuthProvider";
import { STORAGE_UPDATED_EVENT } from "@/lib/storage/StorageManager";
import { ContentStorage, EXTRACTION_UPDATE_EVENT } from "./ContentStorage";
import type { ExtractedContent } from "./ExtractionTypes";

export function useExtraction() {
  const auth = useOptionalAuth();
  const authLoading = auth?.isLoading ?? false;
  const accountScope = auth?.session?.user.id ?? "offline";
  const [records, setRecords] = useState<ExtractedContent[]>([]);
  const [isReady, setIsReady] = useState(false);
  const requestVersion = useRef(0);
  const reload = useCallback(async (clear = false) => {
    const version = ++requestVersion.current;
    if (clear) {
      setRecords([]);
      setIsReady(false);
    }
    try {
      const loaded = (await ContentStorage.load()).records;
      if (version !== requestVersion.current) return;
      setRecords(loaded);
      setIsReady(true);
    } catch {
      if (version !== requestVersion.current) return;
      setRecords([]);
      setIsReady(true);
    }
  }, []);

  useEffect(() => {
    if (authLoading) {
      requestVersion.current += 1;
      setRecords([]);
      setIsReady(false);
      return;
    }
    void reload(true);
    const handleReload = () => { void reload(false); };
    const handleStorageReload = (event: Event) => {
      const detail = event instanceof CustomEvent ? (event.detail as { scopeChanged?: boolean; store?: string } | undefined) : undefined;
      if (detail?.scopeChanged) {
        void reload(true);
      } else if (!detail?.store || detail.store === "contents") {
        void reload(false);
      }
    };
    window.addEventListener(EXTRACTION_UPDATE_EVENT, handleReload);
    window.addEventListener(STORAGE_UPDATED_EVENT, handleStorageReload);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener(EXTRACTION_UPDATE_EVENT, handleReload);
      window.removeEventListener(STORAGE_UPDATED_EVENT, handleStorageReload);
    };
  }, [accountScope, authLoading, reload]);

  const statistics = useMemo(() => ({
    total: records.length,
    processing: records.filter((record) => record.status === "processing").length,
    extracted: records.filter((record) => record.status === "extracted").length,
    errors: records.filter((record) => record.status === "error").length,
    ocr: records.filter((record) => record.metadata.ocrPerformed).length,
    ocrPages: records.reduce((total, record) => total + (record.pipeline?.ocrPages ?? record.metadata.ocrPages ?? 0), 0),
    reviewedPages: records.reduce((total, record) => total + (record.pipeline?.reviewedPages ?? record.metadata.reviewedPages ?? 0), 0),
    pendingReviewPages: records.reduce(
      (total, record) => total + (record.pages?.filter((page) => page.status === "review" || page.status === "error").length ?? 0),
      0,
    ),
    transcriptions: records.filter((record) => record.metadata.transcriptionPerformed).length,
    processingTimeMs: records.reduce(
      (total, record) => total + (record.metadata.processingTimeMs ?? 0),
      0,
    ),
  }), [records]);

  return { records, statistics, isReady };
}
