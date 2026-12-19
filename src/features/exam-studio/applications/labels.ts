import type {
  AnswerKeyVisibility,
  ApplicationInviteKind,
  ApplicationInviteStatus,
  ExamApplicationStatus,
  LateEntryPolicy,
  ParticipantStatus,
  ReconnectPolicy,
  ScoreVisibility,
} from "./contracts";

export const applicationStatusLabels: Record<ExamApplicationStatus, string> = {
  draft: "Rascunho",
  scheduled: "Agendada",
  open: "Aberta",
  paused: "Pausada",
  closed: "Encerrada",
  archived: "Arquivada",
};

export const lateEntryPolicyLabels: Record<LateEntryPolicy, string> = {
  block: "Bloquear entrada após abertura",
  allow_until_close: "Permitir até o horário de encerramento",
  allow_with_full_duration: "Permitir com duração integral",
};

export const reconnectPolicyLabels: Record<ReconnectPolicy, string> = {
  allow_resume: "Permitir retomar na mesma tentativa",
  allow_resume_within_grace: "Permitir retomar dentro da janela de tolerância",
  single_session_lock: "Bloquear troca de sessão sem liberação",
};

export const scoreVisibilityLabels: Record<ScoreVisibility, string> = {
  immediate: "Imediata após envio",
  after_close: "Após encerramento da aplicação",
  manual: "Liberação manual pelo organizador",
};

export const answerKeyVisibilityLabels: Record<AnswerKeyVisibility, string> = {
  never: "Não liberar gabarito",
  after_close: "Após encerramento da aplicação",
  manual: "Liberação manual pelo organizador",
};

export const inviteKindLabels: Record<ApplicationInviteKind, string> = {
  private_invite: "Convite privado (e-mail)",
  access_code: "Código de acesso",
};

export const inviteStatusLabels: Record<ApplicationInviteStatus, string> = {
  active: "Ativo",
  exhausted: "Esgotado",
  revoked: "Revogado",
  expired: "Expirado",
};

export const participantStatusLabels: Record<ParticipantStatus, string> = {
  accepted: "Autorizado",
  declined: "Recusado",
  revoked: "Revogado",
};

export function formatDateTimeBr(value: string | null): string {
  if (!value) return "Sem definição";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Data inválida";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatScheduleWindow(opensAt: string | null, closesAt: string | null): string {
  if (!opensAt && !closesAt) return "Sem horário definido";
  if (opensAt && !closesAt) return `A partir de ${formatDateTimeBr(opensAt)}`;
  if (!opensAt && closesAt) return `Até ${formatDateTimeBr(closesAt)}`;
  return `${formatDateTimeBr(opensAt)} até ${formatDateTimeBr(closesAt)}`;
}

export function toLocalDateTimeInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalDateTimeInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}
