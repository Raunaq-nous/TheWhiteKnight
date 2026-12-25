import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { connectGmail, disconnectGmail, gmailStatus, mailFrom, MailError, setMailFrom } from "../../../../lib/server/services/gmail-service";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 60;
const no = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });

export async function GET() { const s = await getSession(); return s ? NextResponse.json({ ...gmailStatus(s.email), from: mailFrom(s.email) }) : no(); }
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return no();
  if (!checkRateLimit(`gmail:${s.email}`, 8, 3600_000).allowed) return NextResponse.json({ error: "Too many tries. Wait an hour, so Google does not lock the account." }, { status: 429 });
  try {
    const b = await req.json() as { address?: unknown; password?: unknown };
    return NextResponse.json(await connectGmail(s.email, String(b.address ?? ""), String(b.password ?? "")));
  } catch (e) {
    if (e instanceof MailError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/mail/gmail", "Could not connect Gmail");
  }
}
// The address to write from, when Gmail is not connected.
export async function PUT(req: NextRequest) {
  const s = await getSession();
  if (!s) return no();
  try { setMailFrom(s.email, String((await req.json() as { from?: unknown }).from ?? "")); return NextResponse.json({ ...gmailStatus(s.email), from: mailFrom(s.email) }); } catch (e) {
    if (e instanceof MailError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/mail/gmail", "Could not save that address");
  }
}
export async function DELETE() { const s = await getSession(); if (!s) return no(); disconnectGmail(s.email); return NextResponse.json(gmailStatus(s.email)); }
