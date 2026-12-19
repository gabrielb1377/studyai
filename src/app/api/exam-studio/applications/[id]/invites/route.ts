import { applicationInvitesEndpoint } from "@/server/exam-studio/applicationHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  applicationInvitesEndpoint(request, context.params);
export const POST = (request: Request, context: { params: Promise<{ id: string }> }) =>
  applicationInvitesEndpoint(request, context.params);
