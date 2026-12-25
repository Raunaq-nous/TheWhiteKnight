import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { HelpError, helpFor, publishedAddress, saveHelpMessage, setHelp, startHelp, writeHelp } from "../../../lib/server/services/open-help-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 120;
const fail = (e: unknown) => (e instanceof HelpError ? NextResponse.json({ error: e.message }, { status: e.status }) : errorResponse(e, "/api/help", "That did not work"));

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try { return NextResponse.json(helpFor(s.email)); } catch (e) { return fail(e); }
}

// look: search again; write: draft an offer; address: the published contact of one person; state, message: keeping track. Nothing is sent.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const b = await req.json() as { action?: string; id?: string; state?: string; text?: string }, id = String(b.id ?? "");
    const limited = (key: string, n: number) => !checkRateLimit(`help-${key}:${s.email}`, n, 3600_000).allowed;
    if (b.action === "look") { if (limited("look", 4)) return NextResponse.json({ error: "You have looked several times this hour. The lists change slowly: try again later." }, { status: 429 }); startHelp(s.email); }
    else if (b.action === "write") { if (limited("write", 30)) return NextResponse.json({ error: "That is a lot in one hour. Try again later." }, { status: 429 }); await writeHelp(s.email, id); }
    else if (b.action === "address") { if (limited("address", 15)) return NextResponse.json({ error: "Too many addresses in one hour." }, { status: 429 }); return NextResponse.json({ address: await publishedAddress(s.email, id) }); }
    else if (b.action === "state" && ["saved", "writing", "helping", "hidden", "none"].includes(b.state ?? "")) setHelp(s.email, id, b.state as "saved");
    else if (b.action === "message" && typeof b.text === "string") saveHelpMessage(s.email, id, b.text);
    else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    return NextResponse.json(helpFor(s.email));
  } catch (e) { return fail(e); }
}
