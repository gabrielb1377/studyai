import { version } from "@/server/exam-studio/http";

export const runtime = "nodejs";

export function GET(request: Request, { params }: { params: Promise<{ id: string; versionId: string }> }) {
  return version(request, params);
}
