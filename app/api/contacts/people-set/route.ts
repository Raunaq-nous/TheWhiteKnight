import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { profileRepo } from "../../../../lib/server/repositories";
import { hasOwnSearchKey, withOwnerSearchKeys } from "../../../../lib/server/services/contact-search-service";
import { withStage } from "../../../../lib/server/personal";
import { AllowanceError, takeSearches } from "../../../../lib/server/usage";
import { buildPeopleSet } from "../../../../lib/server/services/people-set-service";
import { manualPeopleSearches } from "../../../../lib/people-set";
import { errorResponse } from "../../../../lib/server/route-error";
import type { Application } from "../../../../lib/store";

export const runtime = "nodejs";
export const maxDuration = 90;

// The hiring manager and likely referrals for one job. Discovery only: nothing is sent to anyone.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const rl = checkRateLimit(`people-set:${session.email}`, 10, 60_000);
    if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSecs) } });
    const { app } = await req.json() as { app?: Application };
    if (!app?.company || !app.role) return NextResponse.json({ error: "Missing job" }, { status: 400 });
    const profile = profileRepo.get(session.email);
    if (!profile) return NextResponse.json({ error: "Add your profile first" }, { status: 400 });
    const manual = manualPeopleSearches(app.company, profile);
    // Without an allowance there is still a way on: links to look yourself.
    if (!hasOwnSearchKey(session.email)) try { takeSearches(session.email, 10); } catch (e) { if (!(e instanceof AllowanceError)) throw e; return NextResponse.json({ error: e.message, manual }, { status: e.status }); }
    try {
      return NextResponse.json({ set: await buildPeopleSet(app, withStage(session.email, profile), withOwnerSearchKeys(session.email)), manual });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message, manual }, { status: 502 });
    }
  } catch (e) {
    return errorResponse(e, "/api/contacts/people-set", "Could not find people for this job");
  }
}
