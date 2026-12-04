import type { ExamStudioId } from "../contracts";

/**
 * EX-2A — Contratos versionados de aplicação de provas, convites, participantes
 * e fundação de tentativas (preparados para EX-2B–E sem antecipar execução).
 *
 * Princípios:
 * - Reutiliza a versão imutável publicada pelo EX-1 (`exam_studio_exam_versions`).
 * - Nenhum segundo banco de questões, motor de autenticação ou armazenamento.
 * - Projeções de participante nunca contêm gabarito, rubricas, explicações,
 *   lista de outros participantes ou segredos de convite.
 */
export const EXAM_APPLICATION_CONTRACT_VERSION = "ex2a.v1" as const;

export const applicationStatuses = [
  "draft",
  "scheduled",
  "open",
  "paused",
  "closed",
  "archived",
] as const;

export const lateEntryPolicies = [
  "block",
  "allow_until_close",
  "allow_with_full_duration",
] as const;

export const reconnectPolicies = [
  "allow_resume",
  "allow_resume_within_grace",
  "single_session_lock",
] as const;

export const scoreVisibilities = ["immediate", "after_close", "manual"] as const;
export const answerKeyVisibilities = ["never", "after_close", "manual"] as const;

export const inviteKinds = ["private_invite", "access_code"] as const;
export const inviteStatuses = ["active", "exhausted", "revoked", "expired"] as const;

export const applicationRoles = ["organizer", "participant"] as const;
export const participantStatuses = ["accepted", "declined", "revoked"] as const;

export const attemptStatuses = [
  "not_started",
  "in_progress",
  "submitted",
  "expired",
  "graded",
  "invalidated",
] as const;

export type ExamApplicationStatus = (typeof applicationStatuses)[number];
export type LateEntryPolicy = (typeof lateEntryPolicies)[number];
export type ReconnectPolicy = (typeof reconnectPolicies)[number];
export type ScoreVisibility = (typeof scoreVisibilities)[number];
export type AnswerKeyVisibility = (typeof answerKeyVisibilities)[number];
export type ApplicationInviteKind = (typeof inviteKinds)[number];
export type ApplicationInviteStatus = (typeof inviteStatuses)[number];
export type ApplicationRole = (typeof applicationRoles)[number];
export type ParticipantStatus = (typeof participantStatuses)[number];
export type ExamApplicationAttemptStatus = (typeof attemptStatuses)[number];

export type ExamApplicationSchedule = {
  opensAt: string | null;
  closesAt: string | null;
};

export type ExamApplicationPolicy = {
  durationMinutes: number | null;
  maxAttempts: number;
  lateEntryPolicy: LateEntryPolicy;
  reconnectPolicy: ReconnectPolicy;
  reconnectGraceSeconds: number;
};

export type ExamApplicationResultRelease = {
  scoreVisibility: ScoreVisibility;
  answerKeyVisibility: AnswerKeyVisibility;
};

export type ExamApplicationCounts = {
  acceptedParticipants: number;
  declinedParticipants: number;
  revokedParticipants: number;
  activeInvites: number;
  totalInvites: number;
};

export type ExamApplicationSummary = {
  contractVersion: typeof EXAM_APPLICATION_CONTRACT_VERSION;
  id: ExamStudioId;
  examId: ExamStudioId;
  examVersionId: ExamStudioId;
  examTitle: string;
  examVersionNumber: number;
  questionCount: number;
  totalUnits: number;
  name: string;
  instructions: string;
  status: ExamApplicationStatus;
  schedule: ExamApplicationSchedule;
  policy: ExamApplicationPolicy;
  resultRelease: ExamApplicationResultRelease;
  revision: number;
  createdAt: string;
  updatedAt: string;
  openedAt: string | null;
  closedAt: string | null;
  archivedAt: string | null;
  counts: ExamApplicationCounts;
};

export type ExamApplicationInvite = {
  id: ExamStudioId;
  applicationId: ExamStudioId;
  kind: ApplicationInviteKind;
  label: string;
  targetEmail: string | null;
  codeHint: string;
  status: ApplicationInviteStatus;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
};

export type ExamApplicationParticipant = {
  id: ExamStudioId;
  applicationId: ExamStudioId;
  userId: string;
  role: "participant";
  status: ParticipantStatus;
  inviteId: ExamStudioId | null;
  displayName: string;
  email: string;
  acceptedAt: string | null;
  declinedAt: string | null;
  revokedAt: string | null;
  updatedAt: string;
};

/** Visão completa exclusiva do organizador proprietário. */
export type ExamApplicationOrganizerDetail = ExamApplicationSummary & {
  viewerRole: "organizer";
  invites: ExamApplicationInvite[];
  participants: ExamApplicationParticipant[];
};

