import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "../../../lib/rate-limit";
import { askForInvite } from "../../../lib/server/waitlist";
import { addressOf } from "../../../lib/server/who";

export const runtime = "nodejs";

// Open to anyone: asks for an invite. The answer is the same whether or not the address was known.
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({})) as { email?: unknown; wants?: unknown; site?: unknown };
  // A field people do not see: only a program fills it in.
  if (b.site) return NextResponse.json({ ok: true });
  // A college or an office shares one address, so this is generous; the second line stops a flood from many.
  if (!checkRateLimit(`wait:${addressOf(req)}`, 30, 3600_000).allowed || !checkRateLimit("wait:all", 3000, 3600_000).allowed) return NextResponse.json({ error: "Too many people at once from here. Try again in an hour." }, { status: 429 });
  if (!askForInvite(String(b.email ?? ""), typeof b.wants === "string" ? b.wants : "")) return NextResponse.json({ error: "That does not look like an email address." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
