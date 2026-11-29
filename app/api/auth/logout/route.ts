import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME } from "../../../../lib/session";
import { deleteSession } from "../../../../lib/server/auth";

export const runtime = "nodejs";

// Ends the session in the database (so the token is dead even if copied) and clears the cookie.
export async function POST(req: NextRequest) {
  try { deleteSession(req.cookies.get(COOKIE_NAME)?.value); } catch (e) { console.error("[CareerOS] logout could not remove the session:", e instanceof Error ? e.message : e); }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NAME, "", { maxAge: 0, path: "/" });
  return res;
}
