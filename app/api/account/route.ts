import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, getSession } from "../../../lib/session";
import { deleteAccount, verifyCredentials } from "../../../lib/server/auth";
import { isOwner, usageToday } from "../../../lib/server/usage";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ email: session.email, owner: isOwner(session.email), usage: usageToday(session.email) });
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
