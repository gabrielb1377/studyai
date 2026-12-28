"use client";

import { useEffect, useState } from "react";
import { playAction } from "@/features/gamification/localSeason";
import { Button } from "@/components/ui/button";
import { useLocalPreference } from "@/features/preferences/local";
import { compareGrid, datasets, explain, readCsv } from "../services/practice";
import type { SqlLabSession } from "../services/SqlLabService";
import type { LabExecutionResult } from "../types";

export function RegexTester() {
  const [pattern,setPattern] = useState("");
  const [text,setText] = useState("");
  const [spans,setSpans] = useState<number[][]>([]);
  const [message,setMessage] = useState("");
  useEffect(() => {
    setSpans([]); setMessage("");
    if (!pattern || !text) return;
    let worker: Worker | undefined, limit: number | undefined;
    const delay = window.setTimeout(() => {
      worker = new Worker("/regex-runner.js");
      limit = window.setTimeout(() => {worker?.terminate(); setMessage("Tempo esgotado. Simplifique a expressão.");},500);
      worker.onmessage = e => {
        clearTimeout(limit); worker?.terminate();
        setSpans(e.data.spans ?? []); setMessage(e.data.error ?? "");
      };
      worker.postMessage({pattern,text});
    },180);
    return () => {clearTimeout(delay); clearTimeout(limit); worker?.terminate();};
  },[pattern,text]);
  return <details className="my-3 min-w-0 rounded-xl bg-card p-3 text-sm">
    <summary className="cursor-pointer font-medium">Regex Tester</summary>
    <div className="studio-form mt-3 grid min-w-0 gap-2"><label>Expressão regular<input value={pattern} maxLength={240} onChange={e => setPattern(e.target.value)} /></label>
      <label>Texto de teste<textarea value={text} maxLength={12000} onChange={e => setText(e.target.value)} /></label>
      <p role="status">{message || `${spans.length} ocorrências · até 250`}</p>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{spans.map(([a,b],i) => <span key={a}>{text.slice(spans[i-1]?.[1] ?? 0,a)}<mark>{text.slice(a,b)}</mark></span>)}{text.slice(spans.at(-1)?.[1] ?? 0)}</p>
    </div>
  </details>;
}

