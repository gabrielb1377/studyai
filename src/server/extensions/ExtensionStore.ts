import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  EXTENSION_PERMISSIONS,
  SANDBOX_LIMITS,
  isExtensionPermission,
  type ExtensionAuditAction,
  type ExtensionAuditEntryView,
  type ExtensionExecutionResult,
  type ExtensionManifest,
  type ExtensionPermission,
  type ExtensionToolKind,
  type ExtensionsDashboard,
  type GrantedPermissions,
  type InstalledExtensionView,
  type InstalledStatus,
  type ManifestIssue,
  type SignatureStatus,
} from "@/features/extensions/contracts";
import { query, transaction } from "@/server/database/Postgres";
import { validateExtensionManifest, requestedScopes } from "./ExtensionManifestValidator";
import { runInSandbox } from "./ExtensionSandboxRunner";
import { assessTrust, loadTrustedKeys, manifestSha256, signingConfigured } from "./ExtensionTrustService";

export class ExtensionError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly details?: { errors?: readonly ManifestIssue[]; field?: string },
  ) {
    super(code);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NOT_FOUND = () => new ExtensionError("NOT_FOUND", 404);

function parseId(raw: string): string {
  if (!UUID_RE.test(raw)) throw NOT_FOUND();
  return raw.toLowerCase();
}

async function assertSession(client: PoolClient, sessionId: string, userId: string) {
  const res = await client.query(
    "SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > clock_timestamp() FOR SHARE",
    [sessionId, userId],
  );
  if (!res.rowCount) throw new ExtensionError("AUTH_REQUIRED", 401);
}

interface InstallRow {
  id: string;
  status: InstalledStatus;
  granted_permissions: { scopes?: unknown; unsignedRiskAccepted?: unknown };
  created_at: Date;
  updated_at: Date;
  slug: string;
  version: string;
  name: string;
  description: string;
  author: string;
  license_spdx: string;
  privacy_summary: string;
  requested_permissions: unknown;
  manifest_json: ExtensionManifest;
  manifest_sha256: string;
  signature_status: SignatureStatus;
}

const SELECT_INSTALL = `
  SELECT i.id, i.status, i.granted_permissions, i.created_at, i.updated_at,
         p.slug, p.version, p.name, p.description, p.author, p.license_spdx, p.privacy_summary,
         p.requested_permissions, p.manifest_json, p.manifest_sha256, p.signature_status
    FROM user_installed_extensions i
    JOIN extension_packages p ON p.id = i.package_id`;

function permissionList(value: unknown): ExtensionPermission[] {
  return Array.isArray(value) ? value.filter(isExtensionPermission) : [];
}

function grantedOf(row: InstallRow): GrantedPermissions {
  return {
    scopes: permissionList(row.granted_permissions?.scopes),
    unsignedRiskAccepted: row.granted_permissions?.unsignedRiskAccepted === true,
  };
}

function toView(row: InstallRow): InstalledExtensionView {
  const granted = grantedOf(row);
  return {
    id: row.id,
    slug: row.slug,
    version: row.version,
    name: row.name,
    description: row.description,
    author: row.author,
    license: row.license_spdx,
    privacySummary: row.privacy_summary,
    dataRetention: row.manifest_json.permissions.dataRetention,
    signatureStatus: row.signature_status,
    manifestSha256: row.manifest_sha256,
    requestedPermissions: permissionList(row.requested_permissions),
    grantedPermissions: granted.scopes,
    unsignedRiskAccepted: granted.unsignedRiskAccepted,
    status: row.status,
    tools: row.manifest_json.tools.map((tool) => ({ id: tool.id, description: tool.description, kind: tool.kind })),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function audit(
  client: Pick<PoolClient, "query">,
  userId: string,
  installationId: string,
  action: ExtensionAuditAction,
  detail: Record<string, unknown> = {},
) {
  await client.query(
    "INSERT INTO extension_audit_logs (id, user_id, installation_id, action, detail) VALUES ($1, $2, $3, $4, $5::jsonb)",
    [randomUUID(), userId, installationId, action, JSON.stringify(detail)],
  );
}

async function lockInstall(client: PoolClient, userId: string, id: string): Promise<InstallRow> {
  const res = await client.query<InstallRow>(`${SELECT_INSTALL} WHERE i.user_id = $1 AND i.id = $2 FOR UPDATE OF i`, [userId, id]);
  if (!res.rows[0]) throw NOT_FOUND();
  return res.rows[0];
}

function missingScopes(row: InstallRow) {
  const granted = new Set(grantedOf(row).scopes);
  return permissionList(row.requested_permissions).filter((scope) => !granted.has(scope));
}

export const ExtensionStore = {
  async dashboard(userId: string, sessionId: string): Promise<ExtensionsDashboard> {
    const rows = await transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      return (await client.query<InstallRow>(`${SELECT_INSTALL} WHERE i.user_id = $1 ORDER BY i.created_at DESC LIMIT 100`, [userId])).rows;
    });
    return { extensions: rows.map(toView), signingConfigured: signingConfigured(loadTrustedKeys()) };
  },

  async importManifest(userId: string, sessionId: string, raw: unknown) {
    const validation = validateExtensionManifest(raw);
    if (!validation.ok) throw new ExtensionError("INVALID_MANIFEST", 400, { errors: validation.errors });
    const manifest = validation.manifest;
    const trust = assessTrust(manifest);
    if (trust.issues.length > 0) throw new ExtensionError("INVALID_MANIFEST", 400, { errors: trust.issues });

    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 15))", [`extensions:${userId}`]);
      const existing = await client.query<{ id: string }>(
        `SELECT i.id FROM user_installed_extensions i JOIN extension_packages p ON p.id = i.package_id
          WHERE i.user_id = $1 AND p.manifest_sha256 = $2`,
        [userId, trust.sha256],
      );
      if (existing.rows[0]) {
        const row = await lockInstall(client, userId, existing.rows[0].id);
        return { extension: toView(row), created: false };
      }
      const slugTaken = await client.query("SELECT 1 FROM user_installed_extensions WHERE user_id = $1 AND package_slug = $2", [userId, manifest.slug]);
      if (slugTaken.rowCount) throw new ExtensionError("EXTENSION_ALREADY_INSTALLED", 409, { field: "slug" });
      const count = await client.query<{ n: string }>("SELECT COUNT(*)::text AS n FROM user_installed_extensions WHERE user_id = $1", [userId]);
      if (Number(count.rows[0].n) >= SANDBOX_LIMITS.maxInstalledPerUser) throw new ExtensionError("TOO_MANY_EXTENSIONS", 409);

      const packageId = randomUUID();
      const installationId = randomUUID();
      await client.query(
        `INSERT INTO extension_packages
           (id, owner_user_id, slug, version, name, description, author, license_spdx, privacy_summary,
            requested_permissions, manifest_json, manifest_sha256, signature_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13)`,
        [
          packageId, userId, manifest.slug, manifest.version, manifest.name, manifest.description, manifest.author,
          manifest.license, manifest.privacy.summary, JSON.stringify(requestedScopes(manifest)), JSON.stringify(manifest),
          trust.sha256, trust.signatureStatus,
        ],
      );
      await client.query(
        `INSERT INTO user_installed_extensions (id, user_id, package_id, package_slug, status) VALUES ($1, $2, $3, $4, 'disabled')`,
        [installationId, userId, packageId, manifest.slug],
      );
      await audit(client, userId, installationId, "install", {
        slug: manifest.slug,
        version: manifest.version,
        sha256: trust.sha256,
        signatureStatus: trust.signatureStatus,
        signatureReason: trust.signatureReason,
      });
      return { extension: toView(await lockInstall(client, userId, installationId)), created: true };
    });
  },

  async get(userId: string, sessionId: string, rawId: string) {
    const id = parseId(rawId);
    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const res = await client.query<InstallRow>(`${SELECT_INSTALL} WHERE i.user_id = $1 AND i.id = $2`, [userId, id]);
      if (!res.rows[0]) throw NOT_FOUND();
      const logs = await client.query<{ id: string; action: ExtensionAuditAction; detail: Record<string, unknown>; created_at: Date }>(
        `SELECT id, action, detail, created_at FROM extension_audit_logs
          WHERE user_id = $1 AND installation_id = $2 ORDER BY created_at DESC, id DESC LIMIT 40`,
        [userId, id],
      );
      const audit: ExtensionAuditEntryView[] = logs.rows.map((log) => ({
        id: log.id,
        action: log.action,
        detail: log.detail,
        createdAt: log.created_at.toISOString(),
      }));
      return { extension: toView(res.rows[0]), audit };
    });
  },

  async setPermissions(
    userId: string,
    sessionId: string,
    rawId: string,
    input: { action: "grant" | "revoke"; scopes: readonly string[]; acceptUnsignedRisk: boolean },
  ) {
    const id = parseId(rawId);
    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const row = await lockInstall(client, userId, id);
      const requested = permissionList(row.requested_permissions);
      const scopes = input.scopes.filter(isExtensionPermission);
      if (scopes.length !== input.scopes.length) throw new ExtensionError("INVALID_INPUT", 400, { field: "scopes" });
      const granted = grantedOf(row);
      let nextScopes = [...granted.scopes];
      let risk = granted.unsignedRiskAccepted;
      let status: InstalledStatus = row.status;
      let approvedAt: string | null | undefined;

      if (input.action === "grant") {
        if (row.signature_status === "invalid") throw new ExtensionError("SIGNATURE_INVALID", 409);
        if (scopes.some((scope) => !requested.includes(scope))) throw new ExtensionError("SCOPE_NOT_REQUESTED", 400, { field: "scopes" });
        nextScopes = EXTENSION_PERMISSIONS.filter((scope) => granted.scopes.includes(scope) || scopes.includes(scope));
        if (row.signature_status === "unsigned" && input.acceptUnsignedRisk) risk = true;
        if (status === "revoked") status = "disabled";
        const complete = requested.every((scope) => nextScopes.includes(scope));
        approvedAt = complete ? new Date().toISOString() : null;
      } else {
        nextScopes = scopes.length === 0 ? [] : granted.scopes.filter((scope) => !scopes.includes(scope));
        if (scopes.length === 0) risk = false;
        status = "revoked";
        approvedAt = null;
      }

      await client.query(
        `UPDATE user_installed_extensions
            SET granted_permissions = $3::jsonb, status = $4, approved_at = $5::timestamptz, updated_at = clock_timestamp()
          WHERE user_id = $1 AND id = $2`,
        [userId, id, JSON.stringify({ scopes: nextScopes, unsignedRiskAccepted: risk }), status, approvedAt ?? null],
      );
      await audit(client, userId, id, input.action === "grant" ? "approve_permissions" : "revoke_permissions", {
        scopes: scopes.length ? scopes : input.action === "revoke" ? "all" : [],
        unsignedRiskAccepted: risk,
      });
      if (input.action === "revoke" && row.status === "enabled") {
        await audit(client, userId, id, "disable", { reason: "permissions_revoked" });
      }
      return { extension: toView(await lockInstall(client, userId, id)) };
    });
  },

  async toggle(userId: string, sessionId: string, rawId: string, enabled: boolean) {
    const id = parseId(rawId);
    return transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const row = await lockInstall(client, userId, id);
      if (enabled) {
        if (row.signature_status === "invalid") throw new ExtensionError("SIGNATURE_INVALID", 409);
        if (missingScopes(row).length > 0 || row.status === "revoked") throw new ExtensionError("PERMISSIONS_NOT_APPROVED", 409);
        if (row.signature_status === "unsigned" && !grantedOf(row).unsignedRiskAccepted) {
          throw new ExtensionError("UNSIGNED_RISK_NOT_ACCEPTED", 409);
        }
        if (row.status !== "enabled") {
          await client.query(
            "UPDATE user_installed_extensions SET status = 'enabled', approved_at = COALESCE(approved_at, clock_timestamp()), updated_at = clock_timestamp() WHERE user_id = $1 AND id = $2",
            [userId, id],
          );
          await audit(client, userId, id, "enable");
        }
      } else if (row.status === "enabled") {
        await client.query("UPDATE user_installed_extensions SET status = 'disabled', updated_at = clock_timestamp() WHERE user_id = $1 AND id = $2", [userId, id]);
        await audit(client, userId, id, "disable", { reason: "user_request" });
      }
      return { extension: toView(await lockInstall(client, userId, id)) };
    });
  },

  async execute(
    userId: string,
    sessionId: string,
    rawId: string,
    input: { toolId: string; input: string; contextSource?: string },
  ): Promise<ExtensionExecutionResult> {
    const id = parseId(rawId);
    const row = await transaction(async (client) => {
      await assertSession(client, sessionId, userId);
      const res = await client.query<InstallRow>(`${SELECT_INSTALL} WHERE i.user_id = $1 AND i.id = $2 FOR SHARE OF i`, [userId, id]);
      if (!res.rows[0]) throw NOT_FOUND();
      return res.rows[0];
    });
    if (row.signature_status === "invalid") throw new ExtensionError("SIGNATURE_INVALID", 409);
    if (manifestSha256(row.manifest_json) !== row.manifest_sha256) throw new ExtensionError("SIGNATURE_INVALID", 409);
    if (row.status !== "enabled") throw new ExtensionError("EXTENSION_NOT_ENABLED", 409);
    if (missingScopes(row).length > 0) throw new ExtensionError("PERMISSIONS_NOT_APPROVED", 409);
    if (row.signature_status === "unsigned" && !grantedOf(row).unsignedRiskAccepted) {
      throw new ExtensionError("UNSIGNED_RISK_NOT_ACCEPTED", 409);
    }
    const tool = row.manifest_json.tools.find((candidate) => candidate.id === input.toolId);
    if (!tool) throw new ExtensionError("TOOL_NOT_FOUND", 404);
    const granted = new Set(grantedOf(row).scopes);
    if (!granted.has(`tool:${tool.kind as ExtensionToolKind}`)) throw new ExtensionError("PERMISSION_NOT_GRANTED", 403);
    if (input.contextSource !== undefined && !granted.has(`context:${input.contextSource}` as ExtensionPermission)) {
      throw new ExtensionError("PERMISSION_NOT_GRANTED", 403, { field: "contextSource" });
    }

    const outcome = await runInSandbox({ source: tool.source, input: input.input });
    // A trilha registra metadados (nunca o conteúdo do usuário nem a saída).
    await query(
      "INSERT INTO extension_audit_logs (id, user_id, installation_id, action, detail) VALUES ($1, $2, $3, $4, $5::jsonb)",
      [
        randomUUID(), userId, id, outcome.status === "ok" ? "sandbox_execute" : "sandbox_blocked",
        JSON.stringify({
          toolId: tool.id,
          kind: tool.kind,
          status: outcome.status,
          durationMs: outcome.durationMs,
          inputBytes: Buffer.byteLength(input.input, "utf8"),
          outputBytes: outcome.output === null ? 0 : Buffer.byteLength(outcome.output, "utf8"),
          ...(outcome.error ? { reason: outcome.error.slice(0, 120) } : {}),
        }),
      ],
    );
    return outcome;
  },
};
