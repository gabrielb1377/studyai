import { toggleEndpoint } from "@/server/extensions/extensionHttp";

export const runtime = "nodejs";
export const POST = (request: Request, context: { params: Promise<{ id: string }> }) => toggleEndpoint(request, context.params);
