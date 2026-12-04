import { versionsCollectionEndpoint } from "@/server/exam-studio/publishHttp";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return versionsCollectionEndpoint(request, context.params);
}
