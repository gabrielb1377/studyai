import "server-only";

import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { ExamInput, Page } from "@/features/exam-studio/contracts";
import {
  buildInviteCodeHint,
  canTransitionApplicationStatus,
  computeInviteStatus,
  EXAM_APPLICATION_CONTRACT_VERSION,
  normalizeInviteCode,
  projectParticipantApplicationView,
  type ApplicationInviteKind,
  type CreateApplicationInviteRequest,
  type CreateApplicationInviteResponse,
  type CreateExamApplicationRequest,
  type ExamApplicationCounts,
  type ExamApplicationDetailResponse,
  type ExamApplicationErrorCode,
  type ExamApplicationInvite,
  type ExamApplicationOrganizerDetail,
  type ExamApplicationParticipant,
  type ExamApplicationStatus,
  type ExamApplicationSummary,
  type LateEntryPolicy,
  type ParticipantApplicationView,
  type ParticipantStatus,
  type ReconnectPolicy,
  type RespondApplicationInviteRequest,
  type RespondApplicationInviteResponse,
  type ScoreVisibility,
  type AnswerKeyVisibility,
  type UpdateExamApplicationRequest,
} from "@/features/exam-studio/applications/contracts";
import { query, transaction } from "@/server/database/Postgres";
import { hashToken, secureHash } from "@/server/security/Crypto";

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const MAX_INVITE_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

export class ExamApplicationError extends Error {
  constructor(
    readonly code: ExamApplicationErrorCode,
    readonly status: number,
    readonly field?: string,
    readonly currentRevision?: number,
  ) {
    super(code);
  }
}

type ExamVersionPayload = ExamInput & {
  publication?: {
    versionNumber?: number;
    totalUnits?: number;
    questionCount?: number;
  };
};

type ApplicationRow = {
  id: string;
  owner_id: string;
  exam_id: string;
  exam_version_id: string;
  name: string;
  instructions: string;
  status: ExamApplicationStatus;
  opens_at: Date | null;
  closes_at: Date | null;
  duration_minutes: number | null;
  max_attempts: number;
  late_entry_policy: LateEntryPolicy;
  reconnect_policy: ReconnectPolicy;
  reconnect_grace_seconds: number;
  score_visibility: ScoreVisibility;
  answer_key_visibility: AnswerKeyVisibility;
  revision: number;
  request_key: string;
  request_hash: string;
  created_at: Date;
  updated_at: Date;
  opened_at: Date | null;
  closed_at: Date | null;
  archived_at: Date | null;
  version_payload: ExamVersionPayload;
  version_number_fallback: number;
};

type InviteRow = {
  id: string;
  application_id: string;
  owner_id: string;
  kind: ApplicationInviteKind;
  label: string;
  target_email: string | null;
  code_hash: string;
  code_hint: string;
  max_uses: number;
  used_count: number;
  expires_at: Date;
  revoked_at: Date | null;
  request_key: string;
  request_hash: string;
  created_at: Date;
};

type ParticipantRow = {
  id: string;
  application_id: string;
  user_id: string;
  invite_id: string | null;
  role: "participant";
  status: ParticipantStatus;
  accepted_at: Date | null;
  declined_at: Date | null;
  revoked_at: Date | null;
  request_key: string;
  request_hash: string;
  updated_at: Date;
  user_email: string;
  profile_name: string | null;
};

type CountRow = {
  application_id: string;
  accepted_participants: string;
  declined_participants: string;
  revoked_participants: string;
  active_invites: string;
  total_invites: string;
};

type Queryable = { query: typeof query };

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function generateHighEntropyInviteCode(): string {
  // 16 bytes = 128 bits of CSPRNG entropy encoded into 26 Crockford Base32 chars.
  const bytes = randomBytes(16);
  let bits = 0;
  let value = 0;
  let chars = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      chars += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    chars += CROCKFORD[(value << (5 - bits)) & 31];
  }
  const groups = chars.match(/.{1,4}/g) ?? [chars];
  return `EX2-${groups.join("-")}`;
}

function hashInviteCode(code: string): string {
  return hashToken(`ex2a-invite:${normalizeInviteCode(code)}`);
}

function versionMetadata(payload: ExamVersionPayload, fallbackNumber: number) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  const totalUnits =
    typeof payload.publication?.totalUnits === "number"
      ? payload.publication.totalUnits
      : items.reduce((sum, item) => sum + (Number.isFinite(item.maxUnits) ? item.maxUnits : 0), 0);
  const questionCount =
    typeof payload.publication?.questionCount === "number"
      ? payload.publication.questionCount
      : items.length;
  const versionNumber =
    typeof payload.publication?.versionNumber === "number"
      ? payload.publication.versionNumber
      : Math.max(1, fallbackNumber);
  return {
    examTitle: typeof payload.title === "string" && payload.title.trim() ? payload.title.trim() : "Prova publicada",
    examVersionNumber: versionNumber,
    questionCount,
    totalUnits,
  };
}

function emptyCounts(): ExamApplicationCounts {
  return {
    acceptedParticipants: 0,
    declinedParticipants: 0,
    revokedParticipants: 0,
    activeInvites: 0,
    totalInvites: 0,
  };
}

