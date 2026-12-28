import { integrityEndpoint } from "@/server/exam-studio/integrityHttp";
export const POST = (request: Request, context: {params: Promise<{id: string; attemptId: string}>}) => integrityEndpoint(request, context.params, "review");
