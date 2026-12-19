"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AuthClient } from "./AuthClient";
import type { AccountSession } from "./types";
import { StorageManager } from "@/lib/storage/StorageManager";
import { ExperiencePreferencesService } from "@/features/preferences/ExperiencePreferences";
import { SessionOperationManager } from "./SessionOperationManager";
import { SessionLocalData } from "./SessionLocalData";

const SESSION_CHANGE_KEY = "studyai:session-change";

type AuthContextValue = { session: AccountSession | null; isLoading: boolean; refresh: () => Promise<void>; login: (email: string, password: string, rememberDevice?: boolean) => Promise<void>; register: (name: string, email: string, password: string) => Promise<{ verificationToken?: string; emailSent?: boolean; emailWarning?: string }>; logout: () => Promise<void> };
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AccountSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const sessionRef = useRef<AccountSession | null>(null);
  const transition = useRef<Promise<unknown>>(Promise.resolve());
  const bootstrapped = useRef(false);
  const runTransition = useCallback(<T,>(operation: () => Promise<{ session: AccountSession | null; value: T }>, announce = true, persistCurrent = true) => {
    const next = transition.current.catch(() => undefined).then(async () => {
      setIsLoading(true);
      SessionOperationManager.beginTransition();
      try {
        if (persistCurrent) await SessionLocalData.suspend(sessionRef.current?.user.id ?? SessionLocalData.offlineOwnerHint());
        else SessionLocalData.clearOwner();
        const result = await operation();
        const nextOwner = result.session?.user.id ?? SessionLocalData.offlineOwnerHint();
        await StorageManager.setUserScope(result.session?.user.id);
        if (result.session) await SessionLocalData.resume(result.session.user.id);
        else if (SessionLocalData.offlineOwnerHint()) await SessionLocalData.resumeOffline();
        else SessionLocalData.clearRuntime();
        sessionRef.current = result.session;
        setSession(result.session);
        SessionOperationManager.activate(nextOwner);
        ExperiencePreferencesService.invalidate();
        if (announce) localStorage.setItem(SESSION_CHANGE_KEY, crypto.randomUUID());
        return result.value;
      } catch (error) {
        await StorageManager.setUserScope();
        SessionLocalData.clearRuntime();
        sessionRef.current = null;
        setSession(null);
        SessionOperationManager.activate();
        throw error;
      } finally {
        setIsLoading(false);
      }
    });
    transition.current = next;
    return next;
  }, []);
  const refresh = useCallback((announce = true) => runTransition(async () => ({ session: await AuthClient.restoreSession(), value: undefined }), announce), [runTransition]);
  useEffect(() => {
    if (!bootstrapped.current) {
      bootstrapped.current = true;
      // Reload only restores this tab. Other tabs keep their current operations.
      void refresh(false).catch(() => undefined);
    }
    const interval = window.setInterval(() => {
      void AuthClient.request("/auth/refresh", { method: "POST" }).then(() => refresh()).catch(() => undefined);
    }, 12 * 60_000);
    const otherTabChanged = (event: StorageEvent) => {
      if (event.key === SESSION_CHANGE_KEY) void runTransition(async () => ({ session: await AuthClient.restoreSession(), value: undefined }), false, false).catch(() => undefined);
    };
    window.addEventListener("storage", otherTabChanged);
    return () => { window.clearInterval(interval); window.removeEventListener("storage", otherTabChanged); };
  }, [refresh, runTransition]);
  const value = useMemo<AuthContextValue>(() => ({
    session,
    isLoading,
    refresh,
    login: async (email, password, rememberDevice) => {
      await AuthClient.login(email, password, rememberDevice);
      const nextSession = await AuthClient.restoreSession();
      if (!nextSession) {
        throw new Error("Login aceito, mas a sessão não pôde ser confirmada. Verifique se cookies estão habilitados neste navegador.");
      }
      await runTransition(async () => ({ session: nextSession, value: undefined }));
    },
    register: async (name, email, password) => {
      const result = await AuthClient.register(name, email, password);
      const nextSession = await AuthClient.restoreSession();
      if (!nextSession) {
        throw new Error("Conta criada, mas a sessão não pôde ser confirmada. Tente entrar com seu e-mail e senha.");
      }
      await runTransition(async () => ({ session: nextSession, value: undefined }));
      return result;
    },
    logout: () => runTransition(async () => {
      await AuthClient.logout();
      SessionLocalData.clearOwner();
      return { session: null, value: undefined };
    }),
  }), [isLoading, refresh, runTransition, session]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error("useAuth deve ser usado dentro de AuthProvider."); return value; }
export function useOptionalAuth() { return useContext(AuthContext); }