function toSummary(row: ApplicationRow, counts: ExamApplicationCounts): ExamApplicationSummary {
  const meta = versionMetadata(row.version_payload, row.version_number_fallback);
  return {
    contractVersion: EXAM_APPLICATION_CONTRACT_VERSION,
    id: row.id,
    examId: row.exam_id,
    examVersionId: row.exam_version_id,
    examTitle: meta.examTitle,
    examVersionNumber: meta.examVersionNumber,
    questionCount: meta.questionCount,
    totalUnits: meta.totalUnits,
    name: row.name,
    instructions: row.instructions,
    status: row.status,
    schedule: {
      opensAt: iso(row.opens_at),
      closesAt: iso(row.closes_at),
    },
    policy: {
      durationMinutes: row.duration_minutes,
      maxAttempts: row.max_attempts,
      lateEntryPolicy: row.late_entry_policy,
      reconnectPolicy: row.reconnect_policy,
      reconnectGraceSeconds: row.reconnect_grace_seconds,
    },
    resultRelease: {
      scoreVisibility: row.score_visibility,
      answerKeyVisibility: row.answer_key_visibility,
    },
    revision: row.revision,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
    openedAt: iso(row.opened_at),
    closedAt: iso(row.closed_at),
    archivedAt: iso(row.archived_at),
    counts,
  };
}

function toInvite(row: InviteRow, nowMs = Date.now()): ExamApplicationInvite {
  const expiresAt = iso(row.expires_at)!;
  const revokedAt = iso(row.revoked_at);
  return {
    id: row.id,
    applicationId: row.application_id,
    kind: row.kind,
    label: row.label,
    targetEmail: row.target_email,
    codeHint: row.code_hint,
    status: computeInviteStatus({ revokedAt, expiresAt, usedCount: row.used_count, maxUses: row.max_uses }, nowMs),
    maxUses: row.max_uses,
    usedCount: row.used_count,
    expiresAt,
    revokedAt,
    createdAt: iso(row.created_at)!,
  };
}

function toParticipant(row: ParticipantRow): ExamApplicationParticipant {
  const email = row.user_email || "";
  const fallbackName = email.includes("@") ? email.split("@")[0] : "Participante";
  const displayName = row.profile_name?.trim() || fallbackName || "Participante";
  return {
    id: row.id,
    applicationId: row.application_id,
    userId: row.user_id,
    role: "participant",
    status: row.status,
    inviteId: row.invite_id,
    displayName,
    email,
    acceptedAt: iso(row.accepted_at),
    declinedAt: iso(row.declined_at),
    revokedAt: iso(row.revoked_at),
    updatedAt: iso(row.updated_at)!,
  };
}

const APPLICATION_SELECT = `
  SELECT
    a.id, a.owner_id, a.exam_id, a.exam_version_id, a.name, a.instructions, a.status,
    a.opens_at, a.closes_at, a.duration_minutes, a.max_attempts,
    a.late_entry_policy, a.reconnect_policy, a.reconnect_grace_seconds,
    a.score_visibility, a.answer_key_visibility, a.revision,
    a.request_key, a.request_hash, a.created_at, a.updated_at,
    a.opened_at, a.closed_at, a.archived_at,
    v.payload AS version_payload,
    v.source_revision AS version_number_fallback
  FROM exam_studio_applications AS a
  JOIN exam_studio_exam_versions AS v
    ON v.id = a.exam_version_id AND v.owner_id = a.owner_id
`;

async function loadCounts(client: Queryable, applicationIds: readonly string[]): Promise<Map<string, ExamApplicationCounts>> {
  const map = new Map<string, ExamApplicationCounts>();
  if (applicationIds.length === 0) return map;
  const { rows } = await client.query<CountRow>(
    `SELECT
       a.id AS application_id,
       COALESCE((SELECT COUNT(*) FROM exam_studio_application_participants p WHERE p.application_id = a.id AND p.status = 'accepted'), 0)::text AS accepted_participants,
       COALESCE((SELECT COUNT(*) FROM exam_studio_application_participants p WHERE p.application_id = a.id AND p.status = 'declined'), 0)::text AS declined_participants,
       COALESCE((SELECT COUNT(*) FROM exam_studio_application_participants p WHERE p.application_id = a.id AND p.status = 'revoked'), 0)::text AS revoked_participants,
       COALESCE((SELECT COUNT(*) FROM exam_studio_application_invites i WHERE i.application_id = a.id AND i.revoked_at IS NULL AND i.expires_at > NOW() AND i.used_count < i.max_uses), 0)::text AS active_invites,
       COALESCE((SELECT COUNT(*) FROM exam_studio_application_invites i WHERE i.application_id = a.id), 0)::text AS total_invites
     FROM exam_studio_applications a
     WHERE a.id = ANY($1::uuid[])`,
    [applicationIds],
  );
  for (const row of rows) {
    map.set(row.application_id, {
      acceptedParticipants: Number(row.accepted_participants),
      declinedParticipants: Number(row.declined_participants),
      revokedParticipants: Number(row.revoked_participants),
      activeInvites: Number(row.active_invites),
      totalInvites: Number(row.total_invites),
    });
  }
  return map;
}

async function readApplicationById(client: Queryable, applicationId: string): Promise<ApplicationRow | null> {
  const { rows } = await client.query<ApplicationRow>(`${APPLICATION_SELECT} WHERE a.id = $1`, [applicationId]);
  return rows[0] ?? null;
}

