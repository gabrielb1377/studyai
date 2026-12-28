import { expect, test } from "@playwright/test";
import {
  EXAM_APPLICATION_CONTRACT_VERSION,
  allowedNextStatuses,
  applicationStatuses,
  buildInviteCodeHint,
  canTransitionApplicationStatus,
  computeInviteStatus,
  normalizeInviteCode,
  projectAttemptPublicView,
  projectParticipantApplicationView,
  type ExamApplicationAttempt,
} from "../src/features/exam-studio/applications/contracts";

test.describe("EX-2A contratos", () => {
  test("transições de estado: terminal, sem regressão de aplicação ativa e arquivamento só após encerrar", () => {
    expect(allowedNextStatuses("archived")).toEqual([]);
    expect(canTransitionApplicationStatus("open", "draft")).toBe(false);
    expect(canTransitionApplicationStatus("open", "scheduled")).toBe(false);
    expect(canTransitionApplicationStatus("open", "archived")).toBe(false);
    expect(canTransitionApplicationStatus("closed", "open")).toBe(false);
    expect(canTransitionApplicationStatus("closed", "archived")).toBe(true);
    expect(canTransitionApplicationStatus("paused", "open")).toBe(true);
    expect(canTransitionApplicationStatus("draft", "draft")).toBe(true);
    for (const status of applicationStatuses) {
      for (const next of allowedNextStatuses(status)) expect(applicationStatuses).toContain(next);
    }
  });

  test("status de convite: revogado > expirado > esgotado > ativo", () => {
    const now = Date.parse("2030-01-01T12:00:00Z");
    const base = { revokedAt: null, expiresAt: "2030-01-02T00:00:00Z", usedCount: 0, maxUses: 2 };
    expect(computeInviteStatus(base, now)).toBe("active");
    expect(computeInviteStatus({ ...base, usedCount: 2 }, now)).toBe("exhausted");
    expect(computeInviteStatus({ ...base, expiresAt: "2030-01-01T11:00:00Z", usedCount: 2 }, now)).toBe("expired");
    expect(computeInviteStatus({ ...base, revokedAt: "2030-01-01T10:00:00Z", expiresAt: "2029-01-01T00:00:00Z" }, now)).toBe("revoked");
  });

  test("normalização do código e dica sem revelar o segredo", () => {
    const code = "EX2-ABCD-EFGH-JKMN-PQRS-TVWX-YZ";
    expect(normalizeInviteCode(" ex2 abcd-efgh jkmn-pqrs-tvwx-yz ")).toBe("EX2ABCDEFGHJKMNPQRSTVWXYZ");
    const hint = buildInviteCodeHint(code);
    expect(hint).toBe("EX2-ABCD-••••-WXYZ");
    expect(hint).not.toContain("EFGH");
    expect(buildInviteCodeHint("x")).toBe("EX2-••••");
  });

  test("projeção do participante contém somente campos permitidos", () => {
    const summary = {
      id: "app", name: "Turma", instructions: "Leia", status: "open" as const, examTitle: "Prova", examVersionNumber: 2,
      questionCount: 3, totalUnits: 300,
      schedule: { opensAt: null, closesAt: null },
      policy: { durationMinutes: 30, maxAttempts: 3, lateEntryPolicy: "block" as const, reconnectPolicy: "allow_resume" as const, reconnectGraceSeconds: 0 },
      resultRelease: { scoreVisibility: "after_close" as const, answerKeyVisibility: "never" as const },
      // Campos que jamais podem vazar mesmo se passados por engano:
      ownerId: "owner", invites: [{ codeHint: "x" }], participants: [{ email: "a@b.c" }], answerKey: "SEGREDO",
    };
    const view = projectParticipantApplicationView(summary, { id: "p", status: "accepted", acceptedAt: null, attemptsUsed: 1 }, "2030-01-01T00:00:00Z");
    const text = JSON.stringify(view);
    for (const forbidden of ['"ownerId"', '"invites"', '"participants"', '"answerKey"', "SEGREDO", "a@b.c"]) expect(text).not.toContain(forbidden);
    expect(view.contractVersion).toBe(EXAM_APPLICATION_CONTRACT_VERSION);
    expect(view.participant.attemptsRemaining).toBe(2);
    expect(projectParticipantApplicationView(summary, { id: "p", status: "accepted", acceptedAt: null, attemptsUsed: 99 }).participant.attemptsRemaining).toBe(0);
  });

  test("projeção pública da tentativa oculta notas e dados internos até a liberação", () => {
    const attempt: ExamApplicationAttempt = {
      contractVersion: EXAM_APPLICATION_CONTRACT_VERSION, id: "t", applicationId: "a", examVersionId: "v", participantId: "p", userId: "u",
      attemptNumber: 1, idempotencyKey: "k", status: "graded", startedAt: "2030-01-01T00:00:00Z", deadlineAt: null,
      lastActivityAt: "2030-01-01T00:10:00Z", submittedAt: "2030-01-01T00:10:00Z", gradedAt: "2030-01-01T00:20:00Z",
      answerRefs: [{ itemId: "i", questionVersionId: "q", answerRevision: 1, updatedAt: "2030-01-01T00:05:00Z", answered: true }],
      earnedUnits: 80, totalUnits: 100, scorePercent: 80, internalNotes: "SEGREDO_NOTA", gradingBreakdown: { rubric: "SEGREDO_RUBRICA" },
    };
    const hidden = projectAttemptPublicView(attempt, false);
    expect(hidden.earnedUnits).toBeNull();
    expect(hidden.scorePercent).toBeNull();
    const released = projectAttemptPublicView(attempt, true);
    expect(released.scorePercent).toBe(80);
    for (const view of [hidden, released]) {
      const text = JSON.stringify(view);
      for (const forbidden of ["SEGREDO", "idempotencyKey", "userId", "internalNotes", "gradingBreakdown"]) expect(text).not.toContain(forbidden);
    }
  });
});
