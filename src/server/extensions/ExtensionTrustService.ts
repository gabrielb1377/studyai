/**
 * Onda 5 (W5-B) — Governança de confiança: licença SPDX, privacidade e assinatura criptográfica.
 *
 * Apenas `node:crypto` nativo (sem dependências). Pacotes sem assinatura válida jamais recebem
 * o selo `verified`; qualquer alteração do manifesto depois de assinado o torna `invalid`.
 */
import { createHash, createHmac, createPublicKey, createPrivateKey, sign as cryptoSign, verify as cryptoVerify, timingSafeEqual } from "node:crypto";
import {
  ALLOWED_EXTENSION_LICENSES,
  type ExtensionManifest,
  type ExtensionSignature,
  type ManifestIssue,
  type SignatureStatus,
} from "../../features/extensions/contracts";

export type SignatureReason =
  | "verified"
  | "no_signature"
  | "signature_mismatch"
  | "unknown_key"
  | "verification_unavailable";

export interface TrustedKeys {
  /** Segredo HMAC local (identificado como `local-hmac`). Ausente quando não configurado. */
  readonly hmacSecret: string | null;
  readonly hmacKeyId: string;
  /** Chaves públicas Ed25519 confiáveis por `keyId` (SPKI DER em base64 ou PEM). */
  readonly ed25519: ReadonlyMap<string, string>;
}

export const LOCAL_HMAC_KEY_ID = "local-hmac";

/** JSON canônico: chaves ordenadas recursivamente; base estável para hash e assinatura. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const body = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${body.join(",")}}`;
}

/** Conteúdo assinado: o manifesto sem o bloco `signature`. */
export function manifestContent(manifest: ExtensionManifest): string {
  const { signature: _signature, ...content } = manifest;
  void _signature;
  return canonicalJson(content);
}

export function manifestSha256(manifest: ExtensionManifest): string {
  return createHash("sha256").update(manifestContent(manifest), "utf8").digest("hex");
}

export function loadTrustedKeys(env: Readonly<Record<string, string | undefined>> = process.env): TrustedKeys {
  const secret = env.EXTENSION_SIGNING_SECRET?.trim();
  const ed25519 = new Map<string, string>();
  const rawKeys = env.EXTENSION_ED25519_PUBLIC_KEYS?.trim();
  if (rawKeys) {
    try {
      const parsed: unknown = JSON.parse(rawKeys);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [keyId, key] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof key === "string" && key.trim()) ed25519.set(keyId, key.trim());
        }
      }
    } catch {
      // Configuração inválida: nenhuma chave Ed25519 confiável.
    }
  }
  return { hmacSecret: secret && secret.length >= 16 ? secret : null, hmacKeyId: LOCAL_HMAC_KEY_ID, ed25519 };
}

export function signingConfigured(keys: TrustedKeys): boolean {
  return keys.hmacSecret !== null || keys.ed25519.size > 0;
}

function decodeSignature(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]{16,512}={0,2}$/.test(value)) return null;
  try {
    const bytes = Buffer.from(value.replace(/=+$/, ""), "base64url");
    return bytes.length > 0 ? bytes : null;
  } catch {
    return null;
  }
}

function publicKeyFrom(material: string) {
  if (material.includes("BEGIN PUBLIC KEY")) return createPublicKey(material);
  return createPublicKey({ key: Buffer.from(material, "base64"), format: "der", type: "spki" });
}