/** Visão estrita de participante: sem gabarito, rubricas, convites ou lista de outros participantes. */
export type ParticipantApplicationView = {
  contractVersion: typeof EXAM_APPLICATION_CONTRACT_VERSION;
  viewerRole: "participant";
  id: ExamStudioId;
  name: string;
  instructions: string;
  status: ExamApplicationStatus;
  examTitle: string;
  examVersionNumber: number;
  questionCount: number;
  totalUnits: number;
  schedule: ExamApplicationSchedule;
  policy: ExamApplicationPolicy;
  resultRelease: ExamApplicationResultRelease;
  participant: {
    id: ExamStudioId;
    status: ParticipantStatus;
    acceptedAt: string | null;
    attemptsUsed: number;
    attemptsRemaining: number;
  };
  serverTime: string;
};

export type ExamApplicationDetailResponse =
  | ExamApplicationOrganizerDetail
  | ParticipantApplicationView;

/** Referência a uma resposta de item da prova (fundação para EX-2B/2D). */
export type ExamApplicationAttemptAnswerRef = {
  itemId: ExamStudioId;
  questionVersionId: ExamStudioId;
  answerRevision: number;
  updatedAt: string;
  answered: boolean;
};

/** Modelo canônico de tentativa vinculada à aplicação e versão imutável (preparado para EX-2B–E). */
export type ExamApplicationAttempt = {
  contractVersion: typeof EXAM_APPLICATION_CONTRACT_VERSION;
  id: ExamStudioId;
  applicationId: ExamStudioId;
  examVersionId: ExamStudioId;
  participantId: ExamStudioId;
  userId: string;
  attemptNumber: number;
  idempotencyKey: string;
  status: ExamApplicationAttemptStatus;
  startedAt: string;
  deadlineAt: string | null;
  lastActivityAt: string;
  submittedAt: string | null;
  gradedAt: string | null;
  answerRefs: ExamApplicationAttemptAnswerRef[];
  earnedUnits: number | null;
  totalUnits: number;
  scorePercent: number | null;
  internalNotes?: string;
  gradingBreakdown?: unknown;
};

/** Projeção pública/participante de tentativa sem gabarito, rubrica ou notas internas. */
export type ExamApplicationAttemptPublicView = {
  contractVersion: typeof EXAM_APPLICATION_CONTRACT_VERSION;
  id: ExamStudioId;
  applicationId: ExamStudioId;
  examVersionId: ExamStudioId;
  participantId: ExamStudioId;
  attemptNumber: number;
  status: ExamApplicationAttemptStatus;
  startedAt: string;
  deadlineAt: string | null;
  lastActivityAt: string;
  submittedAt: string | null;
  gradedAt: string | null;
  answerRefs: ExamApplicationAttemptAnswerRef[];
  totalUnits: number;
  scoreReleased: boolean;
  earnedUnits: number | null;
  scorePercent: number | null;
};

export type CreateExamApplicationRequest = {
  idempotencyKey: string;
  examId: ExamStudioId;
  examVersionId: ExamStudioId;
  name: string;
  instructions?: string;
  status?: "draft" | "scheduled" | "open";
  schedule?: Partial<ExamApplicationSchedule>;
  policy?: Partial<ExamApplicationPolicy>;
  resultRelease?: Partial<ExamApplicationResultRelease>;
};

export type UpdateExamApplicationRequest = {
  expectedRevision: number;
  name?: string;
  instructions?: string;
  status?: ExamApplicationStatus;
  schedule?: Partial<ExamApplicationSchedule>;
  policy?: Partial<ExamApplicationPolicy>;
  resultRelease?: Partial<ExamApplicationResultRelease>;
};

export type CreateApplicationInviteRequest = {
  idempotencyKey: string;
  kind: ApplicationInviteKind;
  label?: string;
  targetEmail?: string;
  maxUses?: number;
  expiresAt: string;
};

export type CreateApplicationInviteResponse = {
  invite: ExamApplicationInvite;
  /** Código em texto claro retornado exclusivamente no momento da criação (nunca reexibido em replay ou listagens). */
  code: string | null;
  replayed: boolean;
};

export type RespondApplicationInviteRequest = {
  idempotencyKey: string;
  code: string;
  action: "accept" | "decline";
};

export type RespondApplicationInviteResponse =
  | {
      action: "accept";
      replayed: boolean;
      application: ParticipantApplicationView;
    }
  | {
      action: "decline";
      replayed: boolean;
      applicationId: ExamStudioId;
      applicationName: string;
      status: "declined";
    };

export type ExamApplicationErrorCode =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "REVISION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "INVALID_STATUS_TRANSITION"
  | "CONFIGURATION_LOCKED"
  | "EXAM_VERSION_NOT_FOUND"
  | "INVITE_INVALID"
  | "INVITE_EXPIRED"
  | "INVITE_REVOKED"
  | "INVITE_EXHAUSTED"
  | "INVITE_EMAIL_MISMATCH"
  | "INVITE_EMAIL_UNVERIFIED"
  | "APPLICATION_NOT_ACCEPTING"
  | "ORGANIZER_CANNOT_JOIN"
  | "ALREADY_PARTICIPATING"
  | "PARTICIPATION_REVOKED"
  | "EXAM_STUDIO_UNAVAILABLE";

export type ExamApplicationErrorBody = {
  error: ExamApplicationErrorCode;
  field?: string;
  currentRevision?: number;
};