type Snippet = {name:string; tags:string; query:string};
export function SqlTools({session,code,edit,result}: {session:SqlLabSession; code:string; edit:(v:string)=>void; result?:LabExecutionResult}) {
  const [saved,save] = useLocalPreference<Snippet[]>("sql-favorites",[]);
  const [history,saveHistory] = useLocalPreference<string[]>("sql-history",[]);
  const [name,setName] = useState(""), [tags,setTags] = useState("");
  const [notice,setNotice] = useState("");
  const [index,setIndex] = useState(-1);
  const [last,setLast] = useState("");
  const schema = datasets[index];
  const current = result && result.createdAt !== last ? result : undefined;
  const actual = [current?.columns ?? [],...current?.rows ?? []];
  const comparison = schema && current ? compareGrid(schema.expected,actual) : [];
  const passed = comparison.length > 0 && comparison.every(row => row.every(cell => cell.equal));
  useEffect(() => {
    const remember = (event:Event) => {
      const query = (event as CustomEvent<string>).detail;
      if (query && query.length <= 20000 && query !== history[0]) {
        try { saveHistory([query,...history.filter(v => v !== query)].slice(0,10)); }
        catch { setNotice("Sem espaço para salvar o histórico."); }
      }
    };
    window.addEventListener("studyai:sql-executed",remember);
    return () => window.removeEventListener("studyai:sql-executed",remember);
  },[history,saveHistory]);
  useEffect(() => {
    if (passed) void playAction({type:"award",reward:{key:"challenge:"+schema.label,kind:"lab_activity",subject:"SQL",right:1}});
  },[passed,schema]);
  const prepare = async (i:number) => {
    const dataset = datasets[i];
    const execution = await session.execute(dataset.setup);
    if (execution.error) { setNotice(execution.error); return; }
    setNotice(""); setLast(result?.createdAt ?? ""); setIndex(i); edit(dataset.starter);
  };
  const csv = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 512000 || !/\.csv$/i.test(file.name)) throw Error("Escolha um CSV de até 500 KB.");
      const {columns,rows} = readCsv(await file.text());
      const table = await session.importCsv(columns,rows);
      setIndex(-1); edit("SELECT * FROM " + table + " LIMIT 100;");
      setNotice(`${rows.length} linhas em ${table} · ${columns.join(", ")}. Disponível enquanto este projeto estiver aberto.`);
    } catch (e) { setNotice((e as Error).message); }
  };
  return <details className="min-w-0 rounded-xl bg-card p-3 text-sm [overflow-wrap:anywhere]">
    <summary className="cursor-pointer font-semibold">Prática SQL · bancos, CSV e favoritos</summary>
    <div className="studio-form mt-3 grid min-w-0 gap-3">
      <div className="flex flex-wrap gap-2">{datasets.map((d,i) => <Button key={d.label} size="sm" variant={index === i ? "default" : "outline"} onClick={() => void prepare(i)}>{d.label}</Button>)}</div>
      {schema && <div className="grid min-w-0 gap-2">
        <p className="font-mono text-xs">{schema.people} (id, nome) ← {schema.items} (id, pessoa_id, {schema.metric})</p>
        <p>Some {schema.metric} por nome, com o alias soma, do maior para o menor.</p>
        <details><summary className="cursor-pointer">Ver solução</summary><code>{schema.solution}</code></details>
        <p role="status">{passed ? "Desafio concluído" : "Esperado / obtido"}</p>
        <div className="max-h-52 overflow-auto"><table className="w-full text-left text-xs"><tbody>
          {(comparison.length ? comparison : compareGrid(schema.expected,[])).map((row,i) => <tr key={i}>{row.map((c,j) => <td className={`p-2 ${!current ? "" : c.equal ? "bg-emerald-500/20" : "bg-red-500/20"}`} key={j}>{String(c.want ?? "—")} / {String(c.got ?? "—")} {current && (c.equal ? "✓" : "×")}</td>)}</tr>)}
        </tbody></table></div>
      </div>}
      <label onDragOver={e => e.preventDefault()} onDrop={e => {e.preventDefault(); void csv(e.dataTransfer.files[0]);}}>Arraste ou selecione um CSV local<input type="file" accept=".csv" onChange={e => void csv(e.target.files?.[0])}/></label>
      <details><summary className="cursor-pointer">Explicar minha query</summary><p>{explain(code)}</p></details>
      {result && <p>Última execução · {result.durationMs} ms · {result.rows?.length ?? 0} linhas</p>}
      <div className="grid min-w-0 gap-2 sm:grid-cols-2"><label>Nome da consulta<input value={name} maxLength={60} onChange={e => setName(e.target.value)}/></label><label>Tags<input value={tags} maxLength={80} onChange={e => setTags(e.target.value)}/></label></div>
      <div><Button size="sm" disabled={!name.trim() || !code.trim() || code.length > 20000} onClick={() => {save([{name,tags,query:code},...saved.filter(s => s.name !== name)].slice(0,25));setName("");}}>Salvar favorita</Button></div>
      {saved.map(s => <button className="text-left underline" key={s.name} onClick={() => edit(s.query)}>{s.name} · {s.tags}</button>)}
      <details><summary className="cursor-pointer">Histórico local</summary>{history.map(q => <button key={q} className="block w-full truncate py-2 text-left font-mono text-xs" onClick={() => edit(q)}>{q}</button>)}<button className="underline" onClick={() => saveHistory([])}>Limpar histórico</button></details>
      {notice && <p role="status">{notice}</p>}
    </div>
  </details>;
}
