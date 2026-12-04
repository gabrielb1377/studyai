import { ConnectivityService } from "@/features/platform/ConnectivityService";
import type { SessionOperation } from "@/features/account/SessionOperationManager";
import type { Page } from "../contracts";
import type {
  CreateApplicationInviteRequest,
  CreateApplicationInviteResponse,
  CreateExamApplicationRequest,
  ExamApplicationDetailResponse,
  ExamApplicationErrorBody,
  ExamApplicationErrorCode,
  ExamApplicationInvite,
  ExamApplicationOrganizerDetail,
  ExamApplicationParticipant,
  ExamApplicationStatus,
  ExamApplicationSummary,
  ParticipantApplicationView,
  RespondApplicationInviteRequest,
  RespondApplicationInviteResponse,
  UpdateExamApplicationRequest,
} from "./contracts";

export class ExamApplicationApiError extends Error {
  constructor(
    readonly status: number,
    readonly code:
      | ExamApplicationErrorCode
      | "AUTH_REQUIRED"
      | "CSRF_INVALID"
      | "SESSION_CHANGED"
      | "RATE_LIMITED"
      | "UNKNOWN",
    readonly field?: string,
    readonly currentRevision?: number,
  ) {
    super(code);
  }
}

function csrfToken() {
  return (
    document.cookie
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith("studyai_csrf="))
      ?.split("=")
      .slice(1)
      .join("=") ?? ""
  );
}

async function apiRequest<T>(url: string, init: RequestInit & { operation: SessionOperation }): Promise<T> {
  const { operation, ...rest } = init;
  operation.assertCurrent();
  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      cache: "no-store",
      signal: operation.signal,
      headers: {
        ...(rest.body ? { "content-type": "application/json" } : {}),
        ...(rest.headers ?? {}),
        "x-studyai-session-user": operation.userId,
        ...(rest.method && rest.method !== "GET" ? { "x-csrf-token": csrfToken() } : {}),
      },
    });
  } catch (error) {
    if (!operation.signal.aborted) ConnectivityService.reportNetworkFailure(error);
    throw error;
  }
  operation.assertCurrent();
  ConnectivityService.reportNetworkSuccess();
  const data = (await response.json().catch(() => ({}))) as Partial<ExamApplicationErrorBody> & { error?: string };
  operation.assertCurrent();
  if (!response.ok) {
    const code = (response.status === 429 ? "RATE_LIMITED" : data.error ?? "UNKNOWN") as ExamApplicationApiError["code"];
    throw new ExamApplicationApiError(response.status, code, data.field, data.currentRevision);
  }
  return data as T;
}

