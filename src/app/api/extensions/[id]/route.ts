import { getExtensionEndpoint } from "@/server/extensions/extensionHttp";

export const runtime = "nodejs";
export const GET = (request: Request, context: { params: Promise<{ id: string }> }) => getExtensionEndpoint(request, context.params);
