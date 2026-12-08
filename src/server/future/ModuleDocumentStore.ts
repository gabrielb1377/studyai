import "server-only";

import { randomUUID } from "node:crypto";
import { wrapUntrustedMaterialData } from "@/features/ai/UntrustedDataBoundary";
import { moduleSpec, runValidator, type ModuleId } from "@/features/future-modules/moduleSchemas";
import { query, transaction } from "@/server/database/Postgres";
import { FutureError, UUID_RE, assertActiveSession } from "./FutureError";

export interface ModuleDocumentSummary {
  id: string;
  module: string;
  kind: string;
  title: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ModuleDocumentView extends ModuleDocumentSummary {
  content: Record<string, unknown>;
}

interface Row {
  id: string;
  module: string;
  kind: string;
  title: string;
  content: Record<string, unknown>;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = "id, module, kind, title, content, version, created_at, updated_at";

function summary(row: Row): ModuleDocumentSummary {
  return { id: row.id, module: row.module, kind: row.kind, title: row.title, version: row.version, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() };
}

function view(row: Row): ModuleDocumentView {
  return { ...summary(row), content: row.content };
}

function specFor(module: string) {
  const spec = moduleSpec(module);
  if (!spec) throw new FutureError("NOT_FOUND", 404);
  return spec;
}

function parseId(raw: string) {
  if (!UUID_RE.test(raw)) throw new FutureError("NOT_FOUND", 404);
  return raw.toLowerCase();
}

function validated(module: string, kind: unknown, title: unknown, content: unknown) {
  const spec = specFor(module);
  if (typeof kind !== "string" || !spec.kinds.includes(kind)) throw new FutureError("INVALID_INPUT", 400, { field: "kind" });
  const result = runValidator(spec, kind, title, content);
  if ("field" in result) throw new FutureError("INVALID_CONTENT", 400, { field: result.field, message: result.detail });
  return { kind, ...result };
}

/** Todo acesso é filtrado por `user_id`: documento de outra conta é indistinguível de inexistente (404). */
export const ModuleDocumentStore = {
  async list(userId: string, module: string, kind?: string) {
    const spec = specFor(module);
    if (kind !== undefined && !spec.kinds.includes(kind)) throw new FutureError("INVALID_INPUT", 400, { field: "kind" });
    const res = await query<Row>(
      `SELECT ${COLUMNS} FROM module_documents WHERE user_id = $1 AND module = $2 ${kind ? "AND kind = $3" : ""} ORDER BY updated_at DESC, id LIMIT 200`,
      kind ? [userId, module, kind] : [userId, module],
    );
    return res.rows.map(summary);
  },

  /** Listagem com conteúdo, apenas para módulos que declaram `bulk` (limite de 200 documentos por conta). */
  async listWithContent(userId: string, module: string, kind?: string) {
    const spec = specFor(module);
    if (!spec.bulk) throw new FutureError("INVALID_INPUT", 400, { field: "include" });
    if (kind !== undefined && !spec.kinds.includes(kind)) throw new FutureError("INVALID_INPUT", 400, { field: "kind" });
    const res = await query<Row>(
      `SELECT ${COLUMNS} FROM module_documents WHERE user_id = $1 AND module = $2 ${kind ? "AND kind = $3" : ""} ORDER BY updated_at DESC, id LIMIT 200`,
      kind ? [userId, module, kind] : [userId, module],
    );
    return res.rows.map(view);
  },

  async get(userId: string, module: string, rawId: string) {
    specFor(module);
    const res = await query<Row>(`SELECT ${COLUMNS} FROM module_documents WHERE id = $1 AND user_id = $2 AND module = $3`, [parseId(rawId), userId, module]);
    if (!res.rows[0]) throw new FutureError("NOT_FOUND", 404);
    const document = view(res.rows[0]);
    return { document, untrustedBlock: wrapUntrustedMaterialData([runPrompt(module, document)]) };
  },

  async create(userId: string, sessionId: string, module: string, input: { kind: unknown; title: unknown; content: unknown }) {
    const spec = specFor(module);
    const doc = validated(module, input.kind, input.title, input.content);
    return transaction(async (client) => {
      await assertActiveSession(client, sessionId, userId);
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`module-docs:${userId}:${module}`]);
      const count = await client.query<{ n: string }>("SELECT COUNT(*)::text AS n FROM module_documents WHERE user_id = $1 AND module = $2", [userId, module]);
      if (Number(count.rows[0].n) >= spec.maxDocuments) throw new FutureError("DOCUMENT_LIMIT", 409);
      const res = await client.query<Row>(
        `INSERT INTO module_documents (id, user_id, module, kind, title, content) VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING ${COLUMNS}`,
        [randomUUID(), userId, module, doc.kind, doc.title, JSON.stringify(doc.content)],
      );
      return view(res.rows[0]);
    });
  },

  async update(userId: string, sessionId: string, module: string, rawId: string, input: { expectedVersion: number; title: unknown; content: unknown }) {
    specFor(module);
    const id = parseId(rawId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw new FutureError("INVALID_INPUT", 400, { field: "expectedVersion" });
    return transaction(async (client) => {
      await assertActiveSession(client, sessionId, userId);
      const current = await client.query<Row>(`SELECT ${COLUMNS} FROM module_documents WHERE id = $1 AND user_id = $2 AND module = $3 FOR UPDATE`, [id, userId, module]);
      const row = current.rows[0];
      if (!row) throw new FutureError("NOT_FOUND", 404);
      if (row.version !== input.expectedVersion) throw new FutureError("VERSION_CONFLICT", 409);
      const doc = validated(module, row.kind, input.title, input.content);
      const res = await client.query<Row>(
        `UPDATE module_documents SET title = $4, content = $5::jsonb, version = version + 1, updated_at = clock_timestamp()
          WHERE id = $1 AND user_id = $2 AND module = $3 RETURNING ${COLUMNS}`,
        [id, userId, module, doc.title, JSON.stringify(doc.content)],
      );
      return view(res.rows[0]);
    });
  },

  async remove(userId: string, sessionId: string, module: string, rawId: string) {
    specFor(module);
    const id = parseId(rawId);
    return transaction(async (client) => {
      await assertActiveSession(client, sessionId, userId);
      const res = await client.query("DELETE FROM module_documents WHERE id = $1 AND user_id = $2 AND module = $3", [id, userId, module]);
      if (!res.rowCount) throw new FutureError("NOT_FOUND", 404);
      return { deleted: true };
    });
  },
};

/** Texto reconstruído pelo validador a partir do conteúdo já armazenado (nunca confia em campo extra). */
function runPrompt(module: string, document: ModuleDocumentView): string {
  const spec = specFor(module);
  const result = runValidator(spec, document.kind, document.title, document.content);
  return "field" in result ? "" : result.promptText;
}

export type { ModuleId };
