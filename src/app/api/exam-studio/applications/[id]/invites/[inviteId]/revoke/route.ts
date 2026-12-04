import { applicationInviteRevokeEndpoint } from "@/server/exam-studio/applicationHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string; inviteId: string }> }) =>
  applicationInviteRevokeEndpoint(request, context.params);
