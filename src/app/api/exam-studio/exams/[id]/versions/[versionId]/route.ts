import { versionDetailEndpoint } from "@/server/exam-studio/publishHttp";

export function GET(request: Request, context: { params: Promise<{ id: string; versionId: string }> }) {
  return versionDetailEndpoint(request, context.params);
}
