import { NextResponse } from "next/server";
import { requireActiveSession, requireUser } from "@/server/auth/http";
import { ByokUsageService } from "@/server/ai/ByokUsageService";
import { collaborationError } from "@/server/collaboration/http";

export async function GET(request: Request) {
  try {
    const user = requireUser(request);
    await requireActiveSession(request, user);
    return NextResponse.json(await ByokUsageService.monthly(user.sub), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return collaborationError(error);
  }
}
