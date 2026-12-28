"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useModuleDocuments } from "@/features/future-modules/useModuleDocuments";
import { ModuleValidationError } from "@/features/future-modules/validation";
import type { GamificationApi } from "@/features/gamification/useGamification";
import { DataLabService } from "@/features/lab/services/DataLabService";
import { MathLabService } from "@/features/lab/services/MathLabService";
import { SafeExecutionService } from "@/features/lab/services/SafeExecutionService";
import { SqlLabSession } from "@/features/lab/services/SqlLabService";
import type { LabExecutionResult } from "@/features/lab/types";
import { prepareNarrationText } from "@/features/teacher/services/TeacherNarrationService";
import { useVoice } from "@/features/voice/hooks/useVoice";
import {
  DOMAIN_KINDS,
  DOMAIN_LABEL,
  LANGUAGES,
  LANGUAGE_LABEL,
  languageStats,
  parseCidr,
  splitSubnets,
  starCheck,
  subnetInfo,
  validateDomainRecord,
  type DomainKind,
  type StudyLanguage,
} from "./DomainStudios";

const MarkdownRenderer = dynamic(() => import("@/features/tutor/MarkdownRenderer"), { ssr: false });

const SAMPLES: Record<"code" | "sql" | "math" | "data", string> = {
  code: "const soma = [1, 2, 3].reduce((a, b) => a + b, 0);\nconsole.log('Soma:', soma);",
  sql: "CREATE TABLE notas (aluno TEXT, nota REAL);\nINSERT INTO notas VALUES ('Ana', 8.5), ('Bruno', 7.0);\nSELECT aluno, nota FROM notas ORDER BY nota DESC;",
  math: "# titulo: Parábola\nf(x) = x^2 - 4\nx: -3 a 3\npasso: 1",
  data: "# titulo: Estudo semanal\ndia,horas\nSeg,2\nTer,3\nQua,1.5",
};

function summarize(result: LabExecutionResult | null): string | undefined {
  if (!result) return undefined;
  const lines = result.status === "success" ? result.output : [result.error ?? "Erro"];
  const text = lines.join("\n").slice(0, 1500);
  return text.trim() ? text : undefined;
}