async function listInvitesInternal(client: Queryable, applicationId: string): Promise<ExamApplicationInvite[]> {
  const { rows } = await client.query<InviteRow>(
    `SELECT id, application_id, owner_id, kind, label, target_email, code_hash, code_hint,
            max_uses, used_count, expires_at, revoked_at, request_key, request_hash, created_at
     FROM exam_studio_application_invites
     WHERE application_id = $1
     ORDER BY created_at DESC, id DESC`,
    [applicationId],
  );
  const nowMs = Date.now();
  return rows.map((row) => toInvite(row, nowMs));
}

async function listParticipantsInternal(client: Queryable, applicationId: string): Promise<ExamApplicationParticipant[]> {
  const { rows } = await client.query<ParticipantRow>(
    `SELECT
       p.id, p.application_id, p.user_id, p.invite_id, p.role, p.status,
       p.accepted_at, p.declined_at, p.revoked_at, p.request_key, p.request_hash, p.updated_at,
       u.email AS user_email,
       pr.name AS profile_name
     FROM exam_studio_application_participants AS p
     JOIN users AS u ON u.id = p.user_id
     LEFT JOIN user_profiles AS pr ON pr.user_id = p.user_id
     WHERE p.application_id = $1
     ORDER BY p.updated_at DESC, p.id DESC`,
    [applicationId],
  );
  return rows.map(toParticipant);
}

function validatePolicyConsistency(
  status: ExamApplicationStatus,
  opensAt: string | null,
  closesAt: string | null,
  reconnectPolicy: ReconnectPolicy,
  reconnectGraceSeconds: number,
) {
  if (opensAt && closesAt && Date.parse(closesAt) <= Date.parse(opensAt)) {
    throw new ExamApplicationError("INVALID_INPUT", 400, "schedule.closesAt");
  }
  if (status === "scheduled" && !opensAt) {
    throw new ExamApplicationError("INVALID_INPUT", 400, "schedule.opensAt");
  }
  if (reconnectPolicy === "allow_resume_within_grace" && reconnectGraceSeconds < 30) {
    throw new ExamApplicationError("INVALID_INPUT", 400, "policy.reconnectGraceSeconds");
  }
}

