/**
 * Onda 5 (W5-A) — Validador estrito de manifesto de extensão.
 *
 * Função pura e determinística: mesma entrada, mesma lista ordenada de problemas.
 * Não executa nenhum código do manifesto.
 */
import {
  ALLOWED_EXTENSION_LICENSES,
  EXTENSION_CONTEXT_KINDS,
  EXTENSION_SCHEMA_VERSION,
  EXTENSION_TOOL_KINDS,
  RESERVED_EXTENSION_SLUG_PREFIXES,
  RESERVED_EXTENSION_SLUGS,
  SANDBOX_LIMITS,
  type ExtensionContextKind,
  type ExtensionManifest,
  type ExtensionSignature,
  type ExtensionToolDecl,
  type ExtensionToolKind,
  type ManifestIssue,
  type ManifestValidation,
} from "../../features/extensions/contracts";

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SLUG = /^[a-z][a-z0-9-]{2,39}$/;
const TOOL_ID = /^[a-z][a-z0-9_]{1,31}$/;
const KEY_ID = /^[A-Za-z0-9._-]{1,64}$/;
const SIGNATURE_VALUE = /^[A-Za-z0-9_-]{16,512}={0,2}$/;

const ROOT_KEYS = [
  "schemaVersion", "slug", "version", "name", "description", "author", "license",
  "privacy", "permissions", "tools", "signature",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null;
}

export function isReservedExtensionSlug(slug: string): boolean {
  return RESERVED_EXTENSION_SLUGS.has(slug) || RESERVED_EXTENSION_SLUG_PREFIXES.some((prefix) => slug.startsWith(prefix));
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], path: string, issues: ManifestIssue[]) {
  for (const key of Object.keys(value).sort()) {
    if (!allowed.includes(key)) issues.push({ code: "unknown_field", path: path ? `${path}.${key}` : key });
  }
}

