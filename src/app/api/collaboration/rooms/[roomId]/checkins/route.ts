import { NextResponse } from "next/server";
import { requireActiveSession, requireCsrf, requireUser } from "@/server/auth/http";
import { CollaborationService } from "@/server/collaboration/CollaborationService";
import { collaborationError, collaborationRateLimit } from "@/server/collaboration/http";

type Context = { params: Promise<{ roomId: string }> };

export async function POST(request: Request, { params }: Context) {
  try {
    requireCsrf(request);
    const user = requireUser(request);
    await requireActiveSession(request, user);
    await collaborationRateLimit(user.sub);
    await CollaborationService.checkin((await params).roomId, user.sub);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return collaborationError(error);
  }
}
