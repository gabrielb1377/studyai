"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AuthClient } from "@/features/account/AuthClient";
import { SessionOperationManager, type SessionOperation } from "@/features/account/SessionOperationManager";
import { feedbackCategories, feedbackReasons, type FeedbackAssistant, type FeedbackCategory } from "./contracts";

export const endpoint = "/api/feedback/reports";
export const selectClass = "min-h-11 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring";

function Field({ name, label, required, limit = 2000 }: { name: string; label: string; required?: boolean; limit?: number }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}
    <Textarea name={name} rows={required ? 4 : 2} required={required} minLength={required ? 10 : undefined} maxLength={limit} />
  </label>;
}

export function FeedbackForm({ owner, category: initialCategory, assistant, contextPath, onSent, onCancel }: {
  owner: string; category: FeedbackCategory; assistant?: FeedbackAssistant; contextPath: string; onSent: () => void; onCancel: () => void;
}) {
  const [category, setCategory] = useState(initialCategory);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const operation = useRef<SessionOperation | null>(null);
  const key = useRef<string | undefined>(undefined);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation.current) return;
    const form = new FormData(event.currentTarget);
    if (String(form.get("title")).trim().length < 3 || String(form.get("description")).trim().length < 10) {
      setError("Informe um título e uma descrição com pelo menos 10 caracteres.");
      return;
    }
    const op = SessionOperationManager.start(owner);
    operation.current = op;
    setPending(true);
    setError("");
    try {
      key.current ??= crypto.randomUUID();
      await AuthClient.request(endpoint, {
        method: "POST",
        operation: op,
        body: JSON.stringify({
          ...Object.fromEntries(form), id: key.current, category,
          path: form.get("includePath") === "on" ? contextPath : undefined,
          includePath: undefined, assistant: category === "ai" ? assistant : undefined,
        }),
      });
      op.assertCurrent();
      onSent();
    } catch (error) {
      if (!op.signal.aborted) setError(error instanceof Error ? error.message : "Falha no envio. Tente novamente.");
    } finally {
      op.release();
      if (operation.current === op) { operation.current = null; setPending(false); }
    }
  }

  const reproduction = category === "bug" || category === "performance" || category === "interface";
  return (
    <form onSubmit={(event) => void submit(event)} className="max-w-2xl space-y-4 py-4">
      <p className="text-sm text-muted-foreground">O relato fica disponível para sua conta e a equipe responsável. Evite colar senhas, dados pessoais ou materiais privados.</p>
      <fieldset disabled={pending} className="grid min-w-0 gap-4">
        <label className="grid gap-1.5 text-sm font-medium">Categoria
          <select aria-label="Categoria" className={selectClass} value={category} onChange={(event) => setCategory(event.target.value as FeedbackCategory)}>
            {Object.entries(feedbackCategories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">Título<Input name="title" required minLength={3} maxLength={120} /></label>
        {category === "ai" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">Avaliação<select aria-label="Avaliação" className={selectClass} name="rating"><option value="">Sem avaliação</option><option value="positive">Positiva</option><option value="negative">Negativa</option></select></label>
            <label className="grid gap-1.5 text-sm font-medium">Motivo<select aria-label="Motivo" className={selectClass} name="reason"><option value="">Sem motivo</option>{Object.entries(feedbackReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            {assistant && <p className="text-xs text-muted-foreground sm:col-span-2">Origem: {assistant === "professor" ? "Professor" : "Tutor"}. Nenhuma mensagem acompanha o envio.</p>}
          </div>
        )}
        <Field name="description" label={category === "ai" ? "Comentário" : "Descrição"} required limit={4000} />
        {reproduction && <details className="border-y py-2">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">Detalhes de reprodução (opcional)</summary>
          <div className="grid gap-3 pb-2"><Field name="steps" label="Passos para reprodução" /><Field name="expected" label="Comportamento esperado" /><Field name="observed" label="Comportamento observado" /></div>
        </details>}
        {contextPath && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input name="includePath" type="checkbox" className="size-4 accent-primary" />
          <span>Incluir tela de origem <code>{contextPath}</code></span>
        </label>}
      </fieldset>
      {pending && <p role="status" className="text-sm text-muted-foreground">Enviando relato…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{error ? "Tentar novamente" : "Enviar relato"}</Button>
        <Button type="button" variant="outline" onClick={() => {
          const op = operation.current;
          if (op) return;
          onCancel();
        }} disabled={pending}>Cancelar</Button>
      </div>
    </form>
  );
}
