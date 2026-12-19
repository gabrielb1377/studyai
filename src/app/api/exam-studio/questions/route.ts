import { collection } from "@/server/exam-studio/http";

export const runtime = "nodejs";

export function GET(request: Request) {
  return collection(request, "questions");
}

export function POST(request: Request) {
  return collection(request, "questions");
}
