import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { getSheet, saveSheet } from "../../../../lib/server/services/apply-kit-service";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";

export async function GET() {
  const s = await getSession();
  return s ? NextResponse.json(getSheet(s.email)) : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
export async function PUT(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try { return NextResponse.json({ sheet: saveSheet(s.email, await req.json()), started: true }); } catch (e) { return errorResponse(e, "/api/apply/sheet", "Could not save the sheet"); }
}
