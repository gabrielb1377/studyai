"use client";
import { useEffect, useRef, useState } from "react";
import { IntegrityClient } from "./IntegrityClient";
import type { IntegrityEventType } from "./contracts";

export function ParticipantIntegrity({ownerId, applicationId, attemptId}: {ownerId: string; applicationId: string; attemptId: string}) {
  const [fullscreen, setFullscreen] = useState(false);
  const [message, setMessage] = useState("");
  const last = useRef<Record<string, number>>({});
  useEffect(() => {
    let active = true;
    const send = (type: IntegrityEventType) => {
      const now = Date.now(); if (now - (last.current[type] ?? 0) < 1500) return; last.current[type] = now;
      void IntegrityClient.event(ownerId, applicationId, attemptId, type).then(() => {if (active) setMessage("Sinal registrado para revisão humana.");}).catch(() => {if (active) setMessage("Não foi possível registrar o sinal; sua prova continua disponível.");});
    };
    const onFullscreen = () => { const enabled = Boolean(document.fullscreenElement); setFullscreen(enabled); send(enabled ? "fullscreen_enter" : "fullscreen_exit"); };
    const onVisibility = () => {if (document.visibilityState === "hidden") send("visibility_hidden");};
    const onBlur = () => send("focus_lost");
    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    return () => {active = false; document.removeEventListener("fullscreenchange", onFullscreen); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("blur", onBlur);};
  }, [ownerId, applicationId, attemptId]);
  const enter = async () => {try {await document.documentElement.requestFullscreen();} catch {setMessage("Tela cheia indisponível neste navegador.");}};
  return <div className="space-y-2 text-sm">
    <p className="break-all text-muted-foreground">Participante: {ownerId} · Tentativa: {attemptId}</p>
    <p>Sinais de foco e tela cheia auxiliam a revisão humana. Eles não bloqueiam capturas nem identificam aplicativos externos ou autoria por IA.</p>
    <button type="button" className="rounded border px-3 py-2 focus-visible:outline focus-visible:outline-2" onClick={() => void enter()} disabled={fullscreen}>Usar tela cheia</button>
    {!fullscreen && <p>Tela cheia não está ativa.</p>}
    {message && <p role="status">{message}</p>}
  </div>;
}