export const ExamApplicationClient = {
  listOrganizerApplications(
    filters: { page?: number; limit?: number; status?: ExamApplicationStatus; examId?: string },
    operation: SessionOperation,
  ) {
    const params = new URLSearchParams({ scope: "organizer" });
    if (filters.page) params.set("page", String(filters.page));
    if (filters.limit) params.set("limit", String(filters.limit));
    if (filters.status) params.set("status", filters.status);
    if (filters.examId) params.set("examId", filters.examId);
    return apiRequest<Page<ExamApplicationSummary>>(`/api/exam-studio/applications?${params.toString()}`, { operation });
  },

  listParticipantApplications(filters: { page?: number; limit?: number }, operation: SessionOperation) {
    const params = new URLSearchParams({ scope: "participant" });
    if (filters.page) params.set("page", String(filters.page));
    if (filters.limit) params.set("limit", String(filters.limit));
    return apiRequest<Page<ParticipantApplicationView>>(`/api/exam-studio/applications?${params.toString()}`, { operation });
  },

  createApplication(payload: CreateExamApplicationRequest, operation: SessionOperation) {
    return apiRequest<ExamApplicationOrganizerDetail>("/api/exam-studio/applications", {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    });
  },

  getApplication(id: string, operation: SessionOperation) {
    return apiRequest<ExamApplicationDetailResponse>(`/api/exam-studio/applications/${encodeURIComponent(id)}`, {
      operation,
    });
  },

  updateApplication(id: string, payload: UpdateExamApplicationRequest, operation: SessionOperation) {
    return apiRequest<ExamApplicationOrganizerDetail>(`/api/exam-studio/applications/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
      operation,
    });
  },

  listInvites(id: string, operation: SessionOperation) {
    return apiRequest<{ items: ExamApplicationInvite[] }>(
      `/api/exam-studio/applications/${encodeURIComponent(id)}/invites`,
      { operation },
    );
  },

  createInvite(id: string, payload: CreateApplicationInviteRequest, operation: SessionOperation) {
    return apiRequest<CreateApplicationInviteResponse>(
      `/api/exam-studio/applications/${encodeURIComponent(id)}/invites`,
      {
        method: "POST",
        body: JSON.stringify(payload),
        operation,
      },
    );
  },

  revokeInvite(id: string, inviteId: string, operation: SessionOperation) {
    return apiRequest<ExamApplicationInvite>(
      `/api/exam-studio/applications/${encodeURIComponent(id)}/invites/${encodeURIComponent(inviteId)}/revoke`,
      { method: "POST", operation },
    );
  },

  listParticipants(id: string, operation: SessionOperation) {
    return apiRequest<{ items: ExamApplicationParticipant[] }>(
      `/api/exam-studio/applications/${encodeURIComponent(id)}/participants`,
      { operation },
    );
  },

  revokeParticipant(id: string, participantId: string, operation: SessionOperation) {
    return apiRequest<ExamApplicationParticipant>(
      `/api/exam-studio/applications/${encodeURIComponent(id)}/participants/${encodeURIComponent(participantId)}/revoke`,
      { method: "POST", operation },
    );
  },

  respondToInvite(payload: RespondApplicationInviteRequest, operation: SessionOperation) {
    return apiRequest<RespondApplicationInviteResponse>("/api/exam-studio/applications/invites/respond", {
      method: "POST",
      body: JSON.stringify(payload),
      operation,
    });
  },
};

export function describeApplicationError(error: unknown): string {
  if (error instanceof ExamApplicationApiError) {
    switch (error.code) {
      case "REVISION_CONFLICT":
        return "Esta aplicação foi alterada em outra aba. Recarregue os dados antes de salvar novamente.";
      case "INVALID_STATUS_TRANSITION":
        return "A transição de estado solicitada não é permitida para o estado atual desta aplicação.";
      case "CONFIGURATION_LOCKED":
        return "Esta configuração não pode mais ser alterada com a aplicação aberta ou encerrada.";
      case "EXAM_VERSION_NOT_FOUND":
        return "A versão publicada selecionada não foi encontrada ou não pertence à sua conta.";
      case "INVITE_INVALID":
        return "Código de convite inválido. Verifique os caracteres informados e tente novamente.";
      case "INVITE_EXPIRED":
        return "Este convite expirou. Peça um novo convite ao organizador.";
      case "INVITE_REVOKED":
        return "Este convite foi revogado pelo organizador.";
      case "INVITE_EXHAUSTED":
        return "Este código atingiu o limite máximo de utilizações.";
      case "INVITE_EMAIL_MISMATCH":
        return "Este convite privado foi emitido para outro e-mail cadastrado.";
      case "INVITE_EMAIL_UNVERIFIED":
        return "Confirme o e-mail da sua conta antes de aceitar este convite privado.";
      case "APPLICATION_NOT_ACCEPTING":
        return "Esta aplicação já foi encerrada ou arquivada e não aceita novos convites ou ingressos.";
      case "ORGANIZER_CANNOT_JOIN":
        return "O organizador proprietário não pode ingressar na própria aplicação como participante.";
      case "ALREADY_PARTICIPATING":
        return "Sua conta já está registrada nesta aplicação.";
      case "PARTICIPATION_REVOKED":
        return "Seu acesso a esta aplicação foi revogado pelo organizador.";
      case "RATE_LIMITED":
        return "Muitas tentativas em sequência. Aguarde alguns instantes antes de tentar novamente.";
      case "EXAM_STUDIO_UNAVAILABLE":
        return "Serviço de aplicações temporariamente indisponível. Verifique a conexão com o PostgreSQL.";
      case "INVALID_INPUT":
        return error.field
          ? `Verifique o campo "${error.field}" e tente novamente.`
          : "Verifique os dados informados e tente novamente.";
      case "NOT_FOUND":
        return "Aplicação não encontrada ou sem permissão de acesso.";
      default:
        return "Não foi possível concluir a operação agora.";
    }
  }
  return error instanceof Error ? error.message : "Não foi possível concluir a operação agora.";
}
