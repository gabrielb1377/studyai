"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/features/account/AuthProvider";
import { AuthClient } from "@/features/account/AuthClient";
import { SessionOperationManager, type SessionOperation } from "@/features/account/SessionOperationManager";
import { feedbackCategories, feedbackPriorities, feedbackReasons, feedbackStatuses, type FeedbackAssistant, type FeedbackCategory, type FeedbackDetail, type FeedbackReport, type FeedbackStatus } from "./contracts";
import { FeedbackForm, endpoint, selectClass } from "./FeedbackForm";

type ListResponse = { reports: FeedbackReport[]; hasMore: boolean; canAdmin: boolean; counts: { category: FeedbackCategory; status: FeedbackStatus; count: number }[] };
type Props = { initialCategory: FeedbackCategory; assistant?: FeedbackAssistant; contextPath: string };
const fmtDate = (date: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(date));

function Options({ labels, placeholder }: { labels: Record<string, string>; placeholder?: string }) {
  return <>{placeholder && <option value="">{placeholder}</option>}{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</>;
}

export function FeedbackWorkspace(props: Props) {
  const auth = useAuth();
  const scope = SessionOperationManager.current();
  if (auth.isLoading || scope.suspended) return <p role="status">Preparando a sessão…</p>;
  if (!auth.session || scope.userId !== auth.session.user.id) return <section className="space-y-3">
    <p>Entre na sua conta para enviar um relato e acompanhar as atualizações.</p>
    <Button asChild><Link href="/conta">Abrir Conta</Link></Button>
  </section>;
  return <ReportPanel key={`${scope.generation}:${props.initialCategory}:${props.assistant ?? ""}:${props.contextPath}`} owner={auth.session.user.id} {...props} />;
}

function ReportPanel({ owner, initialCategory, assistant, contextPath }: Props & { owner: string }) {
  const [view, setView] = useState<"mine" | "new" | "admin">(assistant || contextPath ? "new" : "mine");
  const [list, setList] = useState<ListResponse>();
  const [canAdmin, setCanAdmin] = useState(false);
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<FeedbackDetail>();
  const admin = view === "admin";

  useEffect(() => {
    if (view === "new") return;
    const op = SessionOperationManager.start(owner);
    let active = true;
    const params = new URLSearchParams({ scope: view, category, status, offset: String(offset), q: search });
    setLoading(true);
    setError("");
    void AuthClient.request<ListResponse>(`${endpoint}?${params}`, { operation: op })
      .then((result) => { if (active) { setList(result); setCanAdmin(result.canAdmin); } })
      .catch((cause) => { if (active && !op.signal.aborted) { setError(cause.message); setList(undefined); } })
      .finally(() => { op.release(); if (active) setLoading(false); });
    return () => { active = false; };
  }, [owner, view, category, status, offset, search, version]);

  useEffect(() => {
    if (!selected || view === "new") return;
    const op = SessionOperationManager.start(owner);
    let active = true;
    const params = new URLSearchParams({ scope: view, id: selected });
    void AuthClient.request<{ report: FeedbackDetail }>(`${endpoint}?${params}`, { operation: op })
      .then(({ report }) => { if (active) setDetail(report); })
      .catch((cause) => { if (active && !op.signal.aborted) { setError(cause.message); setSelected(undefined); } })
      .finally(() => op.release());
    return () => { active = false; };
  }, [owner, selected, view, version]);

  function choose(next: typeof view) {
    setSelected(undefined); setDetail(undefined); setNotice(""); setError(""); setList(undefined);
    setOffset(0); setCategory(""); setStatus(""); setSearch(""); setView(next);
  }

  const total = (key: "category" | "status", value: string) =>
    list?.counts.filter((item) => item[key] === value).reduce((sum, item) => sum + item.count, 0) ?? 0;

  return (
    <div className="space-y-4">
      <nav aria-label="Opções de feedback" className="flex flex-wrap gap-2 border-b pb-3">
        <Button type="button" variant={view === "new" ? "default" : "outline"} aria-pressed={view === "new"} onClick={() => choose("new")}>Novo relato</Button>
        <Button type="button" variant={view === "mine" ? "default" : "ghost"} aria-pressed={view === "mine"} onClick={() => choose("mine")}>Meus relatos</Button>
        {canAdmin && <Button type="button" variant={admin ? "default" : "ghost"} aria-pressed={admin} onClick={() => choose("admin")}>Administração</Button>}
      </nav>
      {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}<Button type="button" variant="outline" size="sm" onClick={() => setVersion((v) => v + 1)}>Recarregar</Button></div>}
      {view === "new" ? <FeedbackForm owner={owner} category={initialCategory} assistant={assistant} contextPath={contextPath}
        onCancel={() => choose("mine")} onSent={() => { choose("mine"); setNotice("Relato recebido."); }} />
        : selected ? (
          <>
            <Button type="button" variant="ghost" onClick={() => { setSelected(undefined); setDetail(undefined); setError(""); }}>Voltar aos relatos</Button>
            {detail?.id === selected ? <ReportDetails key={`${detail.id}:${detail.revision}`} report={detail} admin={admin} owner={owner}
              onChange={(withdrawn) => {
                setVersion((v) => v + 1);
                if (withdrawn) { setSelected(undefined); setDetail(undefined); }
                setNotice(withdrawn ? "Relato retirado." : "Atualização salva.");
              }} /> : <p role="status">Carregando relato…</p>}
          </>
        ) : (
          <>
            <h2 className="type-section-title">{admin ? "Administrar relatos" : "Meus relatos"}</h2>
            {admin && list && <details className="border-b pb-3">
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">Indicadores gerais</summary>
              <div className="grid gap-4 sm:grid-cols-2">
                {([["category", feedbackCategories], ["status", feedbackStatuses]] as const).map(([key, labels]) =>
                  <dl key={key} className="divide-y text-sm">{Object.entries(labels).map(([value, label]) => <div key={value} className="flex justify-between gap-2 py-1"><dt>{label}</dt><dd>{total(key, value)}</dd></div>)}</dl>
                )}
              </div>
            </details>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-medium">Categoria<select className={selectClass} value={category} onChange={(event) => { setOffset(0); setCategory(event.target.value); }}><Options labels={feedbackCategories} placeholder="Todas" /></select></label>
              <label className="grid gap-1 text-sm font-medium">Status<select className={selectClass} value={status} onChange={(event) => { setOffset(0); setStatus(event.target.value); }}><Options labels={feedbackStatuses} placeholder="Todos" /></select></label>
            </div>
            {admin && <form className="flex items-end gap-2" onSubmit={(event) => {
              event.preventDefault(); setOffset(0); setSearch(String(new FormData(event.currentTarget).get("q") ?? ""));
            }}><label className="grid min-w-0 flex-1 gap-1 text-sm font-medium">Buscar por título<Input type="search" name="q" maxLength={120} defaultValue={search} /></label><Button type="submit" variant="outline">Buscar</Button></form>}
            {loading && <p role="status" className="text-sm text-muted-foreground">Carregando relatos…</p>}
            {!loading && list && (list.reports.length ? <ul className="divide-y border-y">
              {list.reports.map((report) => <li key={report.id}>
                <button type="button" className="grid min-h-11 w-full gap-1 rounded-md px-2 py-3 text-left hover:bg-accent sm:grid-cols-[minmax(0,1fr)_12rem]" onClick={() => { setError(""); setSelected(report.id); }}>
                  <span className="break-words font-medium [overflow-wrap:anywhere]">{report.title}</span>
                  <span className="text-sm text-muted-foreground">{feedbackCategories[report.category]} · {feedbackStatuses[report.status]}{report.priority && ` · ${feedbackPriorities[report.priority]}`}</span>
                </button>
              </li>)}
            </ul> : <p className="border-t py-4 text-sm text-muted-foreground">Nenhum relato para os filtros atuais.</p>)}
            <div className="flex gap-2">
              {offset > 0 && <Button variant="outline" onClick={() => setOffset((n) => n - 25)}>Página anterior</Button>}
              {list?.hasMore && <Button variant="outline" onClick={() => setOffset((n) => n + 25)}>Próxima página</Button>}
            </div>
          </>
        )}
    </div>
  );
}

function ReportDetails({ report, admin, owner, onChange }: { report: FeedbackDetail; admin: boolean; owner: string; onChange: (withdrawn: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [operation, setOperation] = useState<SessionOperation | null>(null);

  async function mutate(body?: FormData) {
    if (operation) return;
    const op = SessionOperationManager.start(owner);
    setOperation(op); setBusy(true); setError("");
    try {
      await AuthClient.request(body ? endpoint : `${endpoint}?id=${report.id}`, {
        method: body ? "PATCH" : "DELETE", operation: op,
        body: body ? JSON.stringify({ ...Object.fromEntries(body), id: report.id, revision: report.revision }) : undefined,
      });
      op.assertCurrent();
      onChange(!body);
    } catch (cause) {
      if (!op.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível atualizar o relato.");
    } finally {
      op.release(); setOperation(null); setBusy(false);
    }
  }

  const payload = report.payload;
  return (
    <article className="max-w-3xl space-y-4 break-words [overflow-wrap:anywhere]">
      <header><h2 className="type-section-title">{report.title}</h2><p className="text-sm text-muted-foreground">{feedbackCategories[report.category]} · {feedbackStatuses[report.status]} · {fmtDate(report.createdAt)}</p></header>
      <p className="whitespace-pre-wrap">{payload.description}</p>
      <dl className="space-y-2 text-sm">
        {[
          ["Tela", payload.path], ["Passos", payload.steps], ["Esperado", payload.expected], ["Observado", payload.observed],
          ["Origem", payload.assistant], ["Avaliação", payload.rating === "positive" ? "Positiva" : payload.rating === "negative" ? "Negativa" : ""], ["Motivo", payload.reason && feedbackReasons[payload.reason]],
          ["Identificador administrativo", admin ? report.id : ""],
        ].filter(([,value]) => value).map(([label, value]) => <div key={label}><dt className="font-medium">{label}</dt><dd className="whitespace-pre-wrap text-muted-foreground">{value}</dd></div>)}
      </dl>
      <section className="border-t pt-3">
        <h3 className="font-semibold">Histórico de atualizações</h3>
        {report.events.length ? <ol className="divide-y">
          {report.events.map((item, index) => <li key={index} className="space-y-1 py-3 text-sm">
            <p>{feedbackStatuses[item.status]}{item.priority && ` · ${feedbackPriorities[item.priority]}`} · {fmtDate(item.createdAt)}</p>
            {item.reply && <p className="whitespace-pre-wrap">Resposta: {item.reply}</p>}
            {item.privateNote && <p className="whitespace-pre-wrap">Nota privada: {item.privateNote}</p>}
            {item.duplicateOf && <p>Relacionado a {item.duplicateOf}</p>}
          </li>)}
        </ol> : <p className="py-2 text-sm text-muted-foreground">Nenhuma atualização até agora.</p>}
      </section>
      {admin && <form className="space-y-3 border-t pt-3" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void mutate(new FormData(event.currentTarget)); }}>
        <h3 className="font-semibold">Atualizar relato</h3>
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium">Status<select name="status" defaultValue={report.status} className={selectClass}><Options labels={feedbackStatuses} /></select></label>
          <label className="grid gap-1.5 text-sm font-medium">Prioridade<select name="priority" defaultValue={report.priority} className={selectClass}><Options labels={feedbackPriorities} /></select></label>
          <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">Duplicado de (ID do relato)<Input name="duplicateOf" defaultValue={report.duplicateOf ?? ""} maxLength={36} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Resposta visível ao usuário<Textarea name="reply" maxLength={2000} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Nota privada<Textarea name="privateNote" maxLength={2000} /></label>
        </fieldset>
        <Button type="submit" disabled={busy}>Salvar atualização</Button>
      </form>}
      {report.canWithdraw && (confirm ? <div className="flex flex-wrap items-center gap-2">
        <p className="w-full text-sm">Retirar exclui este relato. Confirma?</p>
        <Button variant="destructive" disabled={busy} onClick={() => void mutate()}>Confirmar retirada</Button>
        <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Manter relato</Button>
      </div> : <Button variant="outline" onClick={() => setConfirm(true)}>Retirar relato</Button>)}
      {busy && <p role="status">Salvando…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </article>
  );
}
