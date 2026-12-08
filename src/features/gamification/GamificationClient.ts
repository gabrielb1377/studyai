import { futureCall } from "@/features/future-modules/futureApi";
import type { GamificationSummary } from "./GamificationEngine";
import type { GameProfileData } from "./RpgEngine";

export interface GameDashboard {
  summary: GamificationSummary;
  profile: { version: number; data: GameProfileData };
}

export interface RecordResponse {
  created: boolean;
  capped: boolean;
  xp: number;
  coins: number;
  summary: GamificationSummary;
}

export const GamificationClient = {
  dashboard: (ownerId: string) => futureCall<GameDashboard>(ownerId, "GET", "/api/gamification"),
  record: (ownerId: string, input: { kind: string; eventKey: string; discipline?: string; sourceRef?: string }) =>
    futureCall<RecordResponse>(ownerId, "POST", "/api/gamification/events", input),
  claim: (ownerId: string, missionId: string) =>
    futureCall<{ created: boolean; summary: GamificationSummary }>(ownerId, "POST", "/api/gamification/missions", { missionId }),
  saveProfile: (ownerId: string, expectedVersion: number, data: GameProfileData) =>
    futureCall<{ profile: { version: number; data: GameProfileData }; summary: GamificationSummary }>(ownerId, "PUT", "/api/gamification/profile", {
      expectedVersion,
      data,
    }),
};
