import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { QuestionDraft, QuestionInput, QuestionSummary, QuestionVersion } from "@/features/exam-studio/authoring";
import type { DuplicateRequest, ExamDraft, ExamInput, ExamPreview, ExamSummary, ListInput, Page } from "@/features/exam-studio/contracts";
import { query, transaction } from "@/server/database/Postgres";
import { secureHash } from "@/server/security/Crypto";
import { validateFileId } from "@/server/storage/FileSecurity";
import { ExamStudioError, projectQuestion } from "./validation";

type Resource = "questions" | "exams";
type Payload = QuestionInput | ExamInput;
type Filters = ListInput & { page: number; limit: number; archived: boolean };
type DraftRow = {
  id: string;
  revision: number;
  archived: boolean;
  updated_at: Date;
  draft: Payload;
  request_hash: string;
  latest_version_id: string | null;
};
type VersionRow = {
  id: string;
  question_id: string;
  source_revision: number;
  created_at: Date;
  payload: QuestionInput;
};

const tables = { questions: "exam_studio_questions", exams: "exam_studio_exams" } as const;

function draftFields(resource: Resource) {
  const version = resource === "questions"
    ? "(SELECT v.id FROM exam_studio_question_versions v WHERE v.owner_id = d.owner_id AND v.question_id = d.id ORDER BY v.source_revision DESC LIMIT 1)"
    : "NULL";
  return `d.id, d.revision, d.archived, d.updated_at, d.draft, d.request_hash, ${version} AS latest_version_id`;
}

function state(row: DraftRow) {
  return { id: row.id, revision: row.revision, archived: row.archived, updatedAt: row.updated_at.toISOString() };
}

function toExam(row: DraftRow): ExamDraft {
  return { ...state(row), draft: row.draft as ExamInput };
}

function toQuestion(row: DraftRow): QuestionDraft {
  return { ...state(row), draft: row.draft as QuestionInput, latestVersionId: row.latest_version_id };
}

function toVersion(row: VersionRow): QuestionVersion {
  return { id: row.id, questionId: row.question_id, sourceRevision: row.source_revision,
    createdAt: row.created_at.toISOString(), question: row.payload };
}

function notFound(): never {
  throw new ExamStudioError("NOT_FOUND", 404);
}

function assertRevision(row: DraftRow, expected: number) {
  if (row.revision !== expected) throw new ExamStudioError("REVISION_CONFLICT", 409, undefined, row.revision);
}

function assertActive(row: DraftRow) {
  if (row.archived) throw new ExamStudioError("ARCHIVED", 409, undefined, row.revision);
}

function assertReplay(matches: boolean) {
  if (!matches) throw new ExamStudioError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey");
}

async function readRow(client: { query: typeof query }, owner: string, resource: Resource, id: string, lock = false) {
  const { rows } = await client.query<DraftRow>(
    `SELECT ${draftFields(resource)} FROM ${tables[resource]} d WHERE d.owner_id = $1 AND d.id = $2${lock ? " FOR UPDATE OF d" : ""}`,
    [owner, id],
  );
  return rows[0] ?? notFound();
}

async function checkFiles(client: PoolClient, owner: string, question: QuestionInput) {
  const ids = new Set(question.assets.map(({ fileId }) => fileId));
  if (question.provenance.fileId) ids.add(question.provenance.fileId);
  if (!ids.size) return;
  for (const id of ids) {
    try {
      validateFileId(id);
    } catch {
      throw new ExamStudioError("INVALID_REFERENCE", 400, id === question.provenance.fileId ? "provenance.fileId" : "assets");
    }
  }
  const { rows } = await client.query<{ id: string; mime_type: string; hash: string }>(
    "SELECT id, mime_type, hash FROM files WHERE user_id = $1 AND id = ANY($2::text[])",
    [owner, [...ids]],
  );
  const files = new Map(rows.map((row) => [row.id, row]));
  if (question.provenance.fileId && !files.has(question.provenance.fileId)) {
    throw new ExamStudioError("INVALID_REFERENCE", 400, "provenance.fileId");
  }
  for (const asset of question.assets) {
    const file = files.get(asset.fileId);
    if (!file || file.hash !== asset.hash || !file.mime_type.startsWith(`${asset.kind}/`)) {
      throw new ExamStudioError("INVALID_REFERENCE", 400, "assets");
    }
  }
}

