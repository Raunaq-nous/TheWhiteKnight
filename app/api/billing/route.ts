import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { errorResponse } from "../../../lib/server/route-error";
import { isOwner, peopleOpen, usageToday } from "../../../lib/server/usage";
import { planOf, plansOn } from "../../../lib/server/billing/passes";
import { canPay, checkUnfinished, confirmPayment, paymentsBy, startPayment, startWorldPayment } from "../../../lib/server/billing/payments";
import { PayError } from "../../../lib/server/billing/razorpay";
import { seller } from "../../../lib/server/billing/seller";

export const runtime = "nodejs";
export const maxDuration = 60;

function view(email: string | null) {
  const pay = canPay(email), world = canPay(email, "world"), s = seller(), base = { on: plansOn(), pay, world, people: peopleOpen(), seller: s && { name: s.name, email: s.email } };
  if (!email) return { ...base, me: null };
  const p = planOf(email);
  return { ...base, me: { email, owner: isOwner(email), plan: p.plan.id, until: p.guest ? null : p.until, guest: p.guest, gift: p.pass?.source === "gift", usage: usageToday(email).plan ?? null, payments: paymentsBy(email) } };
}
const fail = (e: unknown) => (e instanceof PayError ? NextResponse.json({ error: e.message }, { status: e.status }) : errorResponse(e, "/api/billing", "That did not work"));

// Anyone may see the plans; the rest is the signed-in person's own.
export async function GET() { try { return NextResponse.json(view((await getSession())?.email ?? null)); } catch (e) { return fail(e); } }

// buy: an order at our own price. confirm: what the payment window returned, checked. check: asks again about an unfinished payment.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!checkRateLimit(`billing:${s.email}`, 30, 3600_000).allowed) return NextResponse.json({ error: "Too many tries in one hour. If money left your account, write to us." }, { status: 429 });
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>, t = (k: string) => (typeof b[k] === "string" ? (b[k] as string).slice(0, 200) : "");
    if (b.action === "buy") {
      if (b.agreed !== true) return NextResponse.json({ error: "Tick the box to accept the terms first." }, { status: 400 });
      if (b.region !== "world") return NextResponse.json(await startPayment(s.email, b.plan));
      // Where to come back to: our own address, or the one this page was opened at.
      const site = [process.env.NEXT_PUBLIC_APP_URL, req.headers.get("origin")].find(u => /^https?:\/\/[^/]+/.test(u ?? ""))?.match(/^https?:\/\/[^/]+/)?.[0];
      if (!site) return NextResponse.json({ error: "Open this page again and try once more." }, { status: 400 });
      return NextResponse.json(await startWorldPayment(s.email, b.plan, site));
    }
    if (b.action === "confirm") return NextResponse.json({ done: await confirmPayment(s.email, { orderId: t("orderId"), paymentId: t("paymentId"), signature: t("signature") }), ...view(s.email) });
    if (b.action === "check") return NextResponse.json({ done: await checkUnfinished(s.email), ...view(s.email) });
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) { return fail(e); }
}