export const ExamApplicationStore = {
  async listOrganizerApplications(
    owner: string,
    filters: { page?: number; limit?: number; status?: ExamApplicationStatus; examId?: string } = {},
  ): Promise<Page<ExamApplicationSummary>> {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const values: unknown[] = [owner];
    const where: string[] = ["a.owner_id = $1"];
    if (filters.status) {
      values.push(filters.status);
      where.push(`a.status = $${values.length}`);
    }
    if (filters.examId) {
      values.push(filters.examId);
      where.push(`a.exam_id = $${values.length}`);
    }
    values.push(limit + 1, (page - 1) * limit);
    const { rows } = await query<ApplicationRow>(
      `${APPLICATION_SELECT}
       WHERE ${where.join(" AND ")}
       ORDER BY a.updated_at DESC, a.id DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    const hasMore = rows.length > limit;
    const slice = rows.slice(0, limit);
    const countsById = await loadCounts({ query }, slice.map((row) => row.id));
    return {
      items: slice.map((row) => toSummary(row, countsById.get(row.id) ?? emptyCounts())),
      page,
      limit,
      hasMore,
    };
  },

  async listParticipantApplications(
    userId: string,
    filters: { page?: number; limit?: number } = {},
  ): Promise<Page<ParticipantApplicationView>> {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const { rows } = await query<
      ApplicationRow & { participant_id: string; participant_status: ParticipantStatus; participant_accepted_at: Date | null; attempts_used: number }
    >(
      `SELECT
         a.id, a.owner_id, a.exam_id, a.exam_version_id, a.name, a.instructions, a.status,
         a.opens_at, a.closes_at, a.duration_minutes, a.max_attempts,
         a.late_entry_policy, a.reconnect_policy, a.reconnect_grace_seconds,
         a.score_visibility, a.answer_key_visibility, a.revision,
         a.request_key, a.request_hash, a.created_at, a.updated_at,
         a.opened_at, a.closed_at, a.archived_at,
         v.payload AS version_payload,
         v.source_revision AS version_number_fallback,
         p.id AS participant_id,
         p.status AS participant_status,
         p.accepted_at AS participant_accepted_at,
         (SELECT count(*)::int FROM exam_studio_application_attempts t WHERE t.application_id = a.id AND t.user_id = p.user_id) AS attempts_used
       FROM exam_studio_application_participants AS p
       JOIN exam_studio_applications AS a ON a.id = p.application_id
       JOIN exam_studio_exam_versions AS v ON v.id = a.exam_version_id AND v.owner_id = a.owner_id
       WHERE p.user_id = $1 AND p.status = 'accepted'
       ORDER BY p.updated_at DESC, p.id DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit + 1, (page - 1) * limit],
    );
    const hasMore = rows.length > limit;
    const slice = rows.slice(0, limit);
    const serverTime = new Date().toISOString();
    return {
      items: slice.map((row) =>
        projectParticipantApplicationView(
          toSummary(row, emptyCounts()),
          {
            id: row.participant_id,
            status: row.participant_status,
            acceptedAt: iso(row.participant_accepted_at),
            attemptsUsed: row.attempts_used,
          },
          serverTime,
        ),
      ),
      page,
      limit,
      hasMore,
    };
  },

  async createApplication(
    owner: string,
    input: CreateExamApplicationRequest,
  ): Promise<{ data: ExamApplicationOrganizerDetail; created: boolean }> {
    const status: ExamApplicationStatus = input.status ?? "draft";
    const opensAt = input.schedule?.opensAt ?? null;
    const closesAt = input.schedule?.closesAt ?? null;
    const durationMinutes = input.policy?.durationMinutes ?? 60;
    const maxAttempts = input.policy?.maxAttempts ?? 1;
    const lateEntryPolicy: LateEntryPolicy = input.policy?.lateEntryPolicy ?? "block";
    const reconnectPolicy: ReconnectPolicy = input.policy?.reconnectPolicy ?? "allow_resume";
    const reconnectGraceSeconds =
      input.policy?.reconnectGraceSeconds ?? (reconnectPolicy === "allow_resume_within_grace" ? 300 : 0);
    const scoreVisibility: ScoreVisibility = input.resultRelease?.scoreVisibility ?? "after_close";
    const answerKeyVisibility: AnswerKeyVisibility = input.resultRelease?.answerKeyVisibility ?? "never";
    const instructions = input.instructions ?? "";

    validatePolicyConsistency(status, opensAt, closesAt, reconnectPolicy, reconnectGraceSeconds);

    const requestHash = secureHash({
      examId: input.examId,
      examVersionId: input.examVersionId,
      name: input.name,
      instructions,
      status,
      opensAt,
      closesAt,
      durationMinutes,
      maxAttempts,
      lateEntryPolicy,
      reconnectPolicy,
      reconnectGraceSeconds,
      scoreVisibility,
      answerKeyVisibility,
    });

    return transaction(async (client: PoolClient) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
        [`ex2a:application:${owner}`, input.idempotencyKey],
      );
      const existing = await client.query<{ id: string; request_hash: string }>(
        "SELECT id, request_hash FROM exam_studio_applications WHERE owner_id = $1 AND request_key = $2",
        [owner, input.idempotencyKey],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].request_hash !== requestHash) {
          throw new ExamApplicationError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey");
        }
        const detail = await this.getOrganizerDetailWithClient(client, owner, existing.rows[0].id);
        return { data: detail, created: false };
      }

      // Garante que a versão imutável publicada existe e pertence ao mesmo organizador e prova.
      const versionCheck = await client.query<{ id: string; exam_archived: boolean }>(
        `SELECT v.id, e.archived AS exam_archived
         FROM exam_studio_exam_versions AS v
         JOIN exam_studio_exams AS e ON e.id = v.exam_id AND e.owner_id = v.owner_id
         WHERE v.id = $1 AND v.exam_id = $2 AND v.owner_id = $3
         FOR SHARE OF v`,
        [input.examVersionId, input.examId, owner],
      );
      if (!versionCheck.rows[0]) {
        throw new ExamApplicationError("EXAM_VERSION_NOT_FOUND", 404, "examVersionId");
      }

      const id = randomUUID();
      const openedAt = status === "open" ? new Date().toISOString() : null;
      await client.query(
        `INSERT INTO exam_studio_applications (
           id, owner_id, exam_id, exam_version_id, name, instructions, status,
           opens_at, closes_at, duration_minutes, max_attempts,
           late_entry_policy, reconnect_policy, reconnect_grace_seconds,
           score_visibility, answer_key_visibility, revision,
           request_key, request_hash, opened_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12, $13, $14,
           $15, $16, 1,
           $17, $18, $19
         )`,
        [
          id,
          owner,
          input.examId,
          input.examVersionId,
          input.name,
          instructions,
          status,
          opensAt,
          closesAt,
          durationMinutes,
          maxAttempts,
          lateEntryPolicy,
          reconnectPolicy,
          reconnectGraceSeconds,
          scoreVisibility,
          answerKeyVisibility,
          input.idempotencyKey,
          requestHash,
          openedAt,
        ],
      );

      const detail = await this.getOrganizerDetailWithClient(client, owner, id);
      return { data: detail, created: true };
    });
  },

  async getOrganizerDetailWithClient(
    client: Queryable,
    owner: string,
    applicationId: string,
  ): Promise<ExamApplicationOrganizerDetail> {
    const row = await readApplicationById(client, applicationId);
    if (!row || row.owner_id !== owner) {
      throw new ExamApplicationError("NOT_FOUND", 404);
    }
    const [countsMap, invites, participants] = await Promise.all([
      loadCounts(client, [applicationId]),
      listInvitesInternal(client, applicationId),
      listParticipantsInternal(client, applicationId),
    ]);
    return {
      ...toSummary(row, countsMap.get(applicationId) ?? emptyCounts()),
      viewerRole: "organizer",
      invites,
      participants,
    };
  },

  async getApplicationForViewer(
    viewerId: string,
    applicationId: string,
  ): Promise<ExamApplicationDetailResponse> {
    const row = await readApplicationById({ query }, applicationId);
    if (!row) {
      throw new ExamApplicationError("NOT_FOUND", 404);
    }
    if (row.owner_id === viewerId) {
      const [countsMap, invites, participants] = await Promise.all([
        loadCounts({ query }, [applicationId]),
        listInvitesInternal({ query }, applicationId),
        listParticipantsInternal({ query }, applicationId),
      ]);
      return {
        ...toSummary(row, countsMap.get(applicationId) ?? emptyCounts()),
        viewerRole: "organizer",
        invites,
        participants,
      };
    }

    const membership = await query<{ id: string; status: ParticipantStatus; accepted_at: Date | null }>(
      `SELECT id, status, accepted_at
       FROM exam_studio_application_participants
       WHERE application_id = $1 AND user_id = $2`,
      [applicationId, viewerId],
    );
    const participant = membership.rows[0];
    if (!participant || participant.status !== "accepted") {
      throw new ExamApplicationError("NOT_FOUND", 404);
    }

    const attempts = await query<{ count: number }>(
      "SELECT count(*)::int AS count FROM exam_studio_application_attempts WHERE application_id = $1 AND user_id = $2",
      [applicationId, viewerId],
    );
    return projectParticipantApplicationView(
      toSummary(row, emptyCounts()),
      {
        id: participant.id,
        status: participant.status,
        acceptedAt: iso(participant.accepted_at),
        attemptsUsed: attempts.rows[0].count,
      },
      new Date().toISOString(),
    );
  },

  async updateApplication(
    owner: string,
    applicationId: string,
    input: UpdateExamApplicationRequest,
  ): Promise<ExamApplicationOrganizerDetail> {
    return transaction(async (client: PoolClient) => {
      const lockRes = await client.query<{
        id: string;
        owner_id: string;
        name: string;
        instructions: string;
        status: ExamApplicationStatus;
        opens_at: Date | null;
        closes_at: Date | null;
        duration_minutes: number | null;
        max_attempts: number;
        late_entry_policy: LateEntryPolicy;
        reconnect_policy: ReconnectPolicy;
        reconnect_grace_seconds: number;
        score_visibility: ScoreVisibility;
        answer_key_visibility: AnswerKeyVisibility;
        revision: number;
        opened_at: Date | null;
        closed_at: Date | null;
        archived_at: Date | null;
      }>(
        `SELECT id, owner_id, name, instructions, status, opens_at, closes_at, duration_minutes,
                max_attempts, late_entry_policy, reconnect_policy, reconnect_grace_seconds,
                score_visibility, answer_key_visibility, revision, opened_at, closed_at, archived_at
         FROM exam_studio_applications
         WHERE id = $1 AND owner_id = $2
         FOR UPDATE`,
        [applicationId, owner],
      );
      const current = lockRes.rows[0];
      if (!current) {
        throw new ExamApplicationError("NOT_FOUND", 404);
      }
      if (current.revision !== input.expectedRevision) {
        throw new ExamApplicationError("REVISION_CONFLICT", 409, "expectedRevision", current.revision);
      }

      const nextStatus = input.status ?? current.status;
      if (!canTransitionApplicationStatus(current.status, nextStatus)) {
        throw new ExamApplicationError("INVALID_STATUS_TRANSITION", 409, "status");
      }

      const hasConfigEdits =
        input.name !== undefined ||
        input.instructions !== undefined ||
        input.schedule !== undefined ||
        input.policy !== undefined ||
        input.resultRelease !== undefined;

      if (current.status === "archived") {
        throw new ExamApplicationError("CONFIGURATION_LOCKED", 409, "status");
      }
      if (current.status === "closed" && hasConfigEdits) {
        throw new ExamApplicationError("CONFIGURATION_LOCKED", 409, "status");
      }

      const nextName = input.name ?? current.name;
      const nextInstructions = input.instructions ?? current.instructions;
      const nextOpensAt =
        input.schedule && "opensAt" in input.schedule ? (input.schedule.opensAt ?? null) : iso(current.opens_at);
      const nextClosesAt =
        input.schedule && "closesAt" in input.schedule ? (input.schedule.closesAt ?? null) : iso(current.closes_at);
      const nextDuration =
        input.policy && "durationMinutes" in input.policy
          ? (input.policy.durationMinutes ?? null)
          : current.duration_minutes;
      const nextMaxAttempts = input.policy?.maxAttempts ?? current.max_attempts;
      const nextLateEntry = input.policy?.lateEntryPolicy ?? current.late_entry_policy;
      const nextReconnect = input.policy?.reconnectPolicy ?? current.reconnect_policy;
      const nextGrace = input.policy?.reconnectGraceSeconds ?? current.reconnect_grace_seconds;
      const nextScoreVis = input.resultRelease?.scoreVisibility ?? current.score_visibility;
      const nextKeyVis = input.resultRelease?.answerKeyVisibility ?? current.answer_key_visibility;

      // Enquanto aberta ou pausada, proíbe alterações retroativas de regras de prova.
      if (current.status === "open" || current.status === "paused") {
        if (nextOpensAt !== iso(current.opens_at)) {
          throw new ExamApplicationError("CONFIGURATION_LOCKED", 409, "schedule.opensAt");
        }
        if (nextDuration !== current.duration_minutes) {
          throw new ExamApplicationError("CONFIGURATION_LOCKED", 409, "policy.durationMinutes");
        }
        if (nextMaxAttempts < current.max_attempts) {
          throw new ExamApplicationError("CONFIGURATION_LOCKED", 409, "policy.maxAttempts");
        }
        if (nextLateEntry !== current.late_entry_policy || nextReconnect !== current.reconnect_policy) {
          throw new ExamApplicationError("CONFIGURATION_LOCKED", 409, "policy");
        }
        if (current.closes_at && nextClosesAt && Date.parse(nextClosesAt) < current.closes_at.getTime()) {
          throw new ExamApplicationError("CONFIGURATION_LOCKED", 409, "schedule.closesAt");
        }
      }

      validatePolicyConsistency(nextStatus, nextOpensAt, nextClosesAt, nextReconnect, nextGrace);

      const nowIso = new Date().toISOString();
      const openedAt = current.opened_at ? iso(current.opened_at) : nextStatus === "open" ? nowIso : null;
      const closedAt = current.closed_at ? iso(current.closed_at) : nextStatus === "closed" ? nowIso : null;
      const archivedAt = current.archived_at ? iso(current.archived_at) : nextStatus === "archived" ? nowIso : null;

      await client.query(
        `UPDATE exam_studio_applications
         SET name = $3,
             instructions = $4,
             status = $5,
             opens_at = $6,
             closes_at = $7,
             duration_minutes = $8,
             max_attempts = $9,
             late_entry_policy = $10,
             reconnect_policy = $11,
             reconnect_grace_seconds = $12,
             score_visibility = $13,
             answer_key_visibility = $14,
             revision = revision + 1,
             updated_at = NOW(),
             opened_at = $15,
             closed_at = $16,
             archived_at = $17
         WHERE id = $1 AND owner_id = $2`,
        [
          applicationId,
          owner,
          nextName,
          nextInstructions,
          nextStatus,
          nextOpensAt,
          nextClosesAt,
          nextDuration,
          nextMaxAttempts,
          nextLateEntry,
          nextReconnect,
          nextGrace,
          nextScoreVis,
          nextKeyVis,
          openedAt,
          closedAt,
          archivedAt,
        ],
      );

      return this.getOrganizerDetailWithClient(client, owner, applicationId);
    });
  },

  async listInvites(owner: string, applicationId: string): Promise<ExamApplicationInvite[]> {
    const appCheck = await query<{ id: string }>(
      "SELECT id FROM exam_studio_applications WHERE id = $1 AND owner_id = $2",
      [applicationId, owner],
    );
    if (!appCheck.rows[0]) throw new ExamApplicationError("NOT_FOUND", 404);
    return listInvitesInternal({ query }, applicationId);
  },

  async createInvite(
    owner: string,
    applicationId: string,
    input: CreateApplicationInviteRequest,
  ): Promise<{ data: CreateApplicationInviteResponse; created: boolean }> {
    const kind = input.kind;
    const label = input.label ?? "";
    const targetEmail = kind === "private_invite" ? (input.targetEmail ?? "").trim().toLowerCase() : null;
    const maxUses = kind === "private_invite" ? 1 : (input.maxUses ?? 25);

    const expiresMs = Date.parse(input.expiresAt);
    const nowMs = Date.now();
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs + 5_000 || expiresMs > nowMs + MAX_INVITE_LIFETIME_MS) {
      throw new ExamApplicationError("INVALID_INPUT", 400, "expiresAt");
    }
    const expiresAtIso = new Date(expiresMs).toISOString();

    const requestHash = secureHash({
      kind,
      label,
      targetEmail,
      maxUses,
      expiresAt: expiresAtIso,
    });

    return transaction(async (client: PoolClient) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
        [`ex2a:invite:${applicationId}`, input.idempotencyKey],
      );
      const appRes = await client.query<{ id: string; status: ExamApplicationStatus }>(
        "SELECT id, status FROM exam_studio_applications WHERE id = $1 AND owner_id = $2 FOR SHARE",
        [applicationId, owner],
      );
      const app = appRes.rows[0];
      if (!app) throw new ExamApplicationError("NOT_FOUND", 404);
      if (app.status === "closed" || app.status === "archived") {
        throw new ExamApplicationError("APPLICATION_NOT_ACCEPTING", 409, "status");
      }

      const existingRes = await client.query<InviteRow>(
        `SELECT id, application_id, owner_id, kind, label, target_email, code_hash, code_hint,
                max_uses, used_count, expires_at, revoked_at, request_key, request_hash, created_at
         FROM exam_studio_application_invites
         WHERE application_id = $1 AND request_key = $2`,
        [applicationId, input.idempotencyKey],
      );
      if (existingRes.rows[0]) {
        if (existingRes.rows[0].request_hash !== requestHash) {
          throw new ExamApplicationError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey");
        }
        return {
          data: { invite: toInvite(existingRes.rows[0]), code: null, replayed: true },
          created: false,
        };
      }

      const code = generateHighEntropyInviteCode();
      const codeHash = hashInviteCode(code);
      const codeHint = buildInviteCodeHint(code);
      const id = randomUUID();

      const inserted = await client.query<InviteRow>(
        `INSERT INTO exam_studio_application_invites (
           id, application_id, owner_id, kind, label, target_email,
           code_hash, code_hint, max_uses, used_count, expires_at,
           request_key, request_hash
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12)
         RETURNING id, application_id, owner_id, kind, label, target_email, code_hash, code_hint,
                   max_uses, used_count, expires_at, revoked_at, request_key, request_hash, created_at`,
        [
          id,
          applicationId,
          owner,
          kind,
          label,
          targetEmail,
          codeHash,
          codeHint,
          maxUses,
          expiresAtIso,
          input.idempotencyKey,
          requestHash,
        ],
      );

      return {
        data: { invite: toInvite(inserted.rows[0]), code, replayed: false },
        created: true,
      };
    });
  },

  async revokeInvite(
    owner: string,
    applicationId: string,
    inviteId: string,
  ): Promise<ExamApplicationInvite> {
    return transaction(async (client: PoolClient) => {
      const res = await client.query<InviteRow>(
        `SELECT id, application_id, owner_id, kind, label, target_email, code_hash, code_hint,
                max_uses, used_count, expires_at, revoked_at, request_key, request_hash, created_at
         FROM exam_studio_application_invites
         WHERE id = $1 AND application_id = $2 AND owner_id = $3
         FOR UPDATE`,
        [inviteId, applicationId, owner],
      );
      const invite = res.rows[0];
      if (!invite) throw new ExamApplicationError("NOT_FOUND", 404);
      if (invite.revoked_at) return toInvite(invite);

      const updated = await client.query<InviteRow>(
        `UPDATE exam_studio_application_invites
         SET revoked_at = NOW()
         WHERE id = $1
         RETURNING id, application_id, owner_id, kind, label, target_email, code_hash, code_hint,
                   max_uses, used_count, expires_at, revoked_at, request_key, request_hash, created_at`,
        [inviteId],
      );
      return toInvite(updated.rows[0]);
    });
  },

  async listParticipants(owner: string, applicationId: string): Promise<ExamApplicationParticipant[]> {
    const appCheck = await query<{ id: string }>(
      "SELECT id FROM exam_studio_applications WHERE id = $1 AND owner_id = $2",
      [applicationId, owner],
    );
    if (!appCheck.rows[0]) throw new ExamApplicationError("NOT_FOUND", 404);
    return listParticipantsInternal({ query }, applicationId);
  },

  async revokeParticipant(
    owner: string,
    applicationId: string,
    participantId: string,
  ): Promise<ExamApplicationParticipant> {
    return transaction(async (client: PoolClient) => {
      const appCheck = await client.query<{ id: string }>(
        "SELECT id FROM exam_studio_applications WHERE id = $1 AND owner_id = $2 FOR SHARE",
        [applicationId, owner],
      );
      if (!appCheck.rows[0]) throw new ExamApplicationError("NOT_FOUND", 404);

      const lockRes = await client.query<{ id: string; status: ParticipantStatus }>(
        `SELECT id, status
         FROM exam_studio_application_participants
         WHERE id = $1 AND application_id = $2
         FOR UPDATE`,
        [participantId, applicationId],
      );
      if (!lockRes.rows[0]) throw new ExamApplicationError("NOT_FOUND", 404);

      if (lockRes.rows[0].status !== "revoked") {
        await client.query(
          `UPDATE exam_studio_application_participants
           SET status = 'revoked', revoked_at = NOW(), revoked_by = $3, updated_at = NOW()
           WHERE id = $1 AND application_id = $2`,
          [participantId, applicationId, owner],
        );
      }

      const refreshed = await client.query<ParticipantRow>(
        `SELECT
           p.id, p.application_id, p.user_id, p.invite_id, p.role, p.status,
           p.accepted_at, p.declined_at, p.revoked_at, p.request_key, p.request_hash, p.updated_at,
           u.email AS user_email,
           pr.name AS profile_name
         FROM exam_studio_application_participants AS p
         JOIN users AS u ON u.id = p.user_id
         LEFT JOIN user_profiles AS pr ON pr.user_id = p.user_id
         WHERE p.id = $1 AND p.application_id = $2`,
        [participantId, applicationId],
      );
      return toParticipant(refreshed.rows[0]);
    });
  },

  async respondToInvite(
    userId: string,
    input: RespondApplicationInviteRequest,
  ): Promise<{ data: RespondApplicationInviteResponse; created: boolean }> {
    const normalizedCode = normalizeInviteCode(input.code);
    const codeHash = hashInviteCode(normalizedCode);
    const requestHash = secureHash({ codeHash, action: input.action });

    return transaction(async (client: PoolClient) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))",
        [`ex2a:response:${userId}`, input.idempotencyKey],
      );
      // 1) Verifica replay idempotente pelo mesmo usuário + chave de idempotência.
      const replayRes = await client.query<{
        id: string;
        application_id: string;
        status: ParticipantStatus;
        accepted_at: Date | null;
        request_hash: string;
      }>(
        `SELECT id, application_id, status, accepted_at, request_hash
         FROM exam_studio_application_participants
         WHERE user_id = $1 AND request_key = $2
         FOR UPDATE`,
        [userId, input.idempotencyKey],
      );
      if (replayRes.rows[0]) {
        const existing = replayRes.rows[0];
        if (existing.request_hash !== requestHash) {
          throw new ExamApplicationError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey");
        }
        const appRow = await readApplicationById(client, existing.application_id);
        if (!appRow) throw new ExamApplicationError("NOT_FOUND", 404);
        if (input.action === "accept") {
          if (existing.status === "revoked") {
            throw new ExamApplicationError("PARTICIPATION_REVOKED", 403);
          }
          return {
            data: {
              action: "accept",
              replayed: true,
              application: projectParticipantApplicationView(
                toSummary(appRow, emptyCounts()),
                { id: existing.id, status: existing.status, acceptedAt: iso(existing.accepted_at), attemptsUsed: 0 },
                new Date().toISOString(),
              ),
            },
            created: false,
          };
        }
        return {
          data: {
            action: "decline",
            replayed: true,
            applicationId: appRow.id,
            applicationName: appRow.name,
            status: "declined",
          },
          created: false,
        };
      }

      // 2) Bloqueia a linha do convite com FOR UPDATE para serializar corridas
      //    entre revogação, esgotamento de usos e ingresso concorrente.
      const inviteRes = await client.query<InviteRow>(
        `SELECT id, application_id, owner_id, kind, label, target_email, code_hash, code_hint,
                max_uses, used_count, expires_at, revoked_at, request_key, request_hash, created_at
         FROM exam_studio_application_invites
         WHERE code_hash = $1
         FOR UPDATE`,
        [codeHash],
      );
      const invite = inviteRes.rows[0];
      if (!invite) {
        throw new ExamApplicationError("INVITE_INVALID", 404, "code");
      }

      const appRes = await client.query<{ id: string; owner_id: string; status: ExamApplicationStatus; name: string }>(
        "SELECT id, owner_id, status, name FROM exam_studio_applications WHERE id = $1 FOR SHARE",
        [invite.application_id],
      );
      const app = appRes.rows[0];
      if (!app) throw new ExamApplicationError("INVITE_INVALID", 404, "code");

      if (app.owner_id === userId) {
        throw new ExamApplicationError("ORGANIZER_CANNOT_JOIN", 409, "code");
      }

      if (invite.revoked_at) {
        throw new ExamApplicationError("INVITE_REVOKED", 410, "code");
      }
      if (invite.expires_at.getTime() <= Date.now()) {
        throw new ExamApplicationError("INVITE_EXPIRED", 410, "code");
      }
      if (invite.used_count >= invite.max_uses) {
        throw new ExamApplicationError("INVITE_EXHAUSTED", 409, "code");
      }
      if (app.status === "closed" || app.status === "archived") {
        throw new ExamApplicationError("APPLICATION_NOT_ACCEPTING", 409, "status");
      }

      // Verifica identidade autenticada e restrição de e-mail para convite privado.
      const userRes = await client.query<{ id: string; email: string; email_verified_at: Date | null }>(
        "SELECT id, email, email_verified_at FROM users WHERE id = $1",
        [userId],
      );
      const user = userRes.rows[0];
      if (!user) throw new ExamApplicationError("FORBIDDEN", 403);
      if (invite.kind === "private_invite" && invite.target_email) {
        if (user.email.trim().toLowerCase() !== invite.target_email.trim().toLowerCase()) {
          throw new ExamApplicationError("INVITE_EMAIL_MISMATCH", 403, "code");
        }
        if (!user.email_verified_at) {
          throw new ExamApplicationError("INVITE_EMAIL_UNVERIFIED", 403, "email");
        }
      }

      // 3) Verifica participação prévia na mesma aplicação (evita duplicidade e bypass de revogação).
      const existingMember = await client.query<{ id: string; status: ParticipantStatus }>(
        `SELECT id, status
         FROM exam_studio_application_participants
         WHERE application_id = $1 AND user_id = $2
         FOR UPDATE`,
        [invite.application_id, userId],
      );
      if (existingMember.rows[0]) {
        const status = existingMember.rows[0].status;
        if (status === "revoked") {
          throw new ExamApplicationError("PARTICIPATION_REVOKED", 403);
        }
        if (status === "accepted") {
          throw new ExamApplicationError("ALREADY_PARTICIPATING", 409);
        }
        // Participante havia recusado antes: pode aceitar somente se recebeu convite ativo válido.
        if (input.action === "decline") {
          throw new ExamApplicationError("ALREADY_PARTICIPATING", 409);
        }
        await client.query(
          `UPDATE exam_studio_application_invites
           SET used_count = used_count + 1
           WHERE id = $1`,
          [invite.id],
        );
        const now = new Date();
        await client.query(
          `UPDATE exam_studio_application_participants
           SET status = 'accepted',
               invite_id = $2,
               accepted_at = $3,
               declined_at = NULL,
               request_key = $4,
               request_hash = $5,
               updated_at = $3
           WHERE id = $1`,
          [existingMember.rows[0].id, invite.id, now, input.idempotencyKey, requestHash],
        );
        const fullApp = await readApplicationById(client, invite.application_id);
        return {
          data: {
            action: "accept",
            replayed: false,
            application: projectParticipantApplicationView(
              toSummary(fullApp!, emptyCounts()),
              { id: existingMember.rows[0].id, status: "accepted", acceptedAt: now.toISOString(), attemptsUsed: 0 },
              now.toISOString(),
            ),
          },
          created: true,
        };
      }

      // 4) Consome uso do convite e grava participação atomicamente.
      //    Convite privado (1 uso) também é consumido em caso de recusa para impedir reuso posterior.
      if (input.action === "accept" || invite.kind === "private_invite") {
        await client.query(
          `UPDATE exam_studio_application_invites
           SET used_count = used_count + 1
           WHERE id = $1`,
          [invite.id],
        );
      }

      const participantId = randomUUID();
      const now = new Date();
      const nextStatus: ParticipantStatus = input.action === "accept" ? "accepted" : "declined";
      await client.query(
        `INSERT INTO exam_studio_application_participants (
           id, application_id, user_id, invite_id, role, status,
           accepted_at, declined_at, request_key, request_hash, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, 'participant', $5, $6, $7, $8, $9, $10, $10)`,
        [
          participantId,
          invite.application_id,
          userId,
          invite.id,
          nextStatus,
          input.action === "accept" ? now : null,
          input.action === "decline" ? now : null,
          input.idempotencyKey,
          requestHash,
          now,
        ],
      );

      if (input.action === "decline") {
        return {
          data: {
            action: "decline",
            replayed: false,
            applicationId: app.id,
            applicationName: app.name,
            status: "declined",
          },
          created: true,
        };
      }

      const fullApp = await readApplicationById(client, invite.application_id);
      return {
        data: {
          action: "accept",
          replayed: false,
          application: projectParticipantApplicationView(
            toSummary(fullApp!, emptyCounts()),
            { id: participantId, status: "accepted", acceptedAt: now.toISOString(), attemptsUsed: 0 },
            now.toISOString(),
          ),
        },
        created: true,
      };
    });
  },
};
