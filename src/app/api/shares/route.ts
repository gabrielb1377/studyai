import { NextResponse } from "next/server";
import { jsonBody, requireActiveSession, requireCsrf, requireUser } from "@/server/auth/http";
import { collaborationError, collaborationRateLimit } from "@/server/collaboration/http";
import { ShareService } from "@/server/sharing/ShareService";

export async function POST(request: Request) {
  try {
    requireCsrf(request);
    const user = requireUser(request);
    await requireActiveSession(request, user);
    await collaborationRateLimit(user.sub);
    const body = await jsonBody<unknown>(request, 512 * 1024);
    return NextResponse.json(await ShareService.create(user.sub, body), { status: 201 });
  } catch (error) {
    return collaborationError(error);
  }
}
