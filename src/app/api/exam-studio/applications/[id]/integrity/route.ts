import { integrityEndpoint } from "@/server/exam-studio/integrityHttp";
export const GET = (request: Request, context: {params: Promise<{id: string}>}) => integrityEndpoint(request, context.params, "timeline");
