import { versionExportEndpoint } from "@/server/exam-studio/publishHttp";

export function GET(request: Request, context: { params: Promise<{ id: string; versionId: string }> }) {
  return versionExportEndpoint(request, context.params);
}
