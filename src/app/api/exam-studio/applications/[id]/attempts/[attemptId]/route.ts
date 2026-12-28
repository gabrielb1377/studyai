import { attemptEndpoint } from "@/server/exam-studio/attemptHttp";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; attemptId: string }> };
export function GET(request: Request, context: Context) {
  return attemptEndpoint(request, context.params);
}
export function POST(request: Request, context: Context) {
  return attemptEndpoint(request, context.params);
}
