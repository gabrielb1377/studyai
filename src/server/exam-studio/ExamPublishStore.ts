import "server-only";

import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { QuestionInput } from "@/features/exam-studio/authoring";
import type { AssetRef, ExamInput, ExamStudioId } from "@/features/exam-studio/contracts";
import type {
  ExamChangeSummary,
  ExamExportFormat,
  ExamExportMode,
  ExamPublicationReadiness,
  ExamVersionDiff,
  PublishedExamItemSnapshot,
  PublishedExamVersionDetail,
  PublishedExamVersionSummary,
  PublishExamRequest,
  RetainedAssetStatus,
} from "@/features/exam-studio/publish/contracts";
import {
  computeExamVersionDiff,
  evaluatePublicationChecklist,
  type DiffSnapshot,
} from "@/features/exam-studio/publish/diff";
import {
  analyzeExportLimitations,
  EMBEDDABLE_IMAGE_MIMES,
  exportPublishedExam,
  MAX_EMBEDDED_IMAGE_BYTES,
  MAX_TOTAL_EMBEDDED_IMAGE_BYTES,
  type ResolvedExportAsset,
} from "@/features/exam-studio/publish/exporter";
import { CloudDatabase } from "@/server/cloud/CloudDatabase";
import { query, transaction } from "@/server/database/Postgres";
import { secureHash } from "@/server/security/Crypto";
import { ExamStudioError, projectQuestion } from "./validation";

type ExamRow = {
  id: string;
  revision: number;
  archived: boolean;
  updated_at: Date;
  draft: ExamInput;
};

type PublishedMeta = {
  versionNumber: number;
  releaseNotes: string;
  contentHash: string;
  totalUnits: number;
  questionCount: number;
  previousVersionId: string | null;
  changeSummary: ExamChangeSummary | null;
  mediaAssets: Array<AssetRef & { questionVersionId: string; questionTitle: string }>;
};

type ExamVersionPayload = ExamInput & {
  publication?: PublishedMeta;
};

type ExamVersionRow = {
  id: string;
  exam_id: string;
  source_revision: number;
  request_key: string;
  payload: ExamVersionPayload;
  created_at: Date;
};

type QuestionVersionRow = {
  id: string;
  payload: QuestionInput;
};

type FileRow = {
  id: string;
  mime_type: string;
  hash: string;
};

function notFound(): never {
  throw new ExamStudioError("NOT_FOUND", 404);
}

async function readExam(
  client: { query: typeof query },
  owner: string,
  examId: string,
  lock = false,
): Promise<ExamRow> {
  const { rows } = await client.query<ExamRow>(
    `SELECT id, revision, archived, updated_at, draft
     FROM exam_studio_exams
     WHERE owner_id = $1 AND id = $2${lock ? " FOR UPDATE" : ""}`,
    [owner, examId],
  );
  return rows[0] ?? notFound();
}

async function loadQuestionVersions(
  client: { query: typeof query },
  owner: string,
  versionIds: readonly string[],
): Promise<Map<string, QuestionInput>> {
  const unique = [...new Set(versionIds)];
  if (unique.length === 0) return new Map();
  const { rows } = await client.query<QuestionVersionRow>(
    "SELECT id, payload FROM exam_studio_question_versions WHERE owner_id = $1 AND id = ANY($2::uuid[])",
    [owner, unique],
  );
  return new Map(rows.map((row) => [row.id, row.payload]));
}

async function listVersionRows(
  client: { query: typeof query },
  owner: string,
  examId: string,
): Promise<ExamVersionRow[]> {
  const { rows } = await client.query<ExamVersionRow>(
    `SELECT id, exam_id, source_revision, request_key, payload, created_at
     FROM exam_studio_exam_versions
     WHERE owner_id = $1 AND exam_id = $2
     ORDER BY created_at DESC, source_revision DESC, id DESC`,
    [owner, examId],
  );
  return rows;
}

