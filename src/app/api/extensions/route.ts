import { importExtensionEndpoint, listExtensionsEndpoint } from "@/server/extensions/extensionHttp";

export const runtime = "nodejs";
export const GET = (request: Request) => listExtensionsEndpoint(request);
export const POST = (request: Request) => importExtensionEndpoint(request);
