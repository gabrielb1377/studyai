import { detail } from "@/server/exam-studio/http";

export const runtime = "nodejs";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return detail(request, "questions", params);
}

export function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return detail(request, "questions", params);
}

export function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return detail(request, "questions", params);
}
