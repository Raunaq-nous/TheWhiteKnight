// One-time setup: creates the admin account (ADMIN_EMAIL) in the app's own
// database. `npm run create-admin -- <email>` does the same from the server
// shell, and also resets a forgotten password.
// POST /api/admin/setup with { adminPassword, setupSecret: process.env.SETUP_SECRET }
import { NextRequest, NextResponse } from "next/server";
import { createUser, userExists, MIN_PASSWORD_LENGTH } from "../../../../lib/server/auth";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { adminPassword, setupSecret } = await req.json().catch(() => ({})) as { adminPassword?: string; setupSecret?: string };

    const adminEmail = process.env.ADMIN_EMAIL ?? "";
    const expectedSecret = process.env.SETUP_SECRET;
    if (!expectedSecret || setupSecret !== expectedSecret) {
      return NextResponse.json({ error: "Invalid setup secret" }, { status: 403 });
    }
    if (!adminEmail) {
      return NextResponse.json({ error: "ADMIN_EMAIL is not set on the server" }, { status: 400 });
    }
    if (userExists(adminEmail)) {
      return NextResponse.json({ error: "Admin account already exists" }, { status: 409 });
    }
    if (!adminPassword || adminPassword.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` }, { status: 400 });
    }

    await createUser(adminEmail, adminPassword, "admin");
    return NextResponse.json({ ok: true, email: adminEmail.toLowerCase() });
  } catch (e) {
    console.error("[CareerOS] /api/admin/setup failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Setup failed. See the server log." }, { status: 500 });
  }
}
