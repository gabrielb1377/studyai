import type { ExamApplicationStatus, LateEntryPolicy } from "@/features/exam-studio/applications/contracts";

export type AttemptWindow = {
  status: ExamApplicationStatus;
  opensAt: Date | null;
  closesAt: Date | null;
  durationMinutes: number | null;
  lateEntryPolicy: LateEntryPolicy;
};

export function startWindow(
  application: AttemptWindow,
  serverNow: Date,
): { allowed: true; startsAt: Date; deadline: Date | null } | { allowed: false; reason: "NOT_OPEN" | "CLOSED" | "LATE" } {
  const now = serverNow.getTime();
  if (application.status !== "open") return { allowed: false, reason: "NOT_OPEN" };
  const beforeOpening = application.opensAt !== null && now < application.opensAt.getTime();
  if (beforeOpening && application.lateEntryPolicy !== "block") return { allowed: false, reason: "NOT_OPEN" };
  if (application.closesAt && now >= application.closesAt.getTime()) {
    return { allowed: false, reason: "CLOSED" };
  }
  if (application.lateEntryPolicy === "block" && application.opensAt && now > application.opensAt.getTime()) {
    return { allowed: false, reason: "LATE" };
  }
  // Para bloqueio de entrada tardia, a confirmação antecipada reserva uma vaga;
  // as questões só ficam disponíveis quando o relógio do servidor alcança a abertura.
  const start = beforeOpening ? application.opensAt!.getTime() : now;
  const durationEnd = application.durationMinutes === null ? null : start + application.durationMinutes * 60_000;
  const closes = application.closesAt?.getTime() ?? null;
  const deadline = application.lateEntryPolicy === "allow_with_full_duration" && durationEnd !== null
    ? durationEnd
    : durationEnd === null ? closes : closes === null ? durationEnd : Math.min(durationEnd, closes);
  return { allowed: true, startsAt: new Date(start), deadline: deadline === null ? null : new Date(deadline) };
}

export function attemptDisposition(
  status: ExamApplicationStatus,
  deadline: Date | null,
  serverNow: Date,
): "active" | "paused" | "expired" {
  if (status === "closed" || status === "archived" || (deadline && serverNow.getTime() >= deadline.getTime())) {
    return "expired";
  }
  return status === "open" ? "active" : "paused";
}
