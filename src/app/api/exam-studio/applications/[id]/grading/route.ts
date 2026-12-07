import { gradingOverviewEndpoint } from "@/server/exam-studio/gradingHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) =>
  gradingOverviewEndpoint(request, context.params);