export function verifyManifestSignature(
  manifest: ExtensionManifest,
  keys: TrustedKeys,
): { status: SignatureStatus; reason: SignatureReason; sha256: string } {
  const sha256 = manifestSha256(manifest);
  const signature = manifest.signature;
  if (!signature) return { status: "unsigned", reason: "no_signature", sha256 };
  const provided = decodeSignature(signature.value);
  if (!provided) return { status: "invalid", reason: "signature_mismatch", sha256 };
  try {
    if (signature.algorithm === "hmac-sha256") {
      if (!keys.hmacSecret) return { status: "invalid", reason: "verification_unavailable", sha256 };
      if (signature.keyId !== keys.hmacKeyId) return { status: "invalid", reason: "unknown_key", sha256 };
      const expected = createHmac("sha256", keys.hmacSecret).update(sha256, "utf8").digest();
      const ok = provided.length === expected.length && timingSafeEqual(provided, expected);
      return ok ? { status: "verified", reason: "verified", sha256 } : { status: "invalid", reason: "signature_mismatch", sha256 };
    }
    const material = keys.ed25519.get(signature.keyId);
    if (!material) {
      return { status: "invalid", reason: keys.ed25519.size === 0 ? "verification_unavailable" : "unknown_key", sha256 };
    }
    const ok = cryptoVerify(null, Buffer.from(sha256, "utf8"), publicKeyFrom(material), provided);
    return ok ? { status: "verified", reason: "verified", sha256 } : { status: "invalid", reason: "signature_mismatch", sha256 };
  } catch {
    return { status: "invalid", reason: "signature_mismatch", sha256 };
  }
}

/** Utilitário de autoria (não usado em produção): assina o manifesto com o segredo HMAC local. */
export function signManifestHmac(manifest: ExtensionManifest, secret: string, keyId = LOCAL_HMAC_KEY_ID): ExtensionManifest {
  const value = createHmac("sha256", secret).update(manifestSha256(manifest), "utf8").digest("base64url");
  const signature: ExtensionSignature = { algorithm: "hmac-sha256", keyId, value };
  return { ...manifest, signature };
}

/** Utilitário de autoria (não usado em produção): assina o manifesto com chave privada Ed25519 (PEM). */
export function signManifestEd25519(manifest: ExtensionManifest, privateKeyPem: string, keyId: string): ExtensionManifest {
  const value = cryptoSign(null, Buffer.from(manifestSha256(manifest), "utf8"), createPrivateKey(privateKeyPem)).toString("base64url");
  const signature: ExtensionSignature = { algorithm: "ed25519", keyId, value };
  return { ...manifest, signature };
}

export interface LicenseReview {
  readonly spdx: string;
  readonly allowed: boolean;
  readonly category: "permissive" | "copyleft" | "open-content" | "not-allowed";
}

export function reviewLicense(spdx: string): LicenseReview {
  if (!ALLOWED_EXTENSION_LICENSES.has(spdx)) return { spdx, allowed: false, category: "not-allowed" };
  if (/^(MIT|Apache-2\.0|BSD-[23]-Clause|ISC|Unlicense)$/.test(spdx)) return { spdx, allowed: true, category: "permissive" };
  if (/^(GPL|MPL)/.test(spdx)) return { spdx, allowed: true, category: "copyleft" };
  return { spdx, allowed: true, category: "open-content" };
}

/** Governança de privacidade e licença: repete as regras duras do contrato (defesa em profundidade). */
export function reviewGovernance(manifest: ExtensionManifest): ManifestIssue[] {
  const issues: ManifestIssue[] = [];
  if (!reviewLicense(manifest.license).allowed) issues.push({ code: "license_not_allowed", path: "license" });
  if (manifest.privacy.summary.trim().length < 10) issues.push({ code: "privacy_summary_invalid", path: "privacy.summary" });
  if (manifest.privacy.thirdPartySharing !== false) issues.push({ code: "privacy_third_party_sharing", path: "privacy.thirdPartySharing" });
  if (manifest.privacy.collectsPersonalData !== false) issues.push({ code: "privacy_collects_personal_data", path: "privacy.collectsPersonalData" });
  if (manifest.permissions.networkAccess !== "none") issues.push({ code: "network_access_forbidden", path: "permissions.networkAccess" });
  return issues;
}

export interface TrustAssessment {
  readonly sha256: string;
  readonly signatureStatus: SignatureStatus;
  readonly signatureReason: SignatureReason;
  readonly license: LicenseReview;
  readonly issues: readonly ManifestIssue[];
}

export function assessTrust(manifest: ExtensionManifest, keys: TrustedKeys = loadTrustedKeys()): TrustAssessment {
  const signature = verifyManifestSignature(manifest, keys);
  return {
    sha256: signature.sha256,
    signatureStatus: signature.status,
    signatureReason: signature.reason,
    license: reviewLicense(manifest.license),
    issues: reviewGovernance(manifest),
  };
}