const ALLOWED_TRANSITIONS: Record<ExamApplicationStatus, readonly ExamApplicationStatus[]> = {
  draft: ["scheduled", "open", "archived"],
  scheduled: ["draft", "open", "closed", "archived"],
  open: ["paused", "closed"],
  paused: ["open", "closed"],
  closed: ["archived"],
  archived: [],
};

export function canTransitionApplicationStatus(
  from: ExamApplicationStatus,
  to: ExamApplicationStatus,
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function allowedNextStatuses(current: ExamApplicationStatus): readonly ExamApplicationStatus[] {
  return ALLOWED_TRANSITIONS[current];
}

export function computeInviteStatus(
  invite: { revokedAt: string | null; expiresAt: string; usedCount: number; maxUses: number },
  nowMs = Date.now(),
): ApplicationInviteStatus {
  if (invite.revokedAt) return "revoked";
  if (Date.parse(invite.expiresAt) <= nowMs) return "expired";
  if (invite.usedCount >= invite.maxUses) return "exhausted";
  return "active";
}

/**
 * Normaliza códigos de convite removendo espaços/hífens e padronizando maiúsculas.
 * Formato canônico: EX2-XXXX-XXXX-XXXX-XXXX-XXXX-XX (base32 Crockford sem ambíguos).
 */
export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, "");
}

export function buildInviteCodeHint(formattedCode: string): string {
  const clean = normalizeInviteCode(formattedCode);
  if (clean.length < 10) return "EX2-••••";
  const prefix = clean.startsWith("EX2") ? `EX2-${clean.slice(3, 7)}` : clean.slice(0, 4);
  const suffix = clean.slice(-4);
  return `${prefix}-••••-${suffix}`;
}

/**
 * Garante projeção estrita de participante a partir de dados da aplicação,
 * removendo qualquer dado de organizador, lista de participantes, convites ou gabarito.
 */
export function projectParticipantApplicationView(
  summary: Pick<
    ExamApplicationSummary,
    | "id"
    | "name"
    | "instructions"
    | "status"
    | "examTitle"
    | "examVersionNumber"
    | "questionCount"
    | "totalUnits"
    | "schedule"
    | "policy"
    | "resultRelease"
  >,
  participant: { id: ExamStudioId; status: ParticipantStatus; acceptedAt: string | null; attemptsUsed?: number },
  serverTime = new Date().toISOString(),
): ParticipantApplicationView {
  const attemptsUsed = Math.max(0, participant.attemptsUsed ?? 0);
  return {
    contractVersion: EXAM_APPLICATION_CONTRACT_VERSION,
    viewerRole: "participant",
    id: summary.id,
    name: summary.name,
    instructions: summary.instructions,
    status: summary.status,
    examTitle: summary.examTitle,
    examVersionNumber: summary.examVersionNumber,
    questionCount: summary.questionCount,
    totalUnits: summary.totalUnits,
    schedule: {
      opensAt: summary.schedule.opensAt,
      closesAt: summary.schedule.closesAt,
    },
    policy: {
      durationMinutes: summary.policy.durationMinutes,
      maxAttempts: summary.policy.maxAttempts,
      lateEntryPolicy: summary.policy.lateEntryPolicy,
      reconnectPolicy: summary.policy.reconnectPolicy,
      reconnectGraceSeconds: summary.policy.reconnectGraceSeconds,
    },
    resultRelease: {
      scoreVisibility: summary.resultRelease.scoreVisibility,
      answerKeyVisibility: summary.resultRelease.answerKeyVisibility,
    },
    participant: {
      id: participant.id,
      status: participant.status,
      acceptedAt: participant.acceptedAt,
      attemptsUsed,
      attemptsRemaining: Math.max(0, summary.policy.maxAttempts - attemptsUsed),
    },
    serverTime,
  };
}

/**
 * Projeção pública de tentativa para participante: omite gabarito, rubricas,
 * detalhamento interno e só revela nota quando `scoreReleased` está autorizado.
 */
export function projectAttemptPublicView(
  attempt: ExamApplicationAttempt,
  scoreReleased: boolean,
): ExamApplicationAttemptPublicView {
  return {
    contractVersion: EXAM_APPLICATION_CONTRACT_VERSION,
    id: attempt.id,
    applicationId: attempt.applicationId,
    examVersionId: attempt.examVersionId,
    participantId: attempt.participantId,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status,
    startedAt: attempt.startedAt,
    deadlineAt: attempt.deadlineAt,
    lastActivityAt: attempt.lastActivityAt,
    submittedAt: attempt.submittedAt,
    gradedAt: attempt.gradedAt,
    answerRefs: attempt.answerRefs.map((ref) => ({
      itemId: ref.itemId,
      questionVersionId: ref.questionVersionId,
      answerRevision: ref.answerRevision,
      updatedAt: ref.updatedAt,
      answered: ref.answered,
    })),
    totalUnits: attempt.totalUnits,
    scoreReleased,
    earnedUnits: scoreReleased ? attempt.earnedUnits : null,
    scorePercent: scoreReleased ? attempt.scorePercent : null,
  };
}
