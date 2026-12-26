import { NextRequest, NextResponse } from "next/server";
import { collect, onWebhook } from "../../../../lib/server/billing/payments";
import { razorpayKeys, signedWebhook } from "../../../../lib/server/billing/razorpay";

export const runtime = "nodejs";

// Razorpay tells us about payments and refunds here. Nothing is read before its signature over the exact bytes is right.
export async function POST(req: NextRequest) {
  const k = razorpayKeys(), raw = await req.text();
  if (!k) return NextResponse.json({ error: "Payments are not set up" }, { status: 503 });
  if (raw.length > 500_000 || !signedWebhook(k, raw, req.headers.get("x-razorpay-signature") ?? "")) return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  try { const e = JSON.parse(raw); await collect(e); onWebhook(e); return NextResponse.json({ ok: true }); } catch (e) {
    // Not a 2xx, so Razorpay sends it again.
    console.error("[CareerOS] a payment message could not be handled:", (e as Error).message);
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
}
