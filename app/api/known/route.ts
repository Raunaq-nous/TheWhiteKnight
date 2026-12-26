import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { getKnown, KnownError, saveKnown } from "../../../lib/server/services/known-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export async function GET() { const s = await getSession(); return s ? NextResponse.json({ known: getKnown(s.email) }) : NextResponse.json({ error: "Unauthorized" }, { status: 401 }); }
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try { return NextResponse.json({ known: saveKnown(s.email, (await req.json() as { known?: unknown }).known) }); }
  catch (e) { return e instanceof KnownError ? NextResponse.json({ error: e.message }, { status: 400 }) : errorResponse(e, "/api/known", "That did not work"); }
}
