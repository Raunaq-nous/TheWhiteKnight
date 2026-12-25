import { NextRequest, NextResponse } from "next/server";
import { verifyCredentials, createSession, sessionCookieOptions } from "../../../../lib/server/auth";
import { addressOf, failedTry, tooManyTries } from "../../../../lib/server/who";
import { COOKIE_NAME } from "../../../../lib/session";

export const runtime = "nodejs";

// Every failed sign-in says the same thing, whatever went wrong: the real
// cause (if it was not simply a wrong password) goes to the server log.
export const WRONG_LOGIN = "Wrong email or password";

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json().catch(() => ({})) as { email?: string; password?: string };
    if (!email || !password) {
      return NextResponse.json({ error: "Enter your email and password" }, { status: 400 });
    }

    // Guessing is slowed: per account from one place, per account from anywhere, and per place.
    const from = addressOf(req), who = email.trim().toLowerCase().slice(0, 200), wait = tooManyTries([[`${who}|${from}`, 8], [who, 40], [from, 60]]);
    if (wait) return NextResponse.json({ error: `Too many tries. Wait ${Math.ceil(wait / 60)} minutes, then try again.` }, { status: 429, headers: { "Retry-After": String(wait) } });

    const user = await verifyCredentials(email, password);
    if (!user) { failedTry([`${who}|${from}`, who, from]); }
    if (!user) return NextResponse.json({ error: WRONG_LOGIN }, { status: 401 });

    const res = NextResponse.json({ ok: true, email: user.email, isAdmin: user.role === "admin" });
    res.cookies.set(COOKIE_NAME, createSession(user.email), sessionCookieOptions());
    return res;
  } catch (e) {
    console.error("[CareerOS] /api/auth/login failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: WRONG_LOGIN }, { status: 500 });
  }
}