async function resolveMediaStatuses(
  client: { query: typeof query },
  owner: string,
  items: ExamInput["items"],
  questionsById: Map<string, QuestionInput>,
  lockFiles = false,
): Promise<RetainedAssetStatus[]> {
  const collected: Array<AssetRef & { questionVersionId: string; questionTitle: string }> = [];
  const seen = new Set<string>();
  for (const item of items) {
    const q = questionsById.get(item.questionVersionId);
    if (!q) continue;
    for (const asset of q.assets) {
      const key = `${asset.fileId}:${asset.hash}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push({ ...asset, questionVersionId: item.questionVersionId, questionTitle: q.title });
    }
  }
  if (collected.length === 0) return [];

  const fileIds = [...new Set(collected.map((a) => a.fileId))];
  const [filesRes, retainedRes] = await Promise.all([
    client.query<FileRow>(
      `SELECT id, mime_type, hash FROM files WHERE user_id = $1 AND id = ANY($2::text[])${lockFiles ? " FOR SHARE" : ""}`,
      [owner, fileIds],
    ),
    client.query<{ file_id: string }>(
      "SELECT DISTINCT file_id FROM exam_studio_published_assets WHERE owner_id = $1 AND file_id = ANY($2::text[])",
      [owner, fileIds],
    ),
  ]);
  const filesById = new Map(filesRes.rows.map((row) => [row.id, row]));
  const retainedSet = new Set(retainedRes.rows.map((row) => row.file_id));

  return collected.map((asset) => {
    const file = filesById.get(asset.fileId);
    let available = true;
    let issue: string | undefined;
    if (!file) {
      available = false;
      issue = "Arquivo removido ou ausente da conta";
    } else if (file.hash !== asset.hash) {
      available = false;
      issue = "Hash SHA-256 divergente da versão aprovada";
    } else if (!file.mime_type.startsWith(`${asset.kind}/`)) {
      available = false;
      issue = "Tipo MIME incompatível com o anexo";
    }
    return {
      ...asset,
      available,
      retainedByPublishedVersion: retainedSet.has(asset.fileId),
      ...(file ? { mimeType: file.mime_type } : {}),
      ...(issue ? { issue } : {}),
    };
  });
}

function collectQuestionTexts(items: ExamInput["items"], questionsById: Map<string, QuestionInput>): string[] {
  const texts: string[] = [];
  for (const item of items) {
    const q = questionsById.get(item.questionVersionId);
    if (!q) continue;
    texts.push(q.title, q.prompt);
    if (q.correction.justification?.prompt) texts.push(q.correction.justification.prompt);
    for (const a of q.assets) texts.push(a.alternative);
    if ("options" in q.fields) q.fields.options.forEach((o) => texts.push(o.text));
    if ("left" in q.fields) {
      q.fields.left.forEach((l) => texts.push(l.text));
      q.fields.right.forEach((r) => texts.push(r.text));
    }
    if ("entries" in q.fields) q.fields.entries.forEach((e) => texts.push(e.text));
    if ("blanks" in q.fields) q.fields.blanks.forEach((b) => texts.push(b.text));
    if ("unit" in q.fields && q.fields.unit) texts.push(q.fields.unit);
    if ("hint" in q.fields && q.fields.hint) texts.push(q.fields.hint);
  }
  return texts;
}

function buildDiffSnapshot(
  label: string,
  exam: ExamInput,
  questionsById: Map<string, QuestionInput>,
): DiffSnapshot {
  return {
    label,
    title: exam.title,
    instructions: exam.instructions,
    items: exam.items.map((item) => {
      const q = questionsById.get(item.questionVersionId);
      return {
        id: item.id,
        questionVersionId: item.questionVersionId,
        maxUnits: item.maxUnits,
        title: q?.title ?? `Versão ${item.questionVersionId.slice(0, 8)}`,
        kind: q?.kind ?? "single_choice",
        assets: q?.assets ?? [],
      };
    }),
  };
}

function toSummary(row: ExamVersionRow, fallbackNumber: number): PublishedExamVersionSummary {
  const pub = row.payload.publication;
  const totalUnits = pub?.totalUnits ?? row.payload.items.reduce((sum, item) => sum + item.maxUnits, 0);
  const questionCount = pub?.questionCount ?? row.payload.items.length;
  return {
    id: row.id,
    examId: row.exam_id,
    versionNumber: pub?.versionNumber ?? fallbackNumber,
    sourceRevision: row.source_revision,
    createdAt: row.created_at.toISOString(),
    title: row.payload.title,
    releaseNotes: pub?.releaseNotes ?? "",
    contentHash: pub?.contentHash ?? secureHash(row.payload),
    totalUnits,
    questionCount,
    mediaCount: pub?.mediaAssets?.length ?? 0,
    previousVersionId: pub?.previousVersionId ?? null,
    changeSummary: pub?.changeSummary ?? null,
  };
}

async function toDetail(
  client: { query: typeof query },
  owner: string,
  row: ExamVersionRow,
  fallbackNumber: number,
  includeAuthorData: boolean,
): Promise<PublishedExamVersionDetail> {
  const questionsById = await loadQuestionVersions(
    client,
    owner,
    row.payload.items.map((i) => i.questionVersionId),
  );
  const mediaAssets = await resolveMediaStatuses(client, owner, row.payload.items, questionsById);
  const items: PublishedExamItemSnapshot[] = row.payload.items.map((item) => {
    const q = questionsById.get(item.questionVersionId);
    if (!q) throw new ExamStudioError("INVALID_REFERENCE", 400, "items.questionVersionId");
    return {
      id: item.id,
      questionVersionId: item.questionVersionId,
      maxUnits: item.maxUnits,
      question: projectQuestion(q),
      ...(includeAuthorData ? { authorQuestion: q } : {}),
    };
  });
  const exportWarnings = analyzeExportLimitations({
    title: row.payload.title,
    instructions: row.payload.instructions,
    texts: collectQuestionTexts(row.payload.items, questionsById),
    mediaAssets,
  });
  return {
    ...toSummary(row, fallbackNumber),
    instructions: row.payload.instructions,
    items,
    mediaAssets,
    exportWarnings,
  };
}

export const ExamPublishStore = {
  async readiness(owner: string, examId: ExamStudioId): Promise<ExamPublicationReadiness> {
    const exam = await readExam({ query }, owner, examId);
    const versionRows = await listVersionRows({ query }, owner, examId);
    const latestRow = versionRows[0] ?? null;

    const allQuestionVersionIds = [
      ...exam.draft.items.map((item) => item.questionVersionId),
      ...(latestRow?.payload.items.map((item) => item.questionVersionId) ?? []),
    ];
    const questionsById = await loadQuestionVersions({ query }, owner, allQuestionVersionIds);
    const mediaAssets = await resolveMediaStatuses({ query }, owner, exam.draft.items, questionsById);
    const alreadyPublishedCurrentRevision = versionRows.some((row) => row.source_revision === exam.revision);

    const evaluation = evaluatePublicationChecklist({
      archived: exam.archived,
      draft: exam.draft,
      resolvedQuestions: questionsById,
      mediaAssets,
      alreadyPublishedCurrentRevision,
    });

    const versions = versionRows.map((row, idx) => toSummary(row, versionRows.length - idx));
    const latestSummary = versions[0] ?? null;

    const baseSnapshot = latestRow && latestSummary
      ? buildDiffSnapshot(`Versão ${latestSummary.versionNumber} (rev. ${latestSummary.sourceRevision})`, latestRow.payload, questionsById)
      : null;
    const targetSnapshot = buildDiffSnapshot(`Rascunho atual (rev. ${exam.revision})`, exam.draft, questionsById);
    const diffFromLatest = computeExamVersionDiff(baseSnapshot, targetSnapshot);

    const exportWarnings = analyzeExportLimitations({
      title: exam.draft.title,
      instructions: exam.draft.instructions,
      texts: collectQuestionTexts(exam.draft.items, questionsById),
      mediaAssets,
    });

    return {
      examId: exam.id,
      revision: exam.revision,
      archived: exam.archived,
      ready: evaluation.ready,
      blockingCount: evaluation.blockingCount,
      warningCount: evaluation.warningCount,
      checks: evaluation.checks,
      totalUnits: exam.draft.items.reduce((sum, item) => sum + item.maxUnits, 0),
      questionCount: exam.draft.items.length,
      mediaAssets,
      exportWarnings,
      latestVersionId: latestSummary?.id ?? null,
      latestVersionNumber: latestSummary?.versionNumber ?? 0,
      alreadyPublishedCurrentRevision,
      diffFromLatest,
      versions,
    };
  },

  async listVersions(owner: string, examId: ExamStudioId): Promise<PublishedExamVersionSummary[]> {
    await readExam({ query }, owner, examId);
    const rows = await listVersionRows({ query }, owner, examId);
    return rows.map((row, idx) => toSummary(row, rows.length - idx));
  },

  async versionDetail(
    owner: string,
    examId: ExamStudioId,
    versionId: ExamStudioId,
    compareTo?: string,
  ): Promise<{ version: PublishedExamVersionDetail; diff?: ExamVersionDiff }> {
    const exam = await readExam({ query }, owner, examId);
    const rows = await listVersionRows({ query }, owner, examId);
    const index = rows.findIndex((row) => row.id === versionId);
    if (index < 0) notFound();
    const row = rows[index];
    const versionNumber = rows.length - index;
    const version = await toDetail({ query }, owner, row, versionNumber, true);

    if (!compareTo) return { version };

    let targetInput: ExamInput;
    let targetLabel: string;
    if (compareTo === "draft") {
      targetInput = exam.draft;
      targetLabel = `Rascunho atual (rev. ${exam.revision})`;
    } else {
      const targetIndex = rows.findIndex((r) => r.id === compareTo);
      if (targetIndex < 0) notFound();
      const targetRow = rows[targetIndex];
      const targetNum = targetRow.payload.publication?.versionNumber ?? (rows.length - targetIndex);
      targetInput = targetRow.payload;
      targetLabel = `Versão ${targetNum} (rev. ${targetRow.source_revision})`;
    }

    const qMap = await loadQuestionVersions({ query }, owner, [
      ...row.payload.items.map((i) => i.questionVersionId),
      ...targetInput.items.map((i) => i.questionVersionId),
    ]);
    const diff = computeExamVersionDiff(
      buildDiffSnapshot(`Versão ${version.versionNumber} (rev. ${version.sourceRevision})`, row.payload, qMap),
      buildDiffSnapshot(targetLabel, targetInput, qMap),
    );
    return { version, diff };
  },

  async publishExam(
    owner: string,
    examId: ExamStudioId,
    request: PublishExamRequest,
  ): Promise<{ data: PublishedExamVersionDetail; created: boolean }> {
    const releaseNotes = (request.releaseNotes ?? "").trim().slice(0, 1000);
    return transaction(async (client: PoolClient) => {
      const exam = await readExam(client, owner, examId, true);

      const replayRow = (await client.query<ExamVersionRow>(
        `SELECT id, exam_id, source_revision, request_key, payload, created_at
         FROM exam_studio_exam_versions
         WHERE owner_id = $1 AND exam_id = $2 AND request_key = $3`,
        [owner, examId, request.idempotencyKey],
      )).rows[0];

      if (replayRow) {
        const sameRevision = replayRow.source_revision === request.expectedRevision;
        const sameNotes = (replayRow.payload.publication?.releaseNotes ?? "") === releaseNotes;
        if (!sameRevision || !sameNotes) {
          throw new ExamStudioError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey");
        }
        const detail = await toDetail(client, owner, replayRow, replayRow.payload.publication?.versionNumber ?? 1, true);
        return { data: detail, created: false };
      }

      if (exam.revision !== request.expectedRevision) {
        throw new ExamStudioError("REVISION_CONFLICT", 409, "expectedRevision", exam.revision);
      }
      if (exam.archived) {
        throw new ExamStudioError("ARCHIVED", 409, undefined, exam.revision);
      }
      if (request.approved !== true) {
        throw new ExamStudioError("INVALID_INPUT", 400, "approved");
      }

      const existingRows = await listVersionRows(client, owner, examId);
      const alreadyPublished = existingRows.some((row) => row.source_revision === exam.revision);
      if (alreadyPublished) {
        throw new ExamStudioError("IDEMPOTENCY_CONFLICT", 409, "expectedRevision", exam.revision);
      }

      const latestRow = existingRows[0] ?? null;
      const allQuestionIds = [
        ...exam.draft.items.map((item) => item.questionVersionId),
        ...(latestRow?.payload.items.map((item) => item.questionVersionId) ?? []),
      ];
      const questionsById = await loadQuestionVersions(client, owner, allQuestionIds);
      // Bloqueia linhas de `files` em FOR SHARE na transação para serializar contra DELETE/PUT concorrente.
      const mediaAssets = await resolveMediaStatuses(client, owner, exam.draft.items, questionsById, true);

      const checklist = evaluatePublicationChecklist({
        archived: exam.archived,
        draft: exam.draft,
        resolvedQuestions: questionsById,
        mediaAssets,
        alreadyPublishedCurrentRevision: false,
      });
      if (!checklist.ready) {
        const firstBlocker = checklist.checks.find((c) => c.blocking);
        throw new ExamStudioError("PUBLISH_BLOCKED", 400, firstBlocker?.id ?? "checklist");
      }

      const nextVersionNumber = existingRows.reduce(
        (max, row, idx) => Math.max(max, row.payload.publication?.versionNumber ?? (existingRows.length - idx)),
        0,
      ) + 1;

      const baseSnapshot = latestRow
        ? buildDiffSnapshot(
            `Versão ${latestRow.payload.publication?.versionNumber ?? existingRows.length}`,
            latestRow.payload,
            questionsById,
          )
        : null;
      const targetSnapshot = buildDiffSnapshot(`Versão ${nextVersionNumber} (rev. ${exam.revision})`, exam.draft, questionsById);
      const diff = computeExamVersionDiff(baseSnapshot, targetSnapshot);

      const totalUnits = exam.draft.items.reduce((sum, item) => sum + item.maxUnits, 0);
      const pinnedMedia = mediaAssets.map(({ fileId, hash, kind, alternative, questionVersionId, questionTitle }) => ({
        fileId,
        hash,
        kind,
        alternative,
        questionVersionId,
        questionTitle,
      }));
      const contentHash = secureHash({
        title: exam.draft.title,
        instructions: exam.draft.instructions,
        items: exam.draft.items,
        questions: exam.draft.items.map((i) => ({
          questionVersionId: i.questionVersionId,
          question: questionsById.get(i.questionVersionId),
        })),
        media: pinnedMedia,
      });

      const payload: ExamVersionPayload = {
        title: exam.draft.title,
        instructions: exam.draft.instructions,
        items: exam.draft.items,
        publication: {
          versionNumber: nextVersionNumber,
          releaseNotes,
          contentHash,
          totalUnits,
          questionCount: exam.draft.items.length,
          previousVersionId: latestRow?.id ?? null,
          changeSummary: diff.summary,
          mediaAssets: pinnedMedia,
        },
      };

      const inserted = (await client.query<ExamVersionRow>(
        `INSERT INTO exam_studio_exam_versions (id, owner_id, exam_id, source_revision, request_key, payload)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (owner_id, exam_id, source_revision) DO NOTHING
         RETURNING id, exam_id, source_revision, request_key, payload, created_at`,
        [randomUUID(), owner, examId, exam.revision, request.idempotencyKey, payload],
      )).rows[0];

      if (!inserted) {
        throw new ExamStudioError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey");
      }

      for (const asset of pinnedMedia) {
        await client.query(
          `INSERT INTO exam_studio_published_assets (exam_version_id, owner_id, file_id, asset_hash, mime_kind)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (exam_version_id, file_id) DO NOTHING`,
          [inserted.id, owner, asset.fileId, asset.hash, asset.kind],
        );
      }

      const detail = await toDetail(client, owner, inserted, nextVersionNumber, true);
      return { data: detail, created: true };
    });
  },

  async exportVersion(
    owner: string,
    examId: ExamStudioId,
    versionId: ExamStudioId,
    format: ExamExportFormat,
    mode: ExamExportMode,
  ) {
    await readExam({ query }, owner, examId);
    const rows = await listVersionRows({ query }, owner, examId);
    const index = rows.findIndex((row) => row.id === versionId);
    if (index < 0) notFound();
    const row = rows[index];
    const versionNumber = rows.length - index;
    // Em modo student, nunca carrega authorQuestion na projeção do exportador.
    const detail = await toDetail({ query }, owner, row, versionNumber, mode === "answer_key");
    const resolvedAssets = new Map<string, ResolvedExportAsset>();
    if (format === "pdf" || format === "html") {
      let totalLoadedBytes = 0;
      for (const asset of detail.mediaAssets) {
        if (!asset.available || asset.kind !== "image") continue;
        if (!asset.mimeType || !EMBEDDABLE_IMAGE_MIMES.has(asset.mimeType.toLowerCase())) continue;
        const key = `${asset.fileId}:${asset.hash}`;
        if (resolvedAssets.has(key)) continue;
        try {
          const file = await CloudDatabase.file(owner, asset.fileId);
          if (!file || file.hash !== asset.hash || !EMBEDDABLE_IMAGE_MIMES.has(file.mimeType.toLowerCase())) continue;
          if (file.content.byteLength > MAX_EMBEDDED_IMAGE_BYTES) continue;
          if (totalLoadedBytes + file.content.byteLength > MAX_TOTAL_EMBEDDED_IMAGE_BYTES) continue;
          totalLoadedBytes += file.content.byteLength;
          resolvedAssets.set(key, {
            fileId: file.id,
            hash: file.hash,
            mimeType: file.mimeType,
            bytes: new Uint8Array(file.content),
          });
        } catch {
          // Falha de leitura do armazenamento não interrompe a exportação; gera aviso explícito no documento.
        }
      }
    }
    return exportPublishedExam(detail, format, mode, resolvedAssets);
  },
};
