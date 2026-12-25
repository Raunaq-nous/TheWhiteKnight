import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { limitFor } from "../../../lib/company-limits";
import type { DailySettings } from "../../../lib/daily-list";
import { applicationRepo } from "../../../lib/server/repositories";
import { dailyBudget, getDailySettings, isRunning, lastRun, listsAhead, runDailyList, saveDailySettings } from "../../../lib/server/services/daily-list-service";
import { SOURCE_META, type JobSource } from "../../../lib/job-sources";
import { aiSpentToday, isOwner, limitsOf, runAs } from "../../../lib/server/usage";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";

function view(email: string) {
  const apps = applicationRepo.list(email);
  const waiting = apps.filter(a => a.dailyPick && (a.status === "sourced" || a.status === "reviewed"))
    .sort((a, b) => b.dailyPick!.date.localeCompare(a.dailyPick!.date) || a.dailyPick!.rank - b.dailyPick!.rank);
  const weekAgo = Date.now() - 7 * 86_400_000;
  return {
    settings: getDailySettings(email), run: lastRun(email), running: isRunning(email), ahead: listsAhead(email),
    needsPlan: limitsOf(email).plan?.id === "free" && !isOwner(email),
    budget: { spent: aiSpentToday(email), limit: dailyBudget(email) },
    appliedThisWeek: apps.filter(a => a.appliedAt && new Date(a.appliedAt).getTime() > weekAgo).length,
    picks: waiting.map(a => ({ id: a.id, slug: a.slug, company: a.company, role: a.role, location: a.location, score: a.score, url: a.sourceUrl, via: a.source && SOURCE_META[a.source as JobSource]?.category === "remote-board" ? SOURCE_META[a.source as JobSource].label : null, hasResume: !!a.resumeContent, pick: a.dailyPick, limit: limitFor(a.company, apps) })),
  };
}

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(view(session.email));
}

// {action:"run"} starts today's list now (it carries on after the answer); {action:"settings"} saves how it works.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { email } = session;
    const b = await req.json() as { action?: string; settings?: Partial<DailySettings> };
    if (b.action === "settings") { saveDailySettings(email, b.settings ?? {}); return NextResponse.json(view(email)); }
    if (b.action === "run") {
      const rl = checkRateLimit(`daily:${email}`, 4, 3600_000);
      if (!rl.allowed) return NextResponse.json({ error: "That has been run several times in the last hour. Try again later." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSecs) } });
      if (!isRunning(email)) void runAs(email, () => runDailyList(email, { force: true })).catch(e => console.error("[CareerOS] daily list failed:", (e as Error).message));
      return NextResponse.json(view(email), { status: 202 });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return errorResponse(e, "/api/daily", "Could not run the daily list");
  }
}
