"use client";

import { preferenceKey,savePreference,useLocalPreference } from "@/features/preferences/local";
import { advance,initialSeason,seasonStats,type Action,type Season } from "./season";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";

export function useSeason() {
  const [data] = useLocalPreference("season",initialSeason);
  return {data,...seasonStats(data)};
}

function chime(s:Season) {
  if (!s.effects || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  navigator.vibrate?.(25);
  if (!window.AudioContext) return;
  const ctx = new AudioContext();
  const wave = ctx.createOscillator(), gain = ctx.createGain();
  wave.frequency.value = s.medals.includes("Som de sino") ? 880 : 528;
  gain.gain.setValueAtTime(.035,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.2);
  wave.connect(gain).connect(ctx.destination);wave.onended = () => void ctx.close();wave.start();wave.stop(ctx.currentTime+.21);
}
export async function playAction(action:Action) {
  if (typeof window === "undefined") return false;
  const owner = SessionOperationManager.current().userId ?? "guest";
  const key = preferenceKey("season",owner);
  const update = () => {
    if (key !== preferenceKey("season")) return false;
    const data = JSON.parse(localStorage.getItem(key) ?? "null") as Season | null ?? initialSeason;
    const next = advance(data,action);
    if (data === next) return false;
    savePreference("season",next,owner);
    if (action.type === "award" || action.type === "open" || action.type === "chest") {
      try {chime(next);} catch { /* Feedback sonoro opcional. */ }
      window.dispatchEvent(new CustomEvent("studyai:reward",{detail:{xp:next.xp - data.xp,action}}));
    }
    return true;
  };
  try { return navigator.locks ? await navigator.locks.request(key,update) : update(); } catch { return false; }
}
