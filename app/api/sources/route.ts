import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { SOURCE_META, type JobSource } from "../../../lib/job-sources";
import { dbSourceBudget } from "../../../lib/server/source-budget";
import { dbSourceHealth, PAUSE_AFTER_FAILED_RUNS } from "../../../lib/server/source-health";

export const runtime = "nodejs";

// Keyed job sources: whether each server key is set (never its value) and
// this month's calls against its free-tier budget.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const budget = dbSourceBudget();
  const keyed = (Object.keys(SOURCE_META) as JobSource[]).filter(s => SOURCE_META[s].monthlyBudget !== undefined);
  return NextResponse.json({
    sources: keyed.map(s => ({
      source: s,
      label: SOURCE_META[s].label,
      envKey: SOURCE_META[s].envKey,
      keySet: SOURCE_META[s].envKey ? !!process.env[SOURCE_META[s].envKey!] : true,
      used: budget.used(s),
      cap: budget.cap(s),
    })),
    // Every source with failures on record: paused after PAUSE_AFTER_FAILED_RUNS failed runs in a row.
    pauseAfter: PAUSE_AFTER_FAILED_RUNS,
    health: Object.entries(dbSourceHealth().all())
      .filter(([, h]) => h.consecutiveFailures > 0 || h.pausedAt)
      .map(([key, h]) => ({ key, ...h })),
  });
}

// Resume a paused source: { "resume": "<key>" }.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { resume } = await req.json().catch(() => ({})) as { resume?: string };
  if (!resume) return NextResponse.json({ error: "Missing resume" }, { status: 400 });
  dbSourceHealth().resume(resume);
  return NextResponse.json({ ok: true });
}
