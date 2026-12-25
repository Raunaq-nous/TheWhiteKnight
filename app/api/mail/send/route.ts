import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { MailError } from "../../../../lib/server/services/gmail-service";
import { sendNow } from "../../../../lib/server/services/gmail-send";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 180;

// Sends one message from the signed-in person's own Gmail, because they pressed Send on it. Recorded as an approval.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!checkRateLimit(`send:${s.email}`, 20, 3600_000).allowed) return NextResponse.json({ error: "Too many emails in the last hour." }, { status: 429 });
  try {
    const b = await req.json() as Record<string, unknown>, t = (k: string) => (typeof b[k] === "string" ? b[k] as string : "");
    await sendNow(s.email, { to: t("to"), subject: t("subject"), text: t("text"), appId: t("appId") || undefined, resume: b.resume === true });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof MailError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/mail/send", "It could not be sent");
  }
}