async function requestRow(client: PoolClient, owner: string, resource: Resource, key: string, hash: string) {
  const row = (await client.query<DraftRow>(
    `SELECT ${draftFields(resource)} FROM ${tables[resource]} d WHERE d.owner_id = $1 AND d.request_key = $2`,
    [owner, key],
  )).rows[0];
  if (row) assertReplay(row.request_hash === hash);
  return row;
}

async function insertRow(client: PoolClient, owner: string, resource: Resource, key: string, hash: string, draft: Payload) {
  if (resource === "questions") await checkFiles(client, owner, draft as QuestionInput);
  const inserted = (await client.query<{ id: string }>(
    `INSERT INTO ${tables[resource]} (id, owner_id, draft, request_key, request_hash) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (owner_id, request_key) DO NOTHING RETURNING id`,
    [randomUUID(), owner, draft, key, hash],
  )).rows[0];
  if (!inserted) {
    const row = await requestRow(client, owner, resource, key, hash);
    if (!row) throw new Error("Idempotency record missing");
    return { row, created: false };
  }
  return { row: await readRow(client, owner, resource, inserted.id), created: true };
}

async function create(owner: string, resource: Resource, key: string, draft: Payload) {
  const hash = secureHash({ operation: "create", draft });
  return transaction(async (client) => {
    const replay = await requestRow(client, owner, resource, key, hash);
    return replay ? { row: replay, created: false } : insertRow(client, owner, resource, key, hash, draft);
  });
}

async function duplicate(owner: string, resource: Resource, id: string, request: DuplicateRequest) {
  const hash = secureHash({ operation: "duplicate", id, expectedRevision: request.expectedRevision });
  return transaction(async (client) => {
    const source = await readRow(client, owner, resource, id, true);
    const replay = await requestRow(client, owner, resource, request.idempotencyKey, hash);
    if (replay) return { row: replay, created: false };
    assertRevision(source, request.expectedRevision);
    const draft = { ...source.draft, title: `${source.draft.title.slice(0, 151)} (cópia)` };
    return insertRow(client, owner, resource, request.idempotencyKey, hash, draft);
  });
}

async function update(owner: string, resource: Resource, id: string, expected: number, draft: Payload | null) {
  return transaction(async (client) => {
    const current = await readRow(client, owner, resource, id, true);
    if (!draft && current.archived && (current.revision === expected || current.revision === expected + 1)) return current;
    assertRevision(current, expected);
    assertActive(current);
    if (draft) {
      if (resource === "questions") await checkFiles(client, owner, draft as QuestionInput);
      await client.query(
        `UPDATE ${tables[resource]} SET draft = $3, revision = revision + 1, updated_at = now() WHERE owner_id = $1 AND id = $2`,
        [owner, id, draft],
      );
    } else {
      await client.query(
        `UPDATE ${tables[resource]} SET archived = true, revision = revision + 1, updated_at = now() WHERE owner_id = $1 AND id = $2`,
        [owner, id],
      );
    }
    return readRow(client, owner, resource, id);
  });
}

async function list(owner: string, resource: Resource, input: Filters) {
  const questions = resource === "questions";
  const conditions = questions ? `AND ($6::text IS NULL OR lower(d.draft->>'discipline') = lower($6))
    AND ($7::text IS NULL OR d.draft->'topics' ? $7)
    AND ($8::text IS NULL OR d.draft->'tags' ? $8)
    AND ($9::text IS NULL OR d.draft->>'kind' = $9)
    AND ($10::text IS NULL OR d.draft->>'difficulty' = $10)
    AND ($11::text IS NULL OR d.draft->>'style' = $11)` : "";
  const values = [owner, input.archived, input.search ?? "", input.limit + 1, (input.page - 1) * input.limit];
  if (questions) values.push(input.discipline ?? "", input.topic ?? "", input.tag ?? "", input.kind ?? "", input.difficulty ?? "", input.style ?? "");
  return (await query<DraftRow>(
    `SELECT ${draftFields(resource)} FROM ${tables[resource]} d
     WHERE d.owner_id = $1 AND d.archived = $2 AND strpos(lower(d.draft->>'title'), lower($3)) > 0
     ${conditions} ORDER BY d.updated_at DESC, d.id DESC LIMIT $4 OFFSET $5`,
    values.map((value, index) => index >= 5 && value === "" ? null : value),
  )).rows;
}

function page<T>(rows: DraftRow[], input: Filters, map: (row: DraftRow) => T): Page<T> {
  return { items: rows.slice(0, input.limit).map(map), page: input.page, limit: input.limit, hasMore: rows.length > input.limit };
}

