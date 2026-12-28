/**
 * Onda 5 — Ecossistema extensível (W5-A): contratos compartilhados cliente/servidor.
 *
 * Extensões são pacotes DECLARATIVOS por conta: nascem desativadas, sem permissões
 * concedidas, e só executam em sandbox isolado após aprovação explícita do usuário.
 * Não existe loja, preço, catálogo público ou compartilhamento entre contas.
 */

export const EXTENSION_CONTRACT_VERSION = "w5.1";
export const EXTENSION_SCHEMA_VERSION = 1;

/** Permissões granulares aceitas (lista fechada; nada de credenciais, BYOK, outros usuários ou rede). */
export const EXTENSION_CONTEXT_KINDS = ["notes", "flashcards", "library_metadata"] as const;
export const EXTENSION_TOOL_KINDS = ["transform_text", "quiz_formatter"] as const;
export type ExtensionContextKind = (typeof EXTENSION_CONTEXT_KINDS)[number];
export type ExtensionToolKind = (typeof EXTENSION_TOOL_KINDS)[number];

export const EXTENSION_PERMISSIONS = [
  "context:notes",
  "context:flashcards",
  "context:library_metadata",
  "tool:transform_text",
  "tool:quiz_formatter",
] as const;
export type ExtensionPermission = (typeof EXTENSION_PERMISSIONS)[number];

export const EXTENSION_PERMISSION_LABELS: Readonly<Record<ExtensionPermission, string>> = {
  "context:notes": "Ler o texto de notas que você enviar à extensão",
  "context:flashcards": "Ler o texto de flashcards que você enviar à extensão",
  "context:library_metadata": "Ler metadados da biblioteca (título e tipo) que você enviar à extensão",
  "tool:transform_text": "Transformar texto (limpar, reformatar, resumir por regras)",
  "tool:quiz_formatter": "Formatar perguntas e alternativas de quiz",
};

export function isExtensionPermission(value: unknown): value is ExtensionPermission {
  return typeof value === "string" && (EXTENSION_PERMISSIONS as readonly string[]).includes(value);
}

/** Licenças SPDX aceitas (permissivas, copyleft de uso comum e conteúdo aberto). */
export const ALLOWED_EXTENSION_LICENSES: ReadonlySet<string> = new Set([
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "GPL-3.0",
  "GPL-3.0-only",
  "GPL-3.0-or-later",
  "MPL-2.0",
  "CC-BY-4.0",
  "CC0-1.0",
  "Unlicense",
]);

/** Identificadores nativos do StudyAI que uma extensão nunca pode usar (ferramentas e prefixos do core). */
export const RESERVED_EXTENSION_SLUGS: ReadonlySet<string> = new Set([
  // Ferramentas canônicas do Tool Gateway (com variantes hifenizadas, único separador aceito em slugs).
  "library",
  "flashcards",
  "performance",
  "quiz",
  "diagram",
  "audio",
  "js-execution",
  "plan",
  "errors",
  "doc-reader",
  "calculator",
  // Primeiros segmentos das skills pedagógicas nativas e módulos do produto.
  "tutor",
  "teacher",
  "code",
  "cs",
  "exam",
  "exam-studio",
  "math",
  "grounding",
  "examples",
  "academy",
  "lab",
  "study",
  // Termos de autoridade.
  "core",
  "system",
  "admin",
  "root",
  "official",
  "verified",
  "native",
  "skill",
  "skills",
  "tool",
  "tools",
  "tool-gateway",
  "skill-registry",
]);
export const RESERVED_EXTENSION_SLUG_PREFIXES = ["studyai", "core-", "system-"] as const;

export const SANDBOX_LIMITS = {
  timeoutMs: 2000,
  maxInputBytes: 64 * 1024,
  maxOutputBytes: 64 * 1024,
  maxSourceBytes: 8 * 1024,
  maxManifestBytes: 40 * 1024,
  maxToolsPerExtension: 5,
  maxInstalledPerUser: 25,
} as const;

export type ExtensionSignatureAlgorithm = "hmac-sha256" | "ed25519";
export type SignatureStatus = "verified" | "unsigned" | "invalid";
export type InstalledStatus = "disabled" | "enabled" | "revoked";

export interface ExtensionToolDecl {
  readonly id: string;
  readonly description: string;
  readonly kind: ExtensionToolKind;
  /** Corpo de `function run(input) { ... }`: recebe string, devolve string. Executa somente no sandbox. */
  readonly source: string;
}

export interface ExtensionSignature {
  readonly algorithm: ExtensionSignatureAlgorithm;
  readonly keyId: string;
  readonly value: string;
}

export interface ExtensionManifest {
  readonly schemaVersion: 1;
  readonly slug: string;
  readonly version: string;
  readonly name: string;
  readonly description: string;
  readonly author: string;
  readonly license: string;
  readonly privacy: {
    readonly summary: string;
    readonly thirdPartySharing: false;
    readonly collectsPersonalData: false;
  };
  readonly permissions: {
    readonly allowedContext: readonly ExtensionContextKind[];
    readonly allowedTools: readonly ExtensionToolKind[];
    readonly networkAccess: "none";
    readonly dataRetention: "none" | "session";
  };
  readonly tools: readonly ExtensionToolDecl[];
  readonly signature?: ExtensionSignature;
}

export interface ManifestIssue {
  readonly code: string;
  readonly path: string;
}

export type ManifestValidation =
  | { readonly ok: true; readonly manifest: ExtensionManifest }
  | { readonly ok: false; readonly errors: readonly ManifestIssue[] };

export interface GrantedPermissions {
  readonly scopes: readonly ExtensionPermission[];
  readonly unsignedRiskAccepted: boolean;
}

export type ExtensionAuditAction =
  | "install"
  | "approve_permissions"
  | "revoke_permissions"
  | "enable"
  | "disable"
  | "sandbox_execute"
  | "sandbox_blocked";

export interface ExtensionAuditEntryView {
  readonly id: string;
  readonly action: ExtensionAuditAction;
  readonly detail: Record<string, unknown>;
  readonly createdAt: string;
}

export interface InstalledExtensionView {
  readonly id: string;
  readonly slug: string;
  readonly version: string;
  readonly name: string;
  readonly description: string;
  readonly author: string;
  readonly license: string;
  readonly privacySummary: string;
  readonly dataRetention: "none" | "session";
  readonly signatureStatus: SignatureStatus;
  readonly manifestSha256: string;
  readonly requestedPermissions: readonly ExtensionPermission[];
  readonly grantedPermissions: readonly ExtensionPermission[];
  readonly unsignedRiskAccepted: boolean;
  readonly status: InstalledStatus;
  readonly tools: readonly { readonly id: string; readonly description: string; readonly kind: ExtensionToolKind }[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ExtensionsDashboard {
  readonly extensions: readonly InstalledExtensionView[];
  readonly signingConfigured: boolean;
}

export type SandboxStatus =
  | "ok"
  | "timeout"
  | "error"
  | "blocked"
  | "resource_limit"
  | "input_too_large"
  | "output_too_large";

export interface ExtensionExecutionResult {
  readonly status: SandboxStatus;
  /** Saída já neutralizada para fronteira de dados não confiáveis. */
  readonly output: string | null;
  readonly untrustedBlock: string | null;
  readonly error: string | null;
  readonly durationMs: number;
}
