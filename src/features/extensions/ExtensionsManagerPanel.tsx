"use client";

import { useCallback, useEffect, useState } from "react";
import { PlugZap, ShieldCheck, ShieldAlert, ShieldQuestion } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/features/account/AuthProvider";
import { ExtensionsApiError, ExtensionsClient } from "./ExtensionsClient";
import {
  EXTENSION_PERMISSION_LABELS,
  type ExtensionAuditEntryView,
  type ExtensionExecutionResult,
  type ExtensionsDashboard,
  type InstalledExtensionView,
  type SignatureStatus,
} from "./contracts";

const SIGNATURE_LABEL: Record<SignatureStatus, string> = {
  verified: "Verificada",
  unsigned: "Não assinada",
  invalid: "Assinatura inválida",
};

const STATUS_LABEL = { disabled: "Desativada", enabled: "Ativa", revoked: "Permissões revogadas" } as const;

const AUDIT_LABEL: Record<ExtensionAuditEntryView["action"], string> = {
  install: "Importada",
  approve_permissions: "Permissões aprovadas",
  revoke_permissions: "Permissões revogadas",
  enable: "Ativada",
  disable: "Desativada",
  sandbox_execute: "Executada no sandbox",
  sandbox_blocked: "Execução bloqueada no sandbox",
};

const SANDBOX_LABEL: Record<ExtensionExecutionResult["status"], string> = {
  ok: "Concluída",
  timeout: "Interrompida: limite de tempo",
  error: "Erro na execução",
  blocked: "Acesso bloqueado pelo sandbox",
  resource_limit: "Limite de recursos atingido",
  input_too_large: "Entrada grande demais",
  output_too_large: "Saída grande demais",
};

const ISSUE_LABEL: Record<string, string> = {
  slug_reserved: "O identificador é reservado pelo StudyAI.",
  slug_invalid: "Identificador inválido.",
  license_missing: "Informe a licença SPDX.",
  license_not_allowed: "Licença não aceita.",
  privacy_missing: "Declare a política de privacidade.",
  privacy_summary_invalid: "O resumo de privacidade é obrigatório.",
  privacy_third_party_sharing: "Compartilhamento com terceiros não é permitido.",
  privacy_collects_personal_data: "Coleta de dados pessoais não é permitida.",
  network_access_forbidden: "Acesso à rede não é permitido.",
  permission_not_allowed: "Permissão fora da lista aceita.",
  tool_permission_missing: "Ferramenta sem a permissão declarada.",
  version_invalid: "Versão deve seguir o formato 1.0.0.",
  unknown_field: "Campo desconhecido no manifesto.",
};

function describeError(err: unknown): string {
  if (err instanceof ExtensionsApiError) {
    if (err.code === "INVALID_MANIFEST") {
      const first = err.errors.slice(0, 3).map((issue) => `${ISSUE_LABEL[issue.code] ?? issue.code} (${issue.path || "manifesto"})`);
      return `Manifesto recusado: ${first.join(" · ") || "formato inválido"}.`;
    }
    switch (err.code) {
      case "SIGNATURE_INVALID":
        return "A assinatura é inválida: a extensão não pode ser aprovada nem ativada.";
      case "PERMISSIONS_NOT_APPROVED":
        return "Aprove todas as permissões solicitadas antes de ativar.";
      case "UNSIGNED_RISK_NOT_ACCEPTED":
        return "Confirme o risco de usar uma extensão sem assinatura.";
      case "EXTENSION_ALREADY_INSTALLED":
        return "Já existe uma extensão com este identificador nesta conta.";
      case "NOT_FOUND":
        return "Extensão não encontrada.";
      default:
        return "Não foi possível concluir a ação.";
    }
  }
  return "Não foi possível comunicar com o servidor.";
}

function SignatureBadge({ status }: { status: SignatureStatus }) {
  const Icon = status === "verified" ? ShieldCheck : status === "invalid" ? ShieldAlert : ShieldQuestion;
  return (
    <Badge variant={status === "verified" ? "secondary" : "outline"} data-testid="extension-signature" data-status={status} className="gap-1">
      <Icon className="size-3" aria-hidden="true" />
      {SIGNATURE_LABEL[status]}
    </Badge>
  );
}