export const ExamStudioStore = {
  async listQuestions(owner: string, input: Filters): Promise<Page<QuestionSummary>> {
    return page(await list(owner, "questions", input), input, (row) => {
      const { title, discipline, topics, tags, kind, difficulty, style, maxUnits } = row.draft as QuestionInput;
      return { ...state(row), title, discipline, topics, tags, kind, difficulty, style, maxUnits, latestVersionId: row.latest_version_id };
    });
  },

  async listExams(owner: string, input: Filters): Promise<Page<ExamSummary>> {
    return page(await list(owner, "exams", input), input, (row) => {
      const { title, items } = row.draft as ExamInput;
      return { ...state(row), title, itemCount: items.length };
    });
  },

  async question(owner: string, id: string) {
    return toQuestion(await readRow({ query }, owner, "questions", id));
  },

  async exam(owner: string, id: string) {
    return toExam(await readRow({ query }, owner, "exams", id));
  },

  async createQuestion(owner: string, key: string, draft: QuestionInput) {
    const { row, created } = await create(owner, "questions", key, draft);
    return { data: toQuestion(row), created };
  },

  async createExam(owner: string, key: string, draft: ExamInput) {
    const { row, created } = await create(owner, "exams", key, draft);
    return { data: toExam(row), created };
  },

  async saveQuestion(owner: string, id: string, expected: number, draft: QuestionInput | null) {
    return toQuestion(await update(owner, "questions", id, expected, draft));
  },

  async saveExam(owner: string, id: string, expected: number, draft: ExamInput | null) {
    return toExam(await update(owner, "exams", id, expected, draft));
  },

  async duplicateQuestion(owner: string, id: string, request: DuplicateRequest) {
    const { row, created } = await duplicate(owner, "questions", id, request);
    return { data: toQuestion(row), created };
  },

  async duplicateExam(owner: string, id: string, request: DuplicateRequest) {
    const { row, created } = await duplicate(owner, "exams", id, request);
    return { data: toExam(row), created };
  },

  async approveQuestion(owner: string, id: string, request: DuplicateRequest) {
    return transaction(async (client) => {
      const row = await readRow(client, owner, "questions", id, true);
      const replay = (await client.query<VersionRow>(
        "SELECT * FROM exam_studio_question_versions WHERE owner_id = $1 AND question_id = $2 AND request_key = $3",
        [owner, id, request.idempotencyKey],
      )).rows[0];
      if (replay) {
        assertReplay(replay.source_revision === request.expectedRevision);
        return { data: toVersion(replay), created: false };
      }
      assertRevision(row, request.expectedRevision);
      assertActive(row);
      await checkFiles(client, owner, row.draft as QuestionInput);
      const version = (await client.query<VersionRow>(
        `INSERT INTO exam_studio_question_versions (id, owner_id, question_id, source_revision, request_key, payload)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (owner_id, question_id, source_revision) DO NOTHING RETURNING *`,
        [randomUUID(), owner, id, row.revision, request.idempotencyKey, row.draft],
      )).rows[0];
      if (!version) throw new ExamStudioError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey");
      return { data: toVersion(version), created: true };
    });
  },

  async questionVersion(owner: string, id: string, versionId: string) {
    const version = (await query<VersionRow>(
      "SELECT * FROM exam_studio_question_versions WHERE owner_id = $1 AND question_id = $2 AND id = $3",
      [owner, id, versionId],
    )).rows[0];
    return toVersion(version ?? notFound());
  },

  async preview(owner: string, id: string): Promise<ExamPreview> {
    const { draft } = await this.exam(owner, id);
    const versions = (await query<VersionRow>(
      "SELECT id, payload FROM exam_studio_question_versions WHERE owner_id = $1 AND id = ANY($2::uuid[])",
      [owner, draft.items.map(({ questionVersionId }) => questionVersionId)],
    )).rows;
    const byId = new Map(versions.map((row) => [row.id, row.payload]));
    return {
      title: draft.title,
      instructions: draft.instructions,
      items: draft.items.map(({ id, maxUnits, questionVersionId }) => {
        const payload = byId.get(questionVersionId);
        if (!payload) throw new ExamStudioError("INVALID_REFERENCE", 400, "items.questionVersionId");
        return { id, maxUnits, question: projectQuestion(payload) };
      }),
    };
  },
};
