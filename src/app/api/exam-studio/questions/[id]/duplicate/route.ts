import { duplicate } from "@/server/exam-studio/http";

export const runtime = "nodejs";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return duplicate(request, "questions", params);
}
