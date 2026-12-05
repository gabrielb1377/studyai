import { attemptEndpoint } from "@/server/exam-studio/attemptHttp";
export const runtime = "nodejs";
export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return attemptEndpoint(request, context.params);
}

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return attemptEndpoint(request, context.params);
}
