import { publishEndpoint } from "@/server/exam-studio/publishHttp";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return publishEndpoint(request, context.params);
}

export function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return publishEndpoint(request, context.params);
}
