import { applicationParticipantRevokeEndpoint } from "@/server/exam-studio/applicationHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string; participantId: string }> }) =>
  applicationParticipantRevokeEndpoint(request, context.params);
