import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { exaKeyForRequest, hasOwnSearchKey } from "../../../../lib/server/services/contact-search-service";
import { BriefNeeds, makeOutreachBrief } from "../../../../lib/server/services/outreach-brief-service";
import { AllowanceError, takeSearches } from "../../../../lib/server/usage";
import { errorResponse } from "../../../../lib/server/route-error";
import type { ProviderSettings } from "../../../../lib/ai-client";
import type { Application } from "../../../../lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

// A sourced company problem and the portfolio tool that goes at it. Research only: nothing is sent.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const rl = checkRateLimit(`outreach-brief:${session.email}`, 10, 60_000);
    if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSecs) } });
    const { app, ownProblem, providerSettings } = await req.json() as { app?: Application; ownProblem?: string; providerSettings?: ProviderSettings };
    if (!app?.company || !app.role) return NextResponse.json({ error: "Missing job" }, { status: 400 });
    return NextResponse.json({ brief: await makeOutreachBrief(session.email, app, await exaKeyForRequest(), providerSettings, { ownProblem, beforeSearch: () => { if (!hasOwnSearchKey(session.email)) takeSearches(session.email, 13); } }) });
  } catch (e) {
    if (e instanceof BriefNeeds) return NextResponse.json({ error: e.message, noResearch: true }, { status: 422 });
    if (e instanceof AllowanceError && e.status === 409) return NextResponse.json({ error: "Web research is not open on this account yet. Use Solve their problem first on this page, or write the problem yourself.", noResearch: true }, { status: 409 });
    return errorResponse(e, "/api/outreach/brief", "Could not build the outreach brief");
  }
}
