import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { makeSolver, SolverError, writeSolverMessage } from "../../../lib/server/services/solver-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 180;

// make: the problem, the roadblocks and a small tool for one saved job. message: a draft from them. Nothing is sent.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!checkRateLimit(`solver:${s.email}`, 30, 3600_000).allowed) return NextResponse.json({ error: "That is a lot in one hour. Try again later." }, { status: 429 });
  try {
    const b = await req.json() as { action?: string; appId?: string; own?: string; channel?: string; to?: { name?: string; title?: string }; as?: string; keep?: boolean }, id = String(b.appId ?? "");
    if (b.action === "make") return NextResponse.json({ solver: await makeSolver(s.email, id, typeof b.own === "string" ? b.own : "") });
    if (b.action === "message") return NextResponse.json(await writeSolverMessage(s.email, id, b.channel === "linkedin" ? "linkedin" : "email", b.to?.name ? { name: String(b.to.name), title: b.to.title ? String(b.to.title) : undefined } : undefined, { as: b.as === "referral" || b.as === "founder" ? b.as : "hiring", keep: b.keep !== false }));
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    if (e instanceof SolverError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/solver", "It could not be worked out");
  }
}
