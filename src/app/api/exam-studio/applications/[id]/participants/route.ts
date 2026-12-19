import { applicationParticipantsEndpoint } from "@/server/exam-studio/applicationHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  applicationParticipantsEndpoint(request, context.params);
