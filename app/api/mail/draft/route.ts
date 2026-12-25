import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { MailError, prepareMail } from "../../../../lib/server/services/gmail-service";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 180;

// One message the person chose, into their own Drafts or opened in Gmail. Nothing is sent from here.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!checkRateLimit(`mail:${s.email}`, 60, 3600_000).allowed) return NextResponse.json({ error: "Too many messages in the last hour." }, { status: 429 });
  try {
    const b = await req.json() as Record<string, unknown>, t = (k: string) => (typeof b[k] === "string" ? b[k] as string : "");
    return NextResponse.json(await prepareMail(s.email, { to: t("to"), subject: t("subject"), text: t("text"), appId: t("appId") || undefined, resume: b.resume === true, how: b.how === "draft" ? "draft" : "opened" }));
  } catch (e) {
    if (e instanceof MailError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/mail/draft", "Could not prepare the message");
  }
}
