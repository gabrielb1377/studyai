import { applicationAnalyticsEndpoint } from "@/server/exam-studio/analyticsHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  applicationAnalyticsEndpoint(request, context.params);
