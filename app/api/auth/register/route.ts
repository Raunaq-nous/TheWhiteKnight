import { NextRequest, NextResponse } from "next/server";
import { registerWithInvite, createSession, sessionCookieOptions, MIN_PASSWORD_LENGTH } from "../../../../lib/server/auth";
import { addressOf, failedTry, tooManyTries } from "../../../../lib/server/who";
import { COOKIE_NAME } from "../../../../lib/session";

export const runtime = "nodejs";

const REFUSALS = {
  invalid_invite: { error: "Invalid invite code", status: 400 },
  invite_used: { error: "This invite code has already been used", status: 400 },
  exists: { error: "An account with this email already exists", status: 409 },
} as const;

export async function POST(req: NextRequest) {
  try {
    const { email, password, inviteCode } = await req.json().catch(() => ({})) as { email?: string; password?: string; inviteCode?: string };

    if (!email || !password || !inviteCode) {
      return NextResponse.json({ error: "Email, password, and invite code are required" }, { status: 400 });
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` }, { status: 400 });
    }

    const from = addressOf(req), wait = tooManyTries([[`join|${from}`, 15]]);
    if (wait) return NextResponse.json({ error: `Too many tries. Wait ${Math.ceil(wait / 60)} minutes, then try again.` }, { status: 429 });
    const result = await registerWithInvite(email, password, inviteCode.trim());
    if (!result.ok) {
      failedTry([`join|${from}`]);
      const r = REFUSALS[result.reason];
      return NextResponse.json({ error: r.error }, { status: r.status });
    }

    const res = NextResponse.json({ ok: true, email: result.user.email });
    res.cookies.set(COOKIE_NAME, createSession(result.user.email), sessionCookieOptions());
    return res;
  } catch (e) {
    console.error("[CareerOS] /api/auth/register failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not create the account. Check the details and try again." }, { status: 500 });
  }
}
