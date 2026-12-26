import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { AimError, getAim, markVersion, proposeAim, saveAim, suggestCompanies } from "../../../lib/server/services/aim-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 180;
const fail = (e: unknown) => (e instanceof AimError ? NextResponse.json({ error: e.message }, { status: e.status }) : errorResponse(e, "/api/aim", "That did not work"));

export async function GET() { const s = await getSession(); return s ? NextResponse.json({ aim: getAim(s.email) }) : NextResponse.json({ error: "Unauthorized" }, { status: 401 }); }
// save: what is on the screen. version: the list is about to be shown. propose, companies: ideas from the profile. Nothing is sent to anyone.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const b = await req.json() as { action?: string; aim?: unknown; what?: string; group?: string };
    if (b.action === "save") return NextResponse.json({ aim: saveAim(s.email, b.aim) });
    if (b.action === "version") return NextResponse.json({ aim: markVersion(s.email) });
    if (!checkRateLimit(`aim:${s.email}`, 20, 3600_000).allowed) return NextResponse.json({ error: "That is a lot in one hour. Try again later." }, { status: 429 });
    if (b.action === "propose") return NextResponse.json({ aim: await proposeAim(s.email, b.what === "page" || b.what === "groups" ? b.what : "both") });
    if (b.action === "companies") return NextResponse.json(await suggestCompanies(s.email, String(b.group ?? "")));
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) { return fail(e); }
}
