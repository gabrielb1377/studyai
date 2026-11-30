"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { chatToolLabel, isChatTransformation, type ChatToolRequest } from "@/features/ai/tools/ChatToolIntent";
import type { ChatToolTurnIdentity, startChatToolTurn } from "./services/ChatToolTurn";

type Preview = NonNullable<Awaited<ReturnType<ReturnType<typeof startChatToolTurn>["run"]>>["preview"]>;
type State =
  | { kind: "requested" | "running" | "saving" | "saved" | "cancelled" | "failed" | "expired" }
  | { kind: "preview"; preview: Preview }
  | { kind: "result"; data: Readonly<Record<string, unknown>> };

const fieldLabels: Record<string, string> = {
  items: "Itens", question: "Pergunta", answer: "Resposta", studentQuestions: "Questões",
  alternatives: "Alternativas", title: "Título", goal: "Objetivo", dailyMinutes: "Minutos por dia",
  horizonDays: "Dias", sessions: "Sessões", wouldOverwriteExisting: "Substitui plano anterior",
  previousItemCount: "Itens no plano anterior", query: "Busca", page: "Página",
  note: "Observação", excerpt: "Trecho", expression: "Expressão", source: "Fonte",
};

function ToolData({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    return value.length > 0 ? <ul className="list-disc space-y-1 pl-4">
      {value.map((item, i) => <li key={i}><ToolData value={item} /></li>)}
    </ul> : <span>Nenhum item</span>;
  }
  if (value && typeof value === "object") {
    return <dl className="space-y-1">
      {Object.entries(value).map(([key, item]) => <div key={key} className="space-y-0.5">
        <dt className="font-medium">{Object.hasOwn(fieldLabels, key) ? fieldLabels[key] : key}</dt>
        <dd className="pl-2"><ToolData value={item} /></dd>
      </div>)}
    </dl>;
  }
  return <span className="whitespace-pre-wrap break-words">
    {typeof value === "boolean" ? (value ? "Sim" : "Não") : String(value ?? "—")}
  </span>;
}

export function ChatToolPanel({ request, identity }: { request: ChatToolRequest; identity: ChatToolTurnIdentity }) {
  const [state, setState] = useState<State>({ kind: "requested" });
  const turn = useRef<ReturnType<typeof startChatToolTurn> | null>(null);
  const closed = useRef(false);
  const busy = useRef(false);
  const writes = isChatTransformation(request.intent.tool);
  const heading = chatToolLabel(request.intent.tool);

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      turn.current?.close();
    };
  }, []);

  useEffect(() => {
    if (state.kind !== "preview") return;
    const timer = setTimeout(() => {
      if (busy.current) return;
      turn.current?.close();
      setState((current) => current.kind === "preview" ? { kind: "expired" } : current);
    }, Math.max(0, Date.parse(state.preview.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [state]);

  async function run() {
    if (busy.current || closed.current) return;
    busy.current = true;
    setState({ kind: "running" });
    try {
      const { startChatToolTurn: start } = await import("./services/ChatToolTurn");
      if (closed.current) return;
      turn.current = start(request, identity);
      const { result, preview } = await turn.current.run();
      if (closed.current) return;
      if (preview) setState({ kind: "preview", preview });
      else {
        turn.current.close();
        if (!writes && result.ok && result.output) setState({ kind: "result", data: result.output });
        else setState({ kind: "failed" });
      }
    } catch {
      if (!closed.current) setState({ kind: "failed" });
    } finally {
      busy.current = false;
    }
  }

  async function confirm() {
    if (state.kind !== "preview" || !turn.current || busy.current || closed.current) return;
    busy.current = true;
    setState({ kind: "saving" });
    try {
      const result = await turn.current.confirm();
      if (!closed.current) setState({ kind: result.ok && result.output?.status === "committed" ? "saved" : "failed" });
    } catch {
      if (!closed.current) setState({ kind: "failed" });
    } finally {
      busy.current = false;
      turn.current?.close();
    }
  }

  function cancel() {
    closed.current = true;
    turn.current?.close();
    setState({ kind: "cancelled" });
  }

  const status = {
    requested: writes ? "Preparar uma prévia no seu espaço de estudos." : "Executar uma consulta local.",
    running: writes ? "Preparando prévia…" : "Consultando…",
    saving: "Salvando alterações…",
    saved: "Alterações salvas.",
    cancelled: "Solicitação cancelada.",
    failed: "Ferramenta indisponível para esta solicitação. Você pode continuar a conversa sem a ferramenta.",
    expired: "A prévia expirou. Faça um novo pedido no chat.",
    preview: "Prévia pronta para confirmação.",
    result: "Consulta concluída.",
  }[state.kind];

  return (
    <section aria-label={`Ferramenta solicitada: ${heading}`} className="my-2 min-w-0 rounded-lg border p-3 text-sm">
      <h3 className="font-semibold">{heading}</h3>
      <p role="status" className="text-muted-foreground">{status}</p>
      {state.kind === "requested" && !writes && <div className="my-2"><ToolData value={request.intent.args} /></div>}
      {state.kind === "preview" && (
        <div className="my-2 space-y-2">
          <p><strong>Destino</strong> {state.preview.destination}</p>
          <div className="max-h-72 overflow-auto rounded border p-2" tabIndex={0} aria-label="Conteúdo da prévia">
            <ToolData value={state.preview.data} />
          </div>
          <Button type="button" size="sm" onClick={() => void confirm()}>Confirmar e salvar</Button>
        </div>
      )}
      {state.kind === "result" && (
        <div className="my-2 max-h-72 overflow-auto rounded border p-2" tabIndex={0} aria-label="Resultado da ferramenta">
          <ToolData value={state.data} />
        </div>
      )}
      {(state.kind === "requested" || state.kind === "preview" || state.kind === "running") && (
        <div className="mt-2 flex flex-wrap gap-2">
          {state.kind === "requested" && (
            <Button type="button" size="sm" onClick={() => void run()}>{writes ? "Preparar prévia" : "Executar consulta"}</Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={cancel}>Cancelar</Button>
        </div>
      )}
    </section>
  );
}