export function ExtensionsManagerPanel() {
  const { session, isLoading } = useAuth();
  const ownerId = session?.user.id ?? null;
  const [dashboard, setDashboard] = useState<ExtensionsDashboard | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ extension: InstalledExtensionView; audit: ExtensionAuditEntryView[] } | null>(null);
  const [manifestText, setManifestText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [toolId, setToolId] = useState("");
  const [toolInput, setToolInput] = useState("");
  const [result, setResult] = useState<ExtensionExecutionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const loadDetail = useCallback(
    async (id: string) => {
      if (!ownerId) return;
      const data = await ExtensionsClient.get(ownerId, id);
      setDetail(data);
      setPicked(data.extension.grantedPermissions.length ? [...data.extension.grantedPermissions] : [...data.extension.requestedPermissions]);
      setRiskAccepted(data.extension.unsignedRiskAccepted);
      setToolId((current) => (data.extension.tools.some((tool) => tool.id === current) ? current : (data.extension.tools[0]?.id ?? "")));
    },
    [ownerId],
  );

  const refresh = useCallback(async () => {
    if (!ownerId) return;
    try {
      setDashboard(await ExtensionsClient.dashboard(ownerId));
    } catch (err) {
      setFailure(describeError(err));
    }
  }, [ownerId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (action: () => Promise<void>, success?: string) => {
    setBusy(true);
    setMessage(null);
    setFailure(null);
    try {
      await action();
      if (success) setMessage(success);
    } catch (err) {
      setFailure(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const select = (id: string) =>
    run(async () => {
      setSelectedId(id);
      setResult(null);
      await loadDetail(id);
    });

  const importManifest = () =>
    run(async () => {
      if (!ownerId) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(manifestText);
      } catch {
        setFailure("O texto colado não é um JSON válido.");
        return;
      }
      const { extension, created } = await ExtensionsClient.importManifest(ownerId, parsed);
      setManifestText("");
      await refresh();
      setSelectedId(extension.id);
      await loadDetail(extension.id);
      setMessage(created ? "Extensão importada desativada. Revise e aprove as permissões para usá-la." : "Esta extensão já estava importada.");
    });

  if (isLoading) return <Card className="shadow-none"><CardContent className="py-6 text-sm text-muted-foreground">Carregando extensões…</CardContent></Card>;
  if (!ownerId) {
    return <Card className="shadow-none"><CardContent className="py-6 text-sm text-muted-foreground">Entre na sua conta para gerenciar extensões.</CardContent></Card>;
  }

  const ext = detail?.extension ?? null;
  const toggleBlockedByRisk = ext?.signatureStatus === "unsigned" && !riskAccepted;

  return (
    <Card className="min-w-0 shadow-none" data-testid="extensions-panel">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><PlugZap className="size-4 text-primary" aria-hidden="true" />Extensões</CardTitle>
        <CardDescription>
          Pacotes declarativos desta conta. Nada é executado antes da sua aprovação, e cada extensão roda isolada, sem rede nem acesso aos seus arquivos.
        </CardDescription>
      </CardHeader>
      <CardContent className="min-w-0 space-y-5">
        <section className="space-y-2" aria-label="Importar extensão">
          <label htmlFor="extension-manifest" className="text-sm font-medium">Manifesto JSON</label>
          <Textarea
            id="extension-manifest"
            data-testid="extension-manifest-input"
            value={manifestText}
            onChange={(event) => setManifestText(event.target.value)}
            rows={5}
            spellCheck={false}
            className="font-mono text-xs"
            placeholder='{"schemaVersion":1,"slug":"..."}'
          />
          <Button type="button" size="sm" disabled={busy || !manifestText.trim()} onClick={importManifest} data-testid="extension-import">Importar manifesto</Button>
        </section>

        {message && <p role="status" data-testid="extension-message" className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">{message}</p>}
        {failure && <p role="alert" data-testid="extension-error" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">{failure}</p>}

        <section className="space-y-2" aria-label="Extensões instaladas">
          <h3 className="text-sm font-semibold">Instaladas ({dashboard?.extensions.length ?? 0})</h3>
          {dashboard && dashboard.extensions.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma extensão importada.</p>}
          <ul className="space-y-1.5" data-testid="extension-list">
            {dashboard?.extensions.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  data-testid="extension-row"
                  aria-current={selectedId === item.id ? "true" : undefined}
                  onClick={() => void select(item.id)}
                  className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm aria-[current=true]:border-primary"
                >
                  <span className="min-w-0 truncate font-medium">{item.name} <span className="font-normal text-muted-foreground">v{item.version}</span></span>
                  <span className="text-xs text-muted-foreground">{STATUS_LABEL[item.status]}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {ext && detail && (
          <section className="min-w-0 space-y-4 border-t pt-4" aria-label={`Extensão ${ext.name}`} data-testid="extension-detail">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="min-w-0 break-words text-base font-semibold">{ext.name}</h3>
              <SignatureBadge status={ext.signatureStatus} />
              <Badge variant="outline" data-testid="extension-status">{STATUS_LABEL[ext.status]}</Badge>
            </div>
            <p className="break-words text-sm text-muted-foreground">{ext.description}</p>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="min-w-0"><dt className="text-xs text-muted-foreground">Autor</dt><dd className="break-words">{ext.author}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted-foreground">Licença (SPDX)</dt><dd data-testid="extension-license" className="break-words">{ext.license}</dd></div>
              <div className="min-w-0 sm:col-span-2"><dt className="text-xs text-muted-foreground">Privacidade</dt><dd data-testid="extension-privacy" className="break-words">{ext.privacySummary} Retenção: {ext.dataRetention === "none" ? "nenhuma" : "somente na sessão"}.</dd></div>
              <div className="min-w-0 sm:col-span-2"><dt className="text-xs text-muted-foreground">Integridade (SHA-256)</dt><dd className="break-all font-mono text-xs">{ext.manifestSha256}</dd></div>
            </dl>

            <fieldset className="min-w-0 space-y-2" disabled={busy || ext.signatureStatus === "invalid"}>
              <legend className="text-sm font-semibold">Permissões solicitadas</legend>
              {ext.requestedPermissions.map((scope) => (
                <label key={scope} className="flex min-w-0 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    data-testid={`extension-scope-${scope}`}
                    className="mt-0.5 size-4 shrink-0"
                    checked={picked.includes(scope)}
                    onChange={(event) => setPicked((current) => (event.target.checked ? [...current, scope] : current.filter((entry) => entry !== scope)))}
                  />
                  <span className="min-w-0 break-words">{EXTENSION_PERMISSION_LABELS[scope]}</span>
                </label>
              ))}
              {ext.signatureStatus === "unsigned" && (
                <label className="flex min-w-0 items-start gap-2 rounded-md border border-dashed px-3 py-2 text-sm">
                  <input type="checkbox" data-testid="extension-risk" className="mt-0.5 size-4 shrink-0" checked={riskAccepted} onChange={(event) => setRiskAccepted(event.target.checked)} />
                  <span className="min-w-0 break-words">Entendo que esta extensão não está assinada e que a autoria não foi verificada.</span>
                </label>
              )}
              {ext.signatureStatus === "invalid" && <p className="text-sm text-destructive">A assinatura não confere com o conteúdo. A extensão fica bloqueada.</p>}
            </fieldset>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button" size="sm" data-testid="extension-approve"
                disabled={busy || ext.signatureStatus === "invalid" || picked.length === 0}
                onClick={() => run(async () => { await ExtensionsClient.grant(ownerId, ext.id, picked, riskAccepted); await refresh(); await loadDetail(ext.id); }, "Permissões aprovadas.")}
              >Aprovar permissões selecionadas</Button>
              <Button
                type="button" size="sm" variant="outline" data-testid="extension-revoke"
                disabled={busy || ext.grantedPermissions.length === 0}
                onClick={() => run(async () => { await ExtensionsClient.revokeAll(ownerId, ext.id); await refresh(); await loadDetail(ext.id); }, "Permissões revogadas e extensão desativada.")}
              >Revogar permissões</Button>
              <Button
                type="button" size="sm" variant={ext.status === "enabled" ? "outline" : "default"} data-testid="extension-toggle"
                disabled={busy || ext.signatureStatus === "invalid" || (ext.status !== "enabled" && toggleBlockedByRisk && !ext.unsignedRiskAccepted)}
                onClick={() => run(async () => { await ExtensionsClient.toggle(ownerId, ext.id, ext.status !== "enabled"); await refresh(); await loadDetail(ext.id); }, ext.status === "enabled" ? "Extensão desativada." : "Extensão ativada.")}
              >{ext.status === "enabled" ? "Desativar" : "Ativar"}</Button>
            </div>

            {ext.status === "enabled" && (
              <section className="min-w-0 space-y-2 border-t pt-4" aria-label="Testar no sandbox">
                <h4 className="text-sm font-semibold">Testar no sandbox</h4>
                <label className="block text-sm" htmlFor="extension-tool">Ferramenta</label>
                <select
                  id="extension-tool" data-testid="extension-tool-select" value={toolId} onChange={(event) => setToolId(event.target.value)}
                  className="w-full max-w-full min-w-0 rounded-md border bg-background px-2 py-2 text-sm"
                >
                  {ext.tools.map((tool) => <option key={tool.id} value={tool.id}>{tool.id} — {tool.description}</option>)}
                </select>
                <label className="block text-sm" htmlFor="extension-input">Texto de entrada</label>
                <Textarea id="extension-input" data-testid="extension-input" rows={3} value={toolInput} onChange={(event) => setToolInput(event.target.value)} />
                <Button
                  type="button" size="sm" data-testid="extension-run" disabled={busy || !toolId}
                  onClick={() => run(async () => { setResult((await ExtensionsClient.execute(ownerId, ext.id, toolId, toolInput)).result); await loadDetail(ext.id); })}
                >Executar no sandbox</Button>
                {result && (
                  <div data-testid="extension-result" data-status={result.status} className="min-w-0 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                    <p className="font-medium">{SANDBOX_LABEL[result.status]} · {result.durationMs} ms</p>
                    {result.output !== null && <pre data-testid="extension-output" className="mt-1 whitespace-pre-wrap break-words font-sans">{result.output}</pre>}
                    {result.error && <p className="mt-1 break-words text-xs text-muted-foreground">{result.error}</p>}
                  </div>
                )}
              </section>
            )}

            <section className="min-w-0 space-y-1.5 border-t pt-4" aria-label="Histórico de auditoria">
              <h4 className="text-sm font-semibold">Histórico de auditoria</h4>
              <ul className="space-y-1" data-testid="extension-audit">
                {detail.audit.map((entry) => (
                  <li key={entry.id} data-testid="extension-audit-row" data-action={entry.action} className="flex min-w-0 flex-wrap justify-between gap-x-3 text-sm">
                    <span>{AUDIT_LABEL[entry.action]}</span>
                    <time className="text-xs text-muted-foreground" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString("pt-BR")}</time>
                  </li>
                ))}
              </ul>
            </section>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
