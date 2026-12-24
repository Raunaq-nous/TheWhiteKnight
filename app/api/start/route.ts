import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { addPlanCompanies, confirmPlan, proposePlan, readStart, type StartAnswers, type StartText } from "../../../lib/server/services/start-service";
import { profileRepo } from "../../../lib/server/repositories";
import { savedPlan, withStage } from "../../../lib/server/personal";
import { isOwner } from "../../../lib/server/usage";
import { errorResponse } from "../../../lib/server/route-error";
import type { CareerPlan } from "../../../lib/career-plan";
import type { Profile } from "../../../lib/profile";
import type { ProviderSettings } from "../../../lib/ai-client";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = profileRepo.get(session.email);
  return NextResponse.json({ owner: isOwner(session.email), profile: p && withStage(session.email, p), plan: savedPlan(session.email) });
}

type Body = {
  action?: "read" | "plan" | "confirm" | "companies"; providerSettings?: ProviderSettings;
  texts?: StartText[]; github?: string; website?: string; pdf?: { name: string; text: string };
  profile?: Profile; answers?: StartAnswers; plan?: CareerPlan;
};

// Getting started: read what the person brings, propose a plan, save the one they agree to, find job boards.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const rl = checkRateLimit(`start:${session.email}`, 12, 60_000);
    if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSecs) } });
    // The owner's account has its own setup; this flow would replace parts of it.
    if (isOwner(session.email)) return NextResponse.json({ error: "Your account already has its own setup. This page is for the people you invite." }, { status: 409 });
    const b = await req.json() as Body;
    if (b.action === "read") return NextResponse.json(await readStart(session.email, { texts: (b.texts ?? []).slice(0, 6), github: b.github, website: b.website, pdf: b.pdf }, b.providerSettings));
    if (b.action === "plan") {
      if (!b.profile || !b.answers) return NextResponse.json({ error: "Missing profile" }, { status: 400 });
      return NextResponse.json(await proposePlan(session.email, b.profile, b.answers, b.providerSettings));
    }
    if (b.action === "confirm") {
      if (!b.plan) return NextResponse.json({ error: "Missing plan" }, { status: 400 });
      return NextResponse.json({ plan: confirmPlan(session.email, b.plan) });
    }
    if (b.action === "companies") return NextResponse.json(await addPlanCompanies(session.email));
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return errorResponse(e, "/api/start", "That step did not work");
  }
}
