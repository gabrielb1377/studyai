"use client";

import {useEffect,useState} from "react";
import {useAuth} from "@/features/account/AuthProvider";
import {productRequest} from "./ProductProvider";
import type {Flag} from "./contract";

type Stats = {live:boolean;flags:Record<Flag,boolean>;plans:Array<{plan:string;users:string;active:string;requests:string;tokens:string;own_requests:string;own_tokens:string}>;
  games:Array<{activity:string;players:string;returning_players:string}>};
export function AdminPanel({owner}:{owner:string}) {
  const {session} = useAuth();
  const [stats,setStats] = useState<Stats>(), [busy,setBusy] = useState(false),[error,setError] = useState("");
  const active = session?.user.id === owner;
  useEffect(() => {
    if (!active) return;
    let live = true;
    void productRequest<Stats>(owner,"/api/product?admin").then(s => {if(live) setStats(s);}).catch(() => {if (live) setError("Sem acesso às métricas.");});
    return () => {live=false;};
  },[active,owner]);
  if (!active) return null;
  if (!stats) return <p role="status">{error || "Carregando dados agregados…"}</p>;
  const change = async (name:string,enabled:boolean) => {
    setBusy(true);setError("");
    try {setStats(await productRequest(owner,"/api/product",{type:"flag",name,enabled}));}
    catch {setError("A alteração não foi salva.");} finally {setBusy(false);}
  };
  const users = stats.plans.reduce((n,p) => n+Number(p.users),0);
  const paid = stats.plans.filter(p => ["pro","team"].includes(p.plan)).reduce((n,p) => n+Number(p.users),0);
  return <main className="space-y-4 text-sm">
    <h1 className="text-2xl font-semibold">Produto e receita</h1>
    {error && <p role="alert">{error}</p>}
    {stats.live ? <>
      <p>Planos pagos ativos · {paid} de {users} contas ({users ? (100*paid/users).toFixed(1) : 0}%). Receita e conversão histórica aguardam o gateway.</p>
      <h2 className="font-semibold">Atividade de 30 dias e uso de IA do mês</h2>
      <div className="grid gap-3 sm:grid-cols-2">{stats.plans.map(p => <div className="rounded-xl bg-card p-4" key={p.plan}>
        <strong>{p.plan} · {p.active} ativos de {p.users}</strong><p>Compartilhado · {p.requests} chamadas · {p.tokens} tokens</p>
        <p>BYOK · {p.own_requests} chamadas · {p.own_tokens} tokens</p></div>)}</div>
      <h2 className="font-semibold">Retorno em mais de um dia nos últimos 30 dias</h2>
      {stats.games.length ? stats.games.map(g => <p key={g.activity}>{g.activity.slice(5)} · {g.returning_players} de {g.players}</p>) : <p>Sem partidas registradas.</p>}
    </> : <p>Banco não configurado. As métricas estão indisponíveis e as opções duram apenas nesta execução.</p>}
    <h2 className="font-semibold">Recursos</h2>
    {Object.entries(stats.flags).map(([name,value]) => <label key={name} className="flex min-h-10 items-center gap-3">
      <input type="checkbox" disabled={busy} checked={value} onChange={e => void change(name,e.target.checked)} />{name}</label>)}
    <p>As opções de pagamento e anúncios habilitam somente simulações.</p>
  </main>;
}
