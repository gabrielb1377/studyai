"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, RefreshCw, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AIProviderId } from "@/features/ai/AIProvider";
import { aiProviderOptions } from "@/features/ai/AISettings";

type StoredKey = { provider: AIProviderId; keyHint: string; updatedAt: string };

function csrf() {
  return document.cookie.split(";").map((item) => item.trim()).find((item) => item.startsWith("studyai_csrf="))?.split("=").slice(1).join("=") ?? "";
}

async function resolveCsrfToken(): Promise<{ token: string; authenticated: boolean }> {
  const fromCookie = csrf();
  if (fromCookie) return { token: fromCookie, authenticated: true };
  try {
    const response = await fetch("/auth/session", { credentials: "same-origin", cache: "no-store" });
    if (response.status === 401) return { token: "", authenticated: false };
    const data = await response.json().catch(() => null) as { csrfToken?: string } | null;
    return { token: typeof data?.csrfToken === "string" ? data.csrfToken : csrf(), authenticated: response.ok };
  } catch {
    return { token: "", authenticated: false };
  }
}

function formatApiKeyError(code: string | undefined, fallback: string) {
  if (code === "AUTH_REQUIRED") return "Entre na sua conta em Conta para gerenciar chaves de API.";
  if (code === "CSRF_INVALID") return "Sessão de segurança expirada ou inválida. Recarregue a página ou entre novamente na sua conta.";
  return code || fallback;
}

export function ApiKeySettings() {
  const [keys, setKeys] = useState<StoredKey[]>([]);
  const [requiresAuth, setRequiresAuth] = useState(false);
  const [drafts, setDrafts] = useState<Partial<Record<AIProviderId, string>>>({});
  const [testing, setTesting] = useState<AIProviderId | null>(null);
  const [saving, setSaving] = useState<AIProviderId | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch("/api/account/api-keys", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) { setKeys([]); setRequiresAuth(true); return; }
      const data = await response.json().catch(() => null) as { keys?: StoredKey[] } | null;
      if (!response.ok || !data) throw new Error("Não foi possível carregar as chaves de API.");
      setRequiresAuth(false);
      setKeys(data.keys ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar as chaves de API.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const storedFor = (provider: AIProviderId) => keys.find((item) => item.provider === provider);

  async function save(provider: AIProviderId) {
    const key = drafts[provider]?.trim();
    if (!key) { setError("Informe a chave de API."); return; }
    setSaving(provider);
    setError(null); setMessage(null);
    try {
      const { token, authenticated } = await resolveCsrfToken();
      if (!authenticated || !token) {
        setRequiresAuth(true);
        throw new Error(formatApiKeyError("AUTH_REQUIRED", "Entre na sua conta para salvar chaves de API."));
      }
      const response = await fetch("/api/account/api-keys", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-csrf-token": token },
        body: JSON.stringify({ provider, key }),
      });
      const data = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(formatApiKeyError(data?.error, "Não foi possível salvar a chave."));
      setDrafts((current) => ({ ...current, [provider]: "" }));
      setMessage("Chave salva com segurança.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar a chave.");
    } finally {
      setSaving(null);
    }
  }

  async function test(provider: AIProviderId) {
    setTesting(provider);
    setError(null); setMessage(null);
    try {
      const { token, authenticated } = await resolveCsrfToken();
      if (!authenticated || !token) {
        setRequiresAuth(true);
        throw new Error(formatApiKeyError("AUTH_REQUIRED", "Entre na sua conta para testar chaves de API."));
      }
      const key = drafts[provider]?.trim();
      const response = await fetch("/api/account/api-keys/test", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-csrf-token": token },
        body: JSON.stringify(key ? { provider, key } : { provider }),
      });
      const data = await response.json().catch(() => null) as { available?: boolean; error?: string; models?: unknown[] } | null;
      if (!response.ok) throw new Error(formatApiKeyError(data?.error, "Não foi possível testar a chave."));
      setMessage(data?.available ? "Chave válida e provider online." : "Provider não respondeu. Verifique a chave.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível testar a chave.");
    } finally {
      setTesting(null);
    }
  }

  async function remove(provider: AIProviderId) {
    setError(null); setMessage(null);
    try {
      const { token, authenticated } = await resolveCsrfToken();
      if (!authenticated || !token) {
        setRequiresAuth(true);
        throw new Error(formatApiKeyError("AUTH_REQUIRED", "Entre na sua conta para remover chaves de API."));
      }
      const response = await fetch(`/api/account/api-keys?provider=${encodeURIComponent(provider)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "x-csrf-token": token },
      });
      const data = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(formatApiKeyError(data?.error, "Não foi possível remover a chave."));
      setMessage("Chave removida.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível remover a chave.");
    }
  }

  return (
    <Card className="min-w-0 max-w-4xl shadow-none">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="size-4 text-primary" aria-hidden="true" />
          Chaves de API individuais
        </CardTitle>
        <CardDescription>
          Cadastre sua própria chave para cada provider. As chaves são criptografadas no servidor e nunca exibidas integralmente.
        </CardDescription>
      </CardHeader>
      <CardContent className="min-w-0 space-y-4">
        {requiresAuth && (
          <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
            Entre na sua conta em Conta para salvar, testar ou remover chaves de API.
          </p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {message && <p role="status" className="text-sm text-emerald-600">{message}</p>}
        <div className="min-w-0 space-y-3">
          {aiProviderOptions.filter((option) => option.id !== "ollama").map((option) => {
            const stored = storedFor(option.id);
            return (
              <div key={option.id} className="min-w-0 rounded-lg border bg-muted/15 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{option.label}</p>
                  {stored && <span className="text-xs text-muted-foreground">Chave salva: {stored.keyHint}</span>}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder={stored ? "Substituir chave..." : "Cole sua chave de API"}
                    value={drafts[option.id] ?? ""}
                    onChange={(event) => setDrafts((current) => ({ ...current, [option.id]: event.target.value }))}
                    className="w-full min-w-0 flex-1 sm:w-auto sm:min-w-[240px]"
                  />
                  <Button type="button" size="sm" disabled={requiresAuth || saving === option.id} onClick={() => void save(option.id)}>
                    {saving === option.id ? "Salvando..." : "Salvar"}
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={requiresAuth || testing === option.id} onClick={() => void test(option.id)}>
                    <RefreshCw className={testing === option.id ? "animate-spin" : undefined} aria-hidden="true" />
                    Testar
                  </Button>
                  {stored && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => void remove(option.id)}>
                      <Trash2 className="size-4" aria-hidden="true" />
                      Remover
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          O Ollama utiliza um endereço local configurado no servidor e não requer chave de API.
        </p>
      </CardContent>
    </Card>
  );
}