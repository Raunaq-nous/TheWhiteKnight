import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { getUserRecord, listUsers } from "../../../../lib/server/auth";
import { grantPass, planOf, plansOn, setPlansOn } from "../../../../lib/server/billing/passes";
import { takings } from "../../../../lib/server/billing/payments";
import { isTest, razorpayKeys } from "../../../../lib/server/billing/razorpay";
import { dodoKeys } from "../../../../lib/server/billing/dodo";
import { seller } from "../../../../lib/server/billing/seller";
import { NEEDS_PERMISSION } from "../../../../lib/server/source-terms";
import { peopleOpen } from "../../../../lib/server/usage";
import { isPaid } from "../../../../lib/plans";

export const runtime = "nodejs";
const no = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });
function view() {
  const k = razorpayKeys();
  return { on: plansOn(), keys: k ? (isTest(k) ? "test" : "live") : "none", world: dodoKeys() ? (dodoKeys()!.live ? "live" : "test") : "none", seller: !!seller(), people: peopleOpen(), waiting: Object.entries(NEEDS_PERMISSION), takings: takings(),
    plans: Object.fromEntries(listUsers().map(e => { const p = planOf(e); return [e, { plan: p.plan.name, until: p.until }]; })) };
}
export async function GET() { return (await getSession())?.isAdmin ? NextResponse.json(view()) : no(); }
// {action:"switch", on} turns plans on or off for everyone; {action:"gift", email, plan} gives 30 days at the owner's cost.
export async function POST(req: NextRequest) {
  if (!(await getSession())?.isAdmin) return no();
  const b = await req.json().catch(() => ({})) as { action?: string; on?: boolean; email?: string; plan?: string };
  if (b.action === "switch" && typeof b.on === "boolean") setPlansOn(b.on);
  else if (b.action === "gift" && isPaid(b.plan) && getUserRecord(b.email ?? "")?.role === "user") grantPass(getUserRecord(b.email!)!.email, b.plan, "gift", null);
  else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return NextResponse.json(view());
}
