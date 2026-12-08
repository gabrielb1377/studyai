"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/features/account/AuthProvider";
import { GamificationClient, type GameDashboard } from "./GamificationClient";
import type { GamificationSummary } from "./GamificationEngine";
import { DEFAULT_PROFILE, type GameProfileData } from "./RpgEngine";

export function useGamification() {
  const auth = useAuth();
  const ownerId = auth.session?.user.id ?? null;
  const [dashboard, setDashboard] = useState<GameDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);

  const reload = useCallback(async () => {
    if (!ownerId) return;
    const current = ++generation.current;
    try {
      const data = await GamificationClient.dashboard(ownerId);
      if (current !== generation.current) return;
      setDashboard(data);
      setError(null);
    } catch {
      if (current === generation.current) setError("Não foi possível carregar seu progresso agora.");
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [ownerId]);

  useEffect(() => {
    generation.current += 1;
    setDashboard(null);
    setError(null);
    if (auth.isLoading) {
      setLoading(true);
      return;
    }
    if (!ownerId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void reload();
  }, [auth.isLoading, ownerId, reload]);

  const applySummary = useCallback((summary: GamificationSummary) => {
    setDashboard((current) => (current ? { ...current, summary } : current));
  }, []);

  /** Registra uma atividade real; o servidor decide o XP. Falhas nunca interrompem o estudo. */
  const record = useCallback(
    async (kind: string, eventKey: string, discipline?: string) => {
      if (!ownerId) return null;
      try {
        const result = await GamificationClient.record(ownerId, { kind, eventKey, ...(discipline ? { discipline } : {}) });
        applySummary(result.summary);
        return result;
      } catch {
        return null;
      }
    },
    [ownerId, applySummary],
  );

  const claim = useCallback(
    async (missionId: string) => {
      if (!ownerId) return;
      try {
        const result = await GamificationClient.claim(ownerId, missionId);
        applySummary(result.summary);
      } catch {
        setError("Não foi possível resgatar a missão.");
      }
    },
    [ownerId, applySummary],
  );

  const saveProfile = useCallback(
    async (data: GameProfileData) => {
      if (!ownerId || !dashboard) return false;
      try {
        const result = await GamificationClient.saveProfile(ownerId, dashboard.profile.version, data);
        setDashboard({ summary: result.summary, profile: result.profile });
        setError(null);
        return true;
      } catch {
        setError("Não foi possível salvar o perfil (talvez ele tenha mudado em outra aba). Recarregue e tente novamente.");
        void reload();
        return false;
      }
    },
    [ownerId, dashboard, reload],
  );

  return {
    ownerId,
    loading,
    error,
    summary: dashboard?.summary ?? null,
    profile: dashboard?.profile.data ?? DEFAULT_PROFILE,
    profileVersion: dashboard?.profile.version ?? 0,
    record,
    claim,
    saveProfile,
    reload,
  };
}

export type GamificationApi = ReturnType<typeof useGamification>;
