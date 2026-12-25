import { NextRequest, NextResponse } from "next/server";
import { MIN_PASSWORD_LENGTH, useReset } from "../../../../lib/server/auth";
import { addressOf, failedTry, tooManyTries } from "../../../../lib/server/who";

export const runtime = "nodejs";

// A new password from a link the owner made. The link works once.
export async function POST(req: NextRequest) {
  const { token, password } = await req.json().catch(() => ({})) as { token?: string; password?: string };
  const from = `reset|${addressOf(req)}`;
  if (tooManyTries([[from, 10]])) return NextResponse.json({ error: "Too many tries. Wait a while, then try again." }, { status: 429 });
  if (!password || password.length < MIN_PASSWORD_LENGTH) return NextResponse.json({ error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` }, { status: 400 });
  const email = await useReset(String(token ?? ""), password).catch(() => null);
  if (!email) { failedTry([from]); return NextResponse.json({ error: "This link is no longer good. Ask for a new one." }, { status: 400 }); }
  return NextResponse.json({ ok: true });
}
