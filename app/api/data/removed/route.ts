import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { removedJobs, restoreJob } from "../../../../lib/server/services/clean-jobs";

export const runtime = "nodejs";
// Jobs taken off the list for age, and bringing one back.
export async function GET() { const s = await getSession(); return s ? NextResponse.json({ jobs: removedJobs(s.email) }) : NextResponse.json({ error: "Unauthorized" }, { status: 401 }); }
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await req.json().catch(() => ({})) as { id?: string };
  return restoreJob(s.email, String(id ?? "")) ? NextResponse.json({ ok: true, jobs: removedJobs(s.email) }) : NextResponse.json({ error: "It is no longer there." }, { status: 404 });
}
