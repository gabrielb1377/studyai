import { preview } from "@/server/exam-studio/http";

export const runtime = "nodejs";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return preview(request, params);
}
