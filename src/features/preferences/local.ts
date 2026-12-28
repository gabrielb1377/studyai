"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useOptionalAuth } from "@/features/account/AuthProvider";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";

const CHANGE = "studyai:local-change";
function subscribe(change: () => void) {
  window.addEventListener("storage", change);
  window.addEventListener(CHANGE, change);
  return () => { window.removeEventListener("storage", change); window.removeEventListener(CHANGE, change); };
}
export function preferenceKey(name: string, owner?: string) {
  return `studyai:v15:${owner ?? SessionOperationManager.current().userId ?? "guest"}:${name}`;
}

export function savePreference(name: string, value: unknown, owner?: string) {
  const key = preferenceKey(name, owner);
  if (value === undefined) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event(CHANGE));
}

/** Preferências locais isoladas por conta. */
export function useLocalPreference<T>(name: string, fallback: T) {
  const auth = useOptionalAuth();
  const owner = auth?.session?.user.id ?? SessionOperationManager.current().userId ?? "guest";
  const key = preferenceKey(name, owner);
  const raw = useSyncExternalStore(subscribe, () => {
    try { return auth?.isLoading ? null : localStorage.getItem(key); } catch { return null; }
  }, () => null);
  const value = useMemo(() => {
    try { return raw === null ? fallback : JSON.parse(raw) as T; } catch { return fallback; }
  }, [raw, fallback]);
  const save = useCallback((next: T | undefined) => savePreference(name, next, owner), [name, owner]);
  return [value, save] as const;
}