export function validateExtensionManifest(raw: unknown): ManifestValidation {
  const issues: ManifestIssue[] = [];
  const add = (code: string, path: string) => issues.push({ code, path });
  if (!isRecord(raw)) return { ok: false, errors: [{ code: "manifest_not_object", path: "" }] };
  let serialized = "";
  try {
    serialized = JSON.stringify(raw);
  } catch {
    return { ok: false, errors: [{ code: "manifest_not_serializable", path: "" }] };
  }
  if (Buffer.byteLength(serialized, "utf8") > SANDBOX_LIMITS.maxManifestBytes) {
    return { ok: false, errors: [{ code: "manifest_too_large", path: "" }] };
  }
  unknownKeys(raw, ROOT_KEYS, "", issues);

  if (raw.schemaVersion !== EXTENSION_SCHEMA_VERSION) add("schema_version_unsupported", "schemaVersion");

  const slug = typeof raw.slug === "string" ? raw.slug : "";
  if (!SLUG.test(slug)) add("slug_invalid", "slug");
  else if (isReservedExtensionSlug(slug)) add("slug_reserved", "slug");

  const version = typeof raw.version === "string" ? raw.version : "";
  if (!SEMVER.test(version)) add("version_invalid", "version");

  const name = text(raw.name, 3, 80);
  if (!name) add("name_invalid", "name");
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (typeof raw.description !== "string" || description.length > 500) add("description_invalid", "description");
  const author = text(raw.author, 2, 80);
  if (!author) add("author_invalid", "author");

  const license = typeof raw.license === "string" ? raw.license.trim() : "";
  if (!license) add("license_missing", "license");
  else if (!ALLOWED_EXTENSION_LICENSES.has(license)) add("license_not_allowed", "license");

  // Privacidade: declaração obrigatória, sem coleta de dados pessoais nem compartilhamento com terceiros.
  let privacySummary = "";
  if (!isRecord(raw.privacy)) add("privacy_missing", "privacy");
  else {
    unknownKeys(raw.privacy, ["summary", "thirdPartySharing", "collectsPersonalData"], "privacy", issues);
    const summary = text(raw.privacy.summary, 10, 500);
    if (!summary) add("privacy_summary_invalid", "privacy.summary");
    else privacySummary = summary;
    if (raw.privacy.thirdPartySharing !== false) add("privacy_third_party_sharing", "privacy.thirdPartySharing");
    if (raw.privacy.collectsPersonalData !== false) add("privacy_collects_personal_data", "privacy.collectsPersonalData");
  }

  // Permissões: lista fechada, sem rede e com retenção declarada.
  const allowedContext: ExtensionContextKind[] = [];
  const allowedTools: ExtensionToolKind[] = [];
  let dataRetention: "none" | "session" = "none";
  if (!isRecord(raw.permissions)) add("permissions_missing", "permissions");
  else {
    unknownKeys(raw.permissions, ["allowedContext", "allowedTools", "networkAccess", "dataRetention"], "permissions", issues);
    if (raw.permissions.networkAccess !== "none") add("network_access_forbidden", "permissions.networkAccess");
    if (raw.permissions.dataRetention !== "none" && raw.permissions.dataRetention !== "session") add("data_retention_invalid", "permissions.dataRetention");
    else dataRetention = raw.permissions.dataRetention;
    const collect = <T extends string>(value: unknown, universe: readonly T[], out: T[], path: string) => {
      if (!Array.isArray(value)) return add("permission_list_invalid", path);
      value.forEach((entry, index) => {
        if (typeof entry !== "string" || !(universe as readonly string[]).includes(entry)) add("permission_not_allowed", `${path}[${index}]`);
        else if (out.includes(entry as T)) add("permission_duplicated", `${path}[${index}]`);
        else out.push(entry as T);
      });
    };
    collect(raw.permissions.allowedContext, EXTENSION_CONTEXT_KINDS, allowedContext, "permissions.allowedContext");
    collect(raw.permissions.allowedTools, EXTENSION_TOOL_KINDS, allowedTools, "permissions.allowedTools");
  }

  // Ferramentas declarativas.
  const tools: ExtensionToolDecl[] = [];
  if (!Array.isArray(raw.tools) || raw.tools.length < 1 || raw.tools.length > SANDBOX_LIMITS.maxToolsPerExtension) {
    add("tools_invalid", "tools");
  } else {
    const seen = new Set<string>();
    raw.tools.forEach((entry, index) => {
      const path = `tools[${index}]`;
      if (!isRecord(entry)) return add("tool_invalid", path);
      unknownKeys(entry, ["id", "description", "kind", "source"], path, issues);
      const id = typeof entry.id === "string" ? entry.id : "";
      if (!TOOL_ID.test(id)) add("tool_id_invalid", `${path}.id`);
      else if (seen.has(id)) add("tool_id_duplicated", `${path}.id`);
      else seen.add(id);
      const toolDescription = text(entry.description, 3, 200);
      if (!toolDescription) add("tool_description_invalid", `${path}.description`);
      const kind = entry.kind;
      if (typeof kind !== "string" || !(EXTENSION_TOOL_KINDS as readonly string[]).includes(kind)) add("tool_kind_invalid", `${path}.kind`);
      else if (!allowedTools.includes(kind as ExtensionToolKind)) add("tool_permission_missing", `${path}.kind`);
      const source = typeof entry.source === "string" ? entry.source : "";
      if (!source.trim() || Buffer.byteLength(source, "utf8") > SANDBOX_LIMITS.maxSourceBytes) add("tool_source_invalid", `${path}.source`);
      if (TOOL_ID.test(id) && toolDescription && source.trim() && typeof kind === "string") {
        tools.push({ id, description: toolDescription, kind: kind as ExtensionToolKind, source });
      }
    });
  }

  // Assinatura (opcional): só a forma é validada aqui; a verificação criptográfica é do TrustService.
  let signature: ExtensionSignature | undefined;
  if (raw.signature !== undefined) {
    if (!isRecord(raw.signature)) add("signature_malformed", "signature");
    else {
      unknownKeys(raw.signature, ["algorithm", "keyId", "value"], "signature", issues);
      const { algorithm, keyId, value } = raw.signature;
      if (algorithm !== "hmac-sha256" && algorithm !== "ed25519") add("signature_algorithm_invalid", "signature.algorithm");
      if (typeof keyId !== "string" || !KEY_ID.test(keyId)) add("signature_key_id_invalid", "signature.keyId");
      if (typeof value !== "string" || !SIGNATURE_VALUE.test(value)) add("signature_value_invalid", "signature.value");
      if (
        (algorithm === "hmac-sha256" || algorithm === "ed25519") &&
        typeof keyId === "string" && KEY_ID.test(keyId) &&
        typeof value === "string" && SIGNATURE_VALUE.test(value)
      ) {
        signature = { algorithm, keyId, value };
      }
    }
  }

  if (issues.length > 0) return { ok: false, errors: issues };
  const manifest: ExtensionManifest = {
    schemaVersion: 1,
    slug,
    version,
    name: name!,
    description,
    author: author!,
    license,
    privacy: { summary: privacySummary, thirdPartySharing: false, collectsPersonalData: false },
    permissions: { allowedContext, allowedTools, networkAccess: "none", dataRetention },
    tools,
    ...(signature ? { signature } : {}),
  };
  return { ok: true, manifest };
}

/** Escopos planos (`context:*` e `tool:*`) solicitados por um manifesto, em ordem estável. */
export function requestedScopes(manifest: ExtensionManifest) {
  return [
    ...manifest.permissions.allowedContext.map((kind) => `context:${kind}` as const),
    ...manifest.permissions.allowedTools.map((kind) => `tool:${kind}` as const),
  ];
}
