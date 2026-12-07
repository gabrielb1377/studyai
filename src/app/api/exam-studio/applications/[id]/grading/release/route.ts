import { releaseResultsEndpoint } from "@/server/exam-studio/gradingHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string }> }) =>
  releaseResultsEndpoint(request, context.params);
