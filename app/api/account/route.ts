import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, getSession } from "../../../lib/session";
import { changePassword, deleteAccount, MIN_PASSWORD_LENGTH, verifyCredentials } from "../../../lib/server/auth";
import { failedTry, tooManyTries } from "../../../lib/server/who";
import { isOwner, usageToday } from "../../../lib/server/usage";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ email: session.email, owner: isOwner(session.email), usage: usageToday(session.email) });
}

// A new password for the signed-in person. Needs the old one; signs out their other devices.
export async function PATCH(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { password, next } = await req.json().catch(() => ({})) as { password?: string; next?: string };
    const wait = tooManyTries([[`change|${session.email}`, 8]]);
    if (wait) return NextResponse.json({ error: "Too many tries. Wait a while, then try again." }, { status: 429 });
    if (!password || !(await verifyCredentials(session.email, password))) { failedTry([`change|${session.email}`]); return NextResponse.json({ error: "That is not your password now." }, { status: 403 }); }
    if (!next || next.length < MIN_PASSWORD_LENGTH) return NextResponse.json({ error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` }, { status: 400 });
    await changePassword(session.email, next, req.cookies.get(COOKIE_NAME)?.value);
    return NextResponse.json({ ok: true });
  } catch (e) { return errorResponse(e, "/api/account", "Could not change the password"); }
}

// Deletes the signed-in person's account and everything stored for them. Needs their password again.
export async function DELETE(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (isOwner(session.email)) return NextResponse.json({ error: "The owner's account cannot be deleted here." }, { status: 403 });
    const { password } = await req.json().catch(() => ({})) as { password?: string };
    if (!password || !(await verifyCredentials(session.email, password))) return NextResponse.json({ error: "That password is not right." }, { status: 403 });
    deleteAccount(session.email);
    const res = NextResponse.json({ ok: true });
    res.cookies.set(COOKIE_NAME, "", { maxAge: 0, path: "/" });
    return res;
  } catch (e) {
    return errorResponse(e, "/api/account", "Could not delete the account");
  }
}
