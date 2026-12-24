import { NextRequest, NextResponse } from "next/server";
import { runDaily } from "../../../../lib/server/services/daily-service";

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

  // Everyone with an account, the owner first. `run` is the owner's own run.
  const all = await runDaily();
  return NextResponse.json({ ok: true, run: all[0]?.run ?? null, people: all.length, results: all.map(({ email: _who, run, ...r }) => ({ ...r, automation: run?.status ?? null })) });
}
