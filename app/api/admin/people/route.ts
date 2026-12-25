import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { createReset, peopleOverview } from "../../../../lib/server/auth";
import { dailyAiUsd } from "../../../../lib/server/usage";

export const runtime = "nodejs";
const no = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });

// Who uses this app, for the person who runs it: when they joined and were last signed in, and what their AI use cost. Nothing they wrote.
export async function GET() { return (await getSession())?.isAdmin ? NextResponse.json({ people: peopleOverview(), dailyLimitUsd: dailyAiUsd() }) : no(); }
// A link for one of them to choose a new password.
export async function POST(req: NextRequest) {
  if (!(await getSession())?.isAdmin) return no();
  const { email } = await req.json().catch(() => ({})) as { email?: string }, token = createReset(String(email ?? ""));
  return token ? NextResponse.json({ path: `/reset/?token=${token}` }) : NextResponse.json({ error: "There is no such person." }, { status: 404 });
}
