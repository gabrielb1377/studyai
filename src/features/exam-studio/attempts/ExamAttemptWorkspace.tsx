"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SessionOperationManager } from "@/features/account/SessionOperationManager";
import type { AssetRef, ParticipantQuestion } from "../contracts";
import { ExamAttemptClient, AttemptApiError } from "./ExamAttemptClient";
import { isAnswered, type AttemptAnswer, type AttemptSnapshot, type SaveAttemptAnswers } from "./contracts";
import { ParticipantIntegrity } from "../integrity/ParticipantIntegrity";
import { ParticipantResultPanel } from "../grading/ParticipantResultPanel";

type Answers = Record<string, AttemptAnswer>;

function AttemptMedia({ asset, applicationId, attemptId, ownerId }: {asset: AssetRef; applicationId: string; attemptId: string; ownerId: string}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    let operation: ReturnType<typeof SessionOperationManager.start>;
    try { operation = SessionOperationManager.start(ownerId); } catch { setFailed(true); return; }
    const path = `/api/exam-studio/applications/${encodeURIComponent(applicationId)}/attempts/${encodeURIComponent(attemptId)}/assets/${encodeURIComponent(asset.fileId)}`;
    void fetch(path, {cache: "no-store", signal: operation.signal, headers: {"x-studyai-session-user": ownerId}}).then(async response => {
      if (!response.ok) throw new Error("asset unavailable");
      const blob = await response.blob(); operation.assertCurrent();
      if (active) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
    }).catch(() => { if (active && !operation.signal.aborted) setFailed(true); }).finally(() => operation.release());
    return () => {active = false; if (objectUrl) URL.revokeObjectURL(objectUrl);};
  }, [applicationId, attemptId, asset.fileId, ownerId]);
  if (failed) return <p role="status">Mídia indisponível: {asset.alternative}</p>;
  if (!url) return <p role="status">Carregando mídia…</p>;
  if (asset.kind === "image") {
    // Private Blob URLs cannot be passed through the public Next image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={asset.alternative} className="max-h-96 max-w-full" />;
  }
  if (asset.kind === "audio") return <audio controls src={url} aria-label={asset.alternative} />;
  return <video controls src={url} aria-label={asset.alternative} className="max-h-96 max-w-full" />;
}