export function DomainStudioPanel({ game }: { game: GamificationApi }) {
  const records = useModuleDocuments("studio_domain");
  const [kind, setKind] = useState<DomainKind>("code");
  const [status, setStatus] = useState<string | null>(null);

  const save = async (title: string, content: Record<string, unknown>) => {
    try {
      validateDomainRecord(kind, title, content);
    } catch (error) {
      setStatus(error instanceof ModuleValidationError ? `Corrija: ${error.detail}` : "Conteúdo inválido.");
      return;
    }
    const saved = await records.create({ kind, title, content });
    if (saved) {
      setStatus("Registro salvo na sua conta.");
      void game.record("module_activity", `studio_domain:${saved.id}`);
    } else {
      setStatus("Não foi possível salvar.");
    }
  };

  const mine = records.documents.filter((doc) => doc.kind === kind);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Estúdios técnicos e de domínio</CardTitle>
        <CardDescription>
          A execução acontece neste aparelho, nos ambientes isolados do Lab. O servidor só guarda o que você salvar, sem executar nada.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="tablist" aria-label="Estúdios" className="flex flex-wrap gap-2">
          {DOMAIN_KINDS.map((entry) => (
            <button key={entry} type="button" role="tab" aria-selected={kind === entry} onClick={() => { setKind(entry); setStatus(null); }} className={`min-h-11 rounded-lg border px-3 text-sm ${kind === entry ? "bg-accent font-semibold" : "text-muted-foreground"}`}>
              {DOMAIN_LABEL[entry].title}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{DOMAIN_LABEL[kind].description}</p>

        {kind === "code" ? <CodeStudio onSave={save} /> : null}
        {kind === "sql" ? <SqlStudio onSave={save} /> : null}
        {kind === "math" ? <MathStudio onSave={save} /> : null}
        {kind === "data" ? <DataStudio onSave={save} /> : null}
        {kind === "network" ? <NetworkStudio onSave={save} /> : null}
        {kind === "career" ? <CareerStudio onSave={save} /> : null}
        {kind === "language" ? <LanguageStudio onSave={save} /> : null}

        {status ? <p role="status" className="text-sm text-muted-foreground" data-testid="domain-status">{status}</p> : null}
        {records.error ? <p role="alert" className="text-sm text-destructive">{records.error}</p> : null}
        <section aria-label="Registros salvos" className="space-y-1">
          <h3 className="text-sm font-semibold">Registros de {DOMAIN_LABEL[kind].title}</h3>
          {mine.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum registro salvo.</p> : (
            <ul className="space-y-1" data-testid="domain-records">
              {mine.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
                  <span className="min-w-0 break-words">{doc.title} <Badge variant="secondary">{DOMAIN_LABEL[doc.kind as DomainKind]?.title}</Badge></span>
                  <Button size="sm" variant="outline" aria-label={`Excluir ${doc.title}`} onClick={() => void records.remove(doc.id)}>Excluir</Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </CardContent>
    </Card>
  );
}

type SaveFn = (title: string, content: Record<string, unknown>) => Promise<void>;

function SaveBar({ title, setTitle, onSave, disabled }: { title: string; setTitle: (value: string) => void; onSave: () => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 text-sm">Título do registro
        <Input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <Button onClick={onSave} disabled={disabled}>Salvar registro</Button>
    </div>
  );
}

function ResultView({ result }: { result: LabExecutionResult | null }) {
  if (!result) return null;
  return (
    <section aria-label="Resultado" className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="domain-result">
      {result.status === "error" ? <p role="alert" className="text-destructive">{result.error}</p> : null}
      {result.output.map((line, index) => <p key={index} className="font-mono break-words whitespace-pre-wrap">{line}</p>)}
      {result.metrics?.length ? <ul>{result.metrics.map((metric) => <li key={metric.label}>{metric.label}: {metric.value}</li>)}</ul> : null}
      {result.columns && result.rows ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead><tr>{result.columns.map((column) => <th key={column} className="pr-3">{column}</th>)}</tr></thead>
            <tbody>{result.rows.slice(0, 50).map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex} className="pr-3">{String(cell ?? "")}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function CodeStudio({ onSave }: { onSave: SaveFn }) {
  const [source, setSource] = useState(SAMPLES.code);
  const [title, setTitle] = useState("");
  const [result, setResult] = useState<LabExecutionResult | null>(null);
  const [running, setRunning] = useState(false);
  const run = async () => {
    setRunning(true);
    try {
      const output = await SafeExecutionService.runRestrictedJavaScript(source);
      setResult({ status: output.status, output: [...output.output], error: output.error ?? (output.unavailableInEnvironment ? "Ambiente isolado indisponível." : undefined), durationMs: output.durationMs, createdAt: output.createdAt });
    } finally {
      setRunning(false);
    }
  };
  return (
    <div className="space-y-3">
      <label className="block text-sm">Código JavaScript
        <Textarea rows={6} value={source} maxLength={8000} onChange={(event) => setSource(event.target.value)} className="font-mono" />
      </label>
      <Button onClick={() => void run()} disabled={running || !source.trim()}>{running ? "Executando…" : "Executar no Worker isolado"}</Button>
      <ResultView result={result} />
      <SaveBar title={title} setTitle={setTitle} onSave={() => void onSave(title, { language: "javascript", source, resultSummary: summarize(result) })} />
    </div>
  );
}

function SqlStudio({ onSave }: { onSave: SaveFn }) {
  const [script, setScript] = useState(SAMPLES.sql);
  const [title, setTitle] = useState("");
  const [result, setResult] = useState<LabExecutionResult | null>(null);
  const session = useRef<SqlLabSession | null>(null);
  useEffect(() => () => session.current?.dispose(), []);
  const run = async () => {
    session.current ??= new SqlLabSession();
    setResult(await session.current.execute(script));
  };
  return (
    <div className="space-y-3">
      <label className="block text-sm">Script SQL
        <Textarea rows={6} value={script} maxLength={8000} onChange={(event) => setScript(event.target.value)} className="font-mono" />
      </label>
      <div className="flex gap-2">
        <Button onClick={() => void run()} disabled={!script.trim()}>Executar SQL</Button>
        <Button variant="outline" onClick={() => { session.current?.reset(); setResult(null); }}>Reiniciar banco</Button>
      </div>
      <ResultView result={result} />
      <SaveBar title={title} setTitle={setTitle} onSave={() => void onSave(title, { script, resultSummary: summarize(result) })} />
    </div>
  );
}

function MathStudio({ onSave }: { onSave: SaveFn }) {
  const [source, setSource] = useState(SAMPLES.math);
  const [title, setTitle] = useState("");
  const [result, setResult] = useState<LabExecutionResult | null>(null);
  const formula = useMemo(() => {
    const line = source.split(/\r?\n/).map((entry) => entry.trim()).find((entry) => /^[a-zA-Z_]\w*\s*\(\s*\w+\s*\)\s*=/.test(entry));
    return line ? `$$${line.replace(/\*/g, "\\cdot ").replace(/\^(\w+)/g, "^{$1}")}$$` : null;
  }, [source]);
  return (
    <div className="space-y-3">
      <label className="block text-sm">Função e intervalo (formato do laboratório)
        <Textarea rows={5} value={source} maxLength={4000} onChange={(event) => setSource(event.target.value)} className="font-mono" />
      </label>
      {formula ? <div aria-label="Fórmula" data-testid="math-formula"><MarkdownRenderer content={formula} /></div> : null}
      <Button onClick={() => setResult(MathLabService.execute(source))} disabled={!source.trim()}>Calcular</Button>
      <ResultView result={result} />
      <SaveBar title={title} setTitle={setTitle} onSave={() => void onSave(title, { source, resultSummary: summarize(result) })} />
    </div>
  );
}

function DataStudio({ onSave }: { onSave: SaveFn }) {
  const [source, setSource] = useState(SAMPLES.data);
  const [title, setTitle] = useState("");
  const [result, setResult] = useState<LabExecutionResult | null>(null);
  return (
    <div className="space-y-3">
      <label className="block text-sm">Dados em CSV ou JSON
        <Textarea rows={6} value={source} maxLength={8000} onChange={(event) => setSource(event.target.value)} className="font-mono" />
      </label>
      <Button onClick={() => setResult(DataLabService.execute(source))} disabled={!source.trim()}>Analisar dados</Button>
      <ResultView result={result} />
      <SaveBar title={title} setTitle={setTitle} onSave={() => void onSave(title, { source, resultSummary: summarize(result) })} />
    </div>
  );
}

function NetworkStudio({ onSave }: { onSave: SaveFn }) {
  const [cidrText, setCidrText] = useState("192.168.10.37/24");
  const [splitText, setSplitText] = useState("26");
  const [title, setTitle] = useState("");
  const cidr = parseCidr(cidrText);
  const info = cidr ? subnetInfo(cidr) : null;
  const split = cidr && splitText ? splitSubnets(cidr, Number(splitText)) : null;
  return (
    <div className="space-y-3">
      <label className="block text-sm">Endereço com prefixo (CIDR)
        <Input value={cidrText} maxLength={18} onChange={(event) => setCidrText(event.target.value)} />
      </label>
      {!info ? <p role="alert" className="text-sm text-destructive">Use IPv4 com prefixo, por exemplo 192.168.0.10/24.</p> : (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="network-info">
          <dt>Rede</dt><dd>{info.network}</dd>
          <dt>Broadcast</dt><dd>{info.broadcast}</dd>
          <dt>Máscara</dt><dd>{info.mask}</dd>
          <dt>Hosts úteis</dt><dd>{info.hosts}</dd>
          <dt>Faixa</dt><dd className="break-words">{info.firstHost ?? "—"} a {info.lastHost ?? "—"}</dd>
          <dt>Privada</dt><dd>{info.private ? "sim" : "não"}</dd>
        </dl>
      )}
      <label className="block text-sm">Dividir em blocos de prefixo
        <Input type="number" min={1} max={32} value={splitText} onChange={(event) => setSplitText(event.target.value)} />
      </label>
      {split ? <ul className="space-y-1 text-sm" data-testid="network-split">{split.map((block) => <li key={block.network}>{block.network} — {block.firstHost ?? "—"} a {block.lastHost ?? "—"} ({block.hosts} hosts)</li>)}</ul> : cidr && splitText ? <p className="text-sm text-muted-foreground">Use um prefixo maior que /{cidr.prefix}, com no máximo 64 blocos.</p> : null}
      <SaveBar title={title} setTitle={setTitle} disabled={!info} onSave={() => void onSave(title, { cidr: cidrText.trim(), ...(split ? { splitPrefix: Number(splitText) } : {}) })} />
    </div>
  );
}

function CareerStudio({ onSave }: { onSave: SaveFn }) {
  const [entry, setEntry] = useState<"portfolio" | "interview">("interview");
  const [title, setTitle] = useState("");
  const [fields, setFields] = useState({ project: "", role: "", impact: "", question: "", situation: "", task: "", action: "", result: "" });
  const set = (key: keyof typeof fields) => (event: { target: { value: string } }) => setFields({ ...fields, [key]: event.target.value });
  const issues = entry === "interview" ? starCheck({ situation: fields.situation, task: fields.task, action: fields.action, result: fields.result }) : [];
  return (
    <div className="space-y-3">
      <label className="block text-sm">Tipo de registro
        <select className="mt-1 w-full rounded-md border bg-background p-2" value={entry} onChange={(event) => setEntry(event.target.value as typeof entry)}>
          <option value="interview">Resposta de entrevista (STAR)</option>
          <option value="portfolio">Item de portfólio</option>
        </select>
      </label>
      {entry === "portfolio" ? (
        <>
          <label className="block text-sm">Projeto<Input value={fields.project} maxLength={120} onChange={set("project")} /></label>
          <label className="block text-sm">Seu papel<Input value={fields.role} maxLength={120} onChange={set("role")} /></label>
          <label className="block text-sm">Impacto<Textarea rows={3} value={fields.impact} maxLength={600} onChange={set("impact")} /></label>
        </>
      ) : (
        <>
          <label className="block text-sm">Pergunta<Input value={fields.question} maxLength={300} onChange={set("question")} /></label>
          <label className="block text-sm">Situação<Textarea rows={2} value={fields.situation} maxLength={600} onChange={set("situation")} /></label>
          <label className="block text-sm">Tarefa<Textarea rows={2} value={fields.task} maxLength={600} onChange={set("task")} /></label>
          <label className="block text-sm">Ação<Textarea rows={3} value={fields.action} maxLength={800} onChange={set("action")} /></label>
          <label className="block text-sm">Resultado<Textarea rows={2} value={fields.result} maxLength={600} onChange={set("result")} /></label>
          {issues.length ? <ul className="list-disc space-y-1 pl-5 text-sm" data-testid="star-issues">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : <p role="status" className="text-sm">Resposta STAR completa e verificável.</p>}
        </>
      )}
      <SaveBar title={title} setTitle={setTitle} onSave={() => void onSave(title, entry === "portfolio"
        ? { entry, project: fields.project, role: fields.role, impact: fields.impact }
        : { entry, question: fields.question, star: { situation: fields.situation, task: fields.task, action: fields.action, result: fields.result } })} />
    </div>
  );
}

function LanguageStudio({ onSave }: { onSave: SaveFn }) {
  const { speak, stop, status } = useVoice();
  const [language, setLanguage] = useState<StudyLanguage>("en");
  const [mode, setMode] = useState<"writing" | "speaking">("writing");
  const [goal, setGoal] = useState("");
  const [body, setBody] = useState("");
  const [title, setTitle] = useState("");
  const stats = useMemo(() => languageStats(body), [body]);
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">Idioma
          <select className="mt-1 w-full rounded-md border bg-background p-2" value={language} onChange={(event) => setLanguage(event.target.value as StudyLanguage)}>
            {LANGUAGES.map((entry) => <option key={entry} value={entry}>{LANGUAGE_LABEL[entry]}</option>)}
          </select>
        </label>
        <label className="text-sm">Modo
          <select className="mt-1 w-full rounded-md border bg-background p-2" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
            <option value="writing">Escrita</option>
            <option value="speaking">Oral (ler em voz alta)</option>
          </select>
        </label>
      </div>
      <label className="block text-sm">Objetivo da prática<Input value={goal} maxLength={200} onChange={(event) => setGoal(event.target.value)} /></label>
      <label className="block text-sm">Texto<Textarea rows={5} value={body} maxLength={3000} onChange={(event) => setBody(event.target.value)} /></label>
      <p className="text-sm text-muted-foreground" data-testid="language-stats">{stats.words} palavras · {stats.sentences} frases · média de {stats.averageSentenceWords} palavras por frase · variedade {Math.round(stats.uniqueRatio * 100)}%{stats.repeated.length ? ` · repetidas: ${stats.repeated.join(", ")}` : ""}</p>
      {mode === "speaking" ? (
        <div className="flex gap-2">
          <Button variant="outline" disabled={!status.available || !body.trim()} onClick={() => void speak(prepareNarrationText(body))}>Ouvir o texto</Button>
          <Button variant="outline" onClick={() => void stop()}>Parar</Button>
          {!status.available ? <p className="text-sm text-muted-foreground">Voz indisponível neste aparelho.</p> : null}
        </div>
      ) : null}
      <SaveBar title={title} setTitle={setTitle} onSave={() => void onSave(title, { language, mode, goal, text: body })} />
    </div>
  );
}

