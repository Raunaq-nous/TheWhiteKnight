import { NextRequest, NextResponse } from "next/server";
import { runDaily, type DailyResult } from "../../../../lib/server/services/daily-service";

export const runtime = "nodejs";
export const maxDuration = 300; // scanning + scoring + drafting several jobs can take a while

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret");
  if (!secret || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!process.env.ADMIN_EMAIL) {
    return NextResponse.json({ error: "ADMIN_EMAIL not configured" }, { status: 500 });
  }

  // Everyone with an account, the owner first. Scoring and drafting take many
  // minutes, so the work goes on after the answer; ?wait=1 waits for it. A
  // second call while one is running starts nothing.
  const g = globalThis as { __careeros_daily_all?: Promise<DailyResult[]> | null };
  if (g.__careeros_daily_all) return NextResponse.json({ ok: true, started: false, reason: "already running" }, { status: 202 });
  const all = g.__careeros_daily_all = runDaily();
  void all.then(
    r => console.log(`[CareerOS] daily run finished: ${JSON.stringify(summary(r))}`),
    e => console.error("[CareerOS] daily run failed:", (e as Error).message),
  ).finally(() => { g.__careeros_daily_all = null; });
  if (req.nextUrl.searchParams.get("wait") !== "1") return NextResponse.json({ ok: true, started: true }, { status: 202 });
  return NextResponse.json({ ok: true, people: summary(await all) });
}

/** Counts only: no names or addresses in the log. */
function summary(all: DailyResult[]) {
  return all.map(r => ({ newRoles: r.roles?.fresh ?? null, list: r.list && { stage: r.list.stage, read: r.list.read, matching: r.list.matching, local: r.list.local, scored: r.list.scored, worth: r.list.worth, picked: r.list.picked, left: r.list.left, notes: r.list.notes }, automation: r.run?.status ?? null, ...(r.error ? { error: r.error } : {}) }));
}