export function AnswerControl({ question, answer, onChange }: { question: ParticipantQuestion; answer?: AttemptAnswer; onChange: (answer: AttemptAnswer) => void }) {
  switch (question.kind) {
    case "single_choice":
      return <div className="space-y-2">{question.fields.options.map(option => <label key={option.id} className="flex gap-2"><input type="radio" name="answer" checked={answer?.kind === "single_choice" && answer.optionId === option.id} onChange={() => onChange({kind: "single_choice", optionId: option.id})} />{option.text}</label>)}</div>;
    case "multiple_choice": {
      const selected = answer?.kind === "multiple_choice" ? answer.optionIds : [];
      return <div className="space-y-2">{question.fields.options.map(option => <label key={option.id} className="flex gap-2"><input type="checkbox" checked={selected.includes(option.id)} onChange={event => onChange({kind: "multiple_choice", optionIds: event.target.checked ? [...selected, option.id] : selected.filter(id => id !== option.id)})} />{option.text}</label>)}</div>;
    }
    case "true_false":
      return <div className="space-y-2">{[true, false].map(value => <label key={String(value)} className="flex gap-2"><input type="radio" name="answer" checked={answer?.kind === "true_false" && answer.value === value} onChange={() => onChange({kind: "true_false", value})} />{value ? "Verdadeiro" : "Falso"}</label>)}</div>;
    case "matching": {
      const pairs = answer?.kind === "matching" ? answer.pairs : [];
      return <div className="space-y-3">{question.fields.left.map(entry => <label key={entry.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">{entry.text}<select aria-label={entry.text} className="w-full min-w-0 rounded-md border bg-background p-2" value={pairs.find(pair => pair.leftId === entry.id)?.rightId ?? ""} onChange={event => onChange({kind: "matching", pairs: [...pairs.filter(pair => pair.leftId !== entry.id), ...(event.target.value ? [{leftId: entry.id, rightId: event.target.value}] : [])]})}><option value="">Selecione</option>{question.fields.right.map(right => <option key={right.id} value={right.id}>{right.text}</option>)}</select></label>)}</div>;
    }
    case "ordering": {
      const ids = answer?.kind === "ordering" ? answer.entryIds : question.fields.entries.map(entry => entry.id);
      return <ol className="space-y-2">{ids.map((id, index) => <li key={id} className="flex flex-wrap items-center gap-2"><span className="flex-1">{index + 1}. {question.fields.entries.find(entry => entry.id === id)?.text}</span>{[-1, 1].map(delta => <Button key={delta} type="button" size="sm" variant="outline" disabled={index + delta < 0 || index + delta >= ids.length} aria-label={`${delta < 0 ? "Subir" : "Descer"} ${question.fields.entries.find(entry => entry.id === id)?.text}`} onClick={() => { const next = [...ids]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; onChange({kind: "ordering", entryIds: next}); }}>{delta < 0 ? "↑" : "↓"}</Button>)}</li>)}</ol>;
    }
    case "fill_blank": {
      const values = answer?.kind === "fill_blank" ? answer.values : {};
      return <div className="space-y-3">{question.fields.blanks.map(blank => <label key={blank.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">{blank.text}<input className="w-full min-w-0 rounded-md border bg-background p-2" value={values[blank.id] ?? ""} onChange={event => onChange({kind: "fill_blank", values: {...values, [blank.id]: event.target.value}})} /></label>)}</div>;
    }
    case "calculation":
      return <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">Resposta numérica{question.fields.unit ? ` (${question.fields.unit})` : ""}<input type="number" className="w-full min-w-0 rounded-md border bg-background p-2" value={answer?.kind === "calculation" ? answer.value ?? "" : ""} onChange={event => { if (event.target.value === "" || Number.isFinite(event.target.valueAsNumber)) onChange({kind: "calculation", value: event.target.value === "" ? null : event.target.valueAsNumber, ...(question.fields.unit ? {unit: question.fields.unit} : {})}); }} /></label>;
    case "short_answer": case "essay": case "programming":
      return <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">Sua resposta<textarea className="min-h-28 w-full min-w-0 rounded-md border bg-background p-2" value={answer?.kind === question.kind ? answer.text : ""} onChange={event => onChange({kind: question.kind, text: event.target.value})} /></label>;
  }
}

function errorText(error: unknown) {
  if (error instanceof AttemptApiError && error.code === "ALREADY_IN_PROGRESS") return "Já existe uma tentativa em andamento. Recarregue a página para retomá-la.";
  if (error instanceof AttemptApiError && error.code === "REVISION_CONFLICT") return "Esta tentativa foi alterada em outra sessão. Suas alterações locais foram mantidas; recarregue somente depois de registrá-las em local seguro.";
  if (error instanceof AttemptApiError && error.code === "APPLICATION_PAUSED") return "A aplicação está pausada pelo organizador.";
  if (error instanceof AttemptApiError && error.code === "ATTEMPT_TERMINAL") return "O prazo terminou ou a tentativa já foi finalizada. Atualize para consultar o resultado.";
  return "Não foi possível comunicar com o servidor. Suas alterações permanecem nesta tela; tente novamente.";
}

export function ExamAttemptWorkspace({ applicationId, ownerId, maxAttempts, canStart, onAttemptCountChange }: { applicationId: string; ownerId: string; maxAttempts: number; canStart: boolean; onAttemptCountChange: (count: number) => void }) {
  const [attempt, setAttempt] = useState<AttemptSnapshot | null>(null);
  const attemptRef = useRef<AttemptSnapshot | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const answersRef = useRef<Answers>({});
  const dirtyRef = useRef<Answers>({});
  const pendingRef = useRef<SaveAttemptAnswers | null>(null);
  const running = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [confirmStart, setConfirmStart] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const startKey = useRef<string | null>(null);
  const submitKey = useRef<string | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const clock = useRef<{ deadline: number; at: number } | null>(null);
  const alive = useRef(true);

  const apply = useCallback((value: AttemptSnapshot, replaceAnswers = false) => {
    attemptRef.current = value;
    setAttempt(value);
    onAttemptCountChange(value.attemptNumber);
    if (replaceAnswers) { answersRef.current = value.answers; setAnswers(value.answers); }
    clock.current = value.deadlineAt ? {deadline: Date.parse(value.deadlineAt) - Date.parse(value.serverNow), at: performance.now()} : null;
  }, [onAttemptCountChange]);
  const execute = useCallback(async <T,>(fn: (operation: ReturnType<typeof SessionOperationManager.start>) => Promise<T>) => {
    const operation = SessionOperationManager.start(ownerId);
    try { return await fn(operation); } finally { operation.release(); }
  }, [ownerId]);
  useEffect(() => {
    alive.current = true;
    void execute(op => ExamAttemptClient.latest(applicationId, op)).then(value => { if (alive.current && value) apply(value, true); }).catch(error => { if (alive.current) setMessage(errorText(error)); }).finally(() => { if (alive.current) setLoading(false); });
    return () => { alive.current = false; };
  }, [applicationId, execute, apply]);
  useEffect(() => {
    const tick = () => setSeconds(clock.current ? Math.max(0, Math.ceil((clock.current.deadline - (performance.now() - clock.current.at)) / 1000)) : null);
    tick(); const id = window.setInterval(tick, 1000); return () => window.clearInterval(id);
  }, [attempt]);
  useEffect(() => {
    if (!attempt || attempt.status !== "in_progress") return;
    const heartbeat = () => {
      void execute(op => ExamAttemptClient.read(applicationId, attempt.attemptId, op)).then(value => {
        if (!alive.current || attemptRef.current?.attemptId !== value.attemptId) return;
        if (value.status !== "in_progress") {
          if (pendingRef.current || Object.keys(dirtyRef.current).length) setMessage("A tentativa terminou; copie as alterações locais ainda não salvas.");
          else apply(value);
        } else if (value.questions.length && !attemptRef.current.questions.length) {
          apply(value, true);
        }
      }).catch(() => { /* Os erros de gravação são informados no próximo salvamento. */ });
    };
    const timer = window.setInterval(heartbeat, 10_000);
    const untilStart = Date.parse(attempt.startedAt) - Date.parse(attempt.serverNow);
    const openingTimer = attempt.questions.length === 0 && untilStart > 0 && untilStart < 2_147_483_647
      ? window.setTimeout(heartbeat, untilStart) : undefined;
    return () => {window.clearInterval(timer); if (openingTimer !== undefined) window.clearTimeout(openingTimer);};
  }, [applicationId, attempt, execute, apply]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty || busy) { event.preventDefault(); event.returnValue = ""; } };
    const guardLink = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (link && (dirty || busy) && !window.confirm("Há alterações não confirmadas. Deseja sair mesmo assim?")) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardLink, true);
    return () => {window.removeEventListener("beforeunload", warn); document.removeEventListener("click", guardLink, true);};
  }, [dirty, busy]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (running.current) return false;
    const current = attemptRef.current;
    if (!current || current.status !== "in_progress") return false;
    running.current = true;
    setBusy(true);
    try {
      while (pendingRef.current || Object.keys(dirtyRef.current).length) {
        if (!pendingRef.current) {
          pendingRef.current = {requestId: crypto.randomUUID(), expectedRevision: attemptRef.current!.revision, answers: dirtyRef.current};
          dirtyRef.current = {};
        }
        const saved = await execute(op => ExamAttemptClient.save(applicationId, current.attemptId, pendingRef.current!, op));
        if (!alive.current) return false;
        pendingRef.current = null;
        apply(saved);
      }
      setDirty(false); setMessage(null); return true;
    } catch (error) { if (alive.current) {setDirty(true); setMessage(errorText(error));} return false; }
    finally { running.current = false; if (alive.current) setBusy(false); }
  }, [applicationId, execute, apply]);
  useEffect(() => {
    if (!dirty || message || busy) return;
    const timer = window.setTimeout(() => void flush(), 700);
    return () => window.clearTimeout(timer);
  }, [dirty, message, busy, answers, flush]);
  const change = (id: string, answer: AttemptAnswer) => {
    const previousJustification = answersRef.current[id]?.justification;
    const next = answer.justification === undefined && previousJustification !== undefined
      ? {...answer, justification: previousJustification} : answer;
    answersRef.current = {...answersRef.current, [id]: next};
    dirtyRef.current = {...dirtyRef.current, [id]: next};
    setAnswers(answersRef.current); setDirty(true);
  };
  const start = async () => {
    if (running.current) return;
    running.current = true; setBusy(true); setMessage(null);
    startKey.current ??= crypto.randomUUID();
    try { const value = await execute(op => ExamAttemptClient.start(applicationId, startKey.current!, op)); if (alive.current) {apply(value, true); startKey.current = null; submitKey.current = null; setIndex(0); setConfirmStart(false);} }
    catch (error) { if (alive.current) setMessage(errorText(error)); }
    finally {running.current = false; if (alive.current) setBusy(false);}
  };
  const submit = async () => {
    if (running.current) return;
    setSubmitting(true);
    if ((pendingRef.current || Object.keys(dirtyRef.current).length) && !await flush()) { setSubmitting(false); return; }
    const current = attemptRef.current; if (!current) { setSubmitting(false); return; }
    running.current = true; setBusy(true); setMessage(null); submitKey.current ??= crypto.randomUUID();
    try { const value = await execute(op => ExamAttemptClient.submit(applicationId, current.attemptId, {requestId: submitKey.current!, expectedRevision: current.revision}, op)); if (alive.current) {apply(value); setConfirmSubmit(false);} }
    catch (error) {if (alive.current) setMessage(errorText(error));}
    finally {running.current = false; if (alive.current) { setBusy(false); setSubmitting(false); }}
  };
  if (loading) return <p role="status">Carregando tentativa…</p>;
  return <section className="min-w-0 space-y-4 border-t pt-4" aria-label="Tentativa da prova">
    {message && <div role="alert" className="space-y-2"><p>{message}</p>{dirty && <Button type="button" variant="outline" disabled={busy} onClick={() => {setMessage(null); void flush();}}>Tentar salvar novamente</Button>}</div>}
    {canStart && (!attempt || (attempt.status !== "in_progress" && attempt.attemptNumber < maxAttempts)) && (confirmStart ? <div className="space-y-2"><p>Ao confirmar, o prazo será controlado pelo servidor; se houver horário de abertura, as questões aparecerão somente nesse horário.</p><Button type="button" onClick={() => void start()} disabled={busy}>Confirmar início</Button>{" "}<Button type="button" variant="outline" onClick={() => setConfirmStart(false)} disabled={busy}>Cancelar</Button></div> : <Button type="button" onClick={() => {setMessage(null); setConfirmStart(true);}}>Iniciar prova</Button>)}
    {attempt && attempt.status !== "in_progress" && <div role="status" className="space-y-3"><h3 className="font-semibold">{attempt.status === "submitted" ? "Prova enviada" : attempt.status === "invalidated" ? "Tentativa invalidada" : "Tentativa finalizada"}</h3><p>Comprovante: {attempt.attemptId}</p>{attempt.submittedAt && <p>Envio: {new Date(attempt.submittedAt).toLocaleString("pt-BR")}</p>}<ParticipantResultPanel ownerId={ownerId} applicationId={applicationId} attemptId={attempt.attemptId} /></div>}
    {attempt?.status === "in_progress" && (attempt.questions.length === 0 ? <p role="status">Aguardando abertura em {new Date(attempt.startedAt).toLocaleString("pt-BR")}. As questões serão liberadas pelo servidor.</p> : <>
      <ParticipantIntegrity ownerId={ownerId} applicationId={applicationId} attemptId={attempt.attemptId} />
      <div className="flex flex-wrap justify-between gap-2"><p>Questão {index + 1} de {attempt.questions.length}</p><p role="timer">{seconds === null ? "Sem limite de tempo" : `Tempo restante: ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</p></div>
      <p role="status" className="text-sm text-muted-foreground">{busy ? "Salvando…" : dirty ? "Alterações pendentes" : "Respostas salvas"}</p>
      {attempt.questions[index] && (() => {const item = attempt.questions[index]; return <fieldset key={item.itemId} disabled={submitting} className="min-w-0 space-y-4"><legend className="max-w-full whitespace-pre-wrap break-words font-medium">{item.question.prompt}</legend>{item.question.assets.map(asset => <AttemptMedia key={`${asset.fileId}:${asset.hash}`} asset={asset} applicationId={applicationId} attemptId={attempt.attemptId} ownerId={ownerId} />)}<AnswerControl question={item.question} answer={answers[item.itemId]} onChange={value => change(item.itemId, value)} />{item.question.justificationPrompt && <label className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">{item.question.justificationPrompt}<textarea className="min-h-24 w-full min-w-0 rounded-md border bg-background p-2" aria-label="Justificativa" disabled={!answers[item.itemId]} value={answers[item.itemId]?.justification ?? ""} onChange={event => {const answer = answers[item.itemId]; if (answer) change(item.itemId, {...answer, justification: event.target.value});}} />{!answers[item.itemId] && <span className="text-sm text-muted-foreground">Responda à questão para registrar a justificativa.</span>}</label>}</fieldset>;})()}
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={index === 0} onClick={() => setIndex(i => i - 1)}>Anterior</Button><Button type="button" variant="outline" disabled={index >= attempt.questions.length - 1} onClick={() => setIndex(i => i + 1)}>Próxima</Button><Button type="button" variant="outline" onClick={() => setConfirmSubmit(true)}>Revisar e enviar</Button></div>
      {confirmSubmit && <div className="space-y-2 rounded-md border p-3"><p>Você respondeu {attempt.questions.filter(item => answers[item.itemId] && isAnswered(answers[item.itemId])).length} de {attempt.questions.length} questões. Após o envio não será possível alterar as respostas.</p><Button type="button" disabled={busy} onClick={() => void submit()}>Confirmar envio</Button>{" "}<Button type="button" variant="outline" onClick={() => setConfirmSubmit(false)}>Continuar revisando</Button></div>}
    </>)}
  </section>;
}
