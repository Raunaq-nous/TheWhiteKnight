import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { explain, saveDraft, opportunitiesFor, OppError, setState, start, tick } from "../../../lib/server/services/opportunities-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 120;
const fail = (e: unknown) => (e instanceof OppError ? NextResponse.json({ error: e.message }, { status: e.status }) : errorResponse(e, "/api/opportunities", "Could not load opportunities"));

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try { return NextResponse.json(await opportunitiesFor(s.email)); } catch (e) { return fail(e); }
}

// explain: why the top ones suit them; start: a first plan; state/tick: keeping track.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const b = await req.json() as { action?: string; id?: string; state?: string; step?: number; done?: boolean; result?: string; text?: string }, id = String(b.id ?? "");
    if (b.action === "state" && ["saved", "doing", "done", "hidden", "none"].includes(b.state ?? "")) await setState(s.email, id, b.state as "saved", typeof b.result === "string" ? { result: b.result } : {});
    else if (b.action === "draft" && typeof b.text === "string") saveDraft(s.email, id, b.text);
    else if (b.action === "tick" && Number.isInteger(b.step)) tick(s.email, id, b.step!, !!b.done);
    else if (b.action === "explain" || b.action === "start") {
      if (!checkRateLimit(`opp:${s.email}`, 30, 3600_000).allowed) return NextResponse.json({ error: "That is a lot in one hour. Try again later." }, { status: 429 });
      if (b.action === "explain") return NextResponse.json(await explain(s.email));
      await start(s.email, id);
    } else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    return NextResponse.json(await opportunitiesFor(s.email));
  } catch (e) { return fail(e); }
}
