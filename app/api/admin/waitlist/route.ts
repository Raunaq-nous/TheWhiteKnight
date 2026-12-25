import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { inviteNext, removeWaiting, waitlist } from "../../../../lib/server/waitlist";

export const runtime = "nodejs";
const no = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });

export async function GET() { return (await getSession())?.isAdmin ? NextResponse.json(waitlist()) : no(); }
// {action:"invite", count} makes invites for the next few; {action:"remove", email} takes one off. Nothing is sent.
export async function POST(req: NextRequest) {
  if (!(await getSession())?.isAdmin) return no();
  const b = await req.json().catch(() => ({})) as { action?: string; count?: number; email?: string };
  if (b.action === "invite") inviteNext(Number(b.count));
  else if (b.action === "remove" && b.email) removeWaiting(b.email);
  else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return NextResponse.json(waitlist());
}
