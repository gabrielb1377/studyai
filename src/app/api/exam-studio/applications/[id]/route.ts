import { applicationDetailEndpoint } from "@/server/exam-studio/applicationHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  applicationDetailEndpoint(request, context.params);
export const PATCH = (request: Request, context: { params: Promise<{ id: string }> }) =>
  applicationDetailEndpoint(request, context.params);
