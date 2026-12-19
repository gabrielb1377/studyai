"use client";
import { useCallback, useEffect, useState } from "react";
import { IntegrityClient, type IntegrityTimeline } from "./IntegrityClient";
import type { IntegrityReviewStatus } from "./contracts";

export function OrganizerIntegrity({
  ownerId,
  applicationId,
  onUpdated,
}: {
  ownerId: string;
  applicationId: string;
  onUpdated?: () => void;
}) {
  const [data, setData] = useState<IntegrityTimeline | null>(null);
  const [attempt, setAttempt] = useState("");
  const [status, setStatus] = useState<IntegrityReviewStatus>("flagged");
  const [rationale, setRationale] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {setData(await IntegrityClient.timeline(ownerId, applicationId));}, [ownerId, applicationId]);
  useEffect(() => {let active = true; void IntegrityClient.timeline(ownerId, applicationId).then(value => {if (active) setData(value);}).catch(() => {if (active) setMessage("Não foi possível carregar a trilha.");}); return () => {active = false;};}, [ownerId, applicationId]);
  const save = async () => {
    if (busy || !attempt || !rationale.trim()) return;
    setBusy(true); setMessage("");
    try {await IntegrityClient.review(ownerId, applicationId, attempt, status, rationale); setRationale(""); await load(); onUpdated?.(); setMessage("Parecer registrado.");}
    catch {setMessage("Não foi possível registrar o parecer.");} finally {setBusy(false);}
  };
  return <section aria-labelledby="integrity-title" className="space-y-3 border-t pt-4">
    <h3 id="integrity-title" className="font-semibold">Integridade e revisão humana</h3>
    <p className="text-sm text-muted-foreground">Os sinais são indícios sujeitos à revisão humana e não comprovam irregularidade.</p>
    {message && <p role="status">{message}</p>}
    {!data ? <p>Carregando trilha…</p> : data.attempts.length === 0 ? <p>Nenhuma tentativa registrada.</p> : <>
      <label className="grid min-w-0 gap-1">Tentativa<select className="w-full max-w-full min-w-0 rounded border bg-background p-2" value={attempt} onChange={event => setAttempt(event.target.value)}><option value="">Selecione</option>{data.attempts.map(item => <option key={item.id} value={item.id}>{item.user_id} · tentativa {item.attempt_number}</option>)}</select></label>
      {attempt && <>
        <p>Saídas de tela cheia: {data.events.filter(item => item.attempt_id === attempt && item.event_type === "fullscreen_exit").length} · Perdas de foco ou visibilidade: {data.events.filter(item => item.attempt_id === attempt && (item.event_type === "focus_lost" || item.event_type === "visibility_hidden")).length}</p>
        <p>Estado da revisão: {data.reviews.filter(item => item.attempt_id === attempt).at(-1)?.status ?? "pendente"}</p>
        <h4 className="font-medium">Sinais</h4><ul>{data.events.filter(item => item.attempt_id === attempt).map(item => <li key={item.id}>{new Date(item.server_recorded_at).toLocaleString("pt-BR")} · {item.event_type}</li>)}</ul>
        <h4 className="font-medium">Pareceres anteriores</h4><ul>{data.reviews.filter(item => item.attempt_id === attempt).map(item => <li key={item.id}>{new Date(item.created_at).toLocaleString("pt-BR")} · {item.status} · {item.rationale}</li>)}</ul>
        <label className="grid min-w-0 gap-1">Parecer<select className="w-full max-w-full min-w-0 rounded border bg-background p-2" value={status} onChange={event => setStatus(event.target.value as IntegrityReviewStatus)}><option value="cleared">Limpar alerta</option><option value="flagged">Manter em observação</option><option value="invalidated">Invalidar tentativa por irregularidade confirmada</option></select></label>
        <label className="grid gap-1">Justificativa<textarea className="rounded border bg-background p-2" value={rationale} maxLength={2000} onChange={event => setRationale(event.target.value)} /></label>
        <button type="button" disabled={busy || !rationale.trim()} className="rounded border px-3 py-2 focus-visible:outline focus-visible:outline-2" onClick={() => void save()}>Registrar parecer</button>
      </>}
    </>}
  </section>;
}
