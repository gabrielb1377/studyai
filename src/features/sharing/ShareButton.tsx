"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthClient } from "@/features/account/AuthClient";
import type { SharedContent } from "./share-content";

/** Cria um link curto (30 dias) com uma cópia do deck ou simulado, sem desempenho pessoal. */
export function ShareButton({ content, challenge }: { content: () => SharedContent; challenge?: string }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");

  const share = async () => {
    setBusy(true);
    setError("");
    try {
      const { code } = await AuthClient.request<{ code: string }>("/api/shares", { method: "POST", body: JSON.stringify(content()) });
      const url = challenge ? `${window.location.origin}/arcade?desafio=${encodeURIComponent(code)}&modo=${encodeURIComponent(challenge)}` :
        `${window.location.origin}/compartilhado/${code}`;
      setLink(url);
      await navigator.clipboard?.writeText(url).catch(() => undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível criar o link.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Button type="button" variant="ghost" disabled={busy} onClick={() => void share()}>
        <Link2 className="size-4" />
        {busy ? "Criando link…" : "Compartilhar"}
      </Button>
      {link && <input readOnly aria-label="Link de compartilhamento" value={link} onFocus={(event) => event.target.select()} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-xs" />}
      {link && <span role="status" className="text-xs text-muted-foreground">Link válido por 30 dias.</span>}
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
