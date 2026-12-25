import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getSession } from "../../../../lib/session";
import { createInvite, listInvites } from "../../../../lib/server/auth";

export const runtime = "nodejs";

function generateCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  const bytes = randomBytes(8);
  for (let i = 0; i < 8; i++) code += chars[bytes[i] % chars.length];
  return code;
}

// GET — list all invite codes (admin only)
export async function GET() {
  const session = await getSession();
  if (!session?.isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const codes = listInvites();
  return NextResponse.json({ codes });
}

// POST — generate a new invite code (admin only)
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session?.isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const code = (body.code as string | undefined)?.toUpperCase() || generateCode();
  // Made by hand: free for that person unless the owner says otherwise.
  createInvite(code, body.free === false ? null : "plus");
  return NextResponse.json({ code });
}
