import { NextRequest, NextResponse } from "next/server";
import { onDodoMessage } from "../../../../lib/server/billing/payments";
import { dodoKeys, signedDodo } from "../../../../lib/server/billing/dodo";

export const runtime = "nodejs";

// Dodo Payments tells us about payments, refunds and disputes here. Nothing is read before its signature is right.
export async function POST(req: NextRequest) {
  const k = dodoKeys(), raw = await req.text(), h = (n: string) => req.headers.get(n) ?? "";
  if (!k) return NextResponse.json({ error: "Payments are not set up" }, { status: 503 });
  if (raw.length > 500_000 || !signedDodo(k, raw, { id: h("webhook-id"), time: h("webhook-timestamp"), signature: h("webhook-signature") })) return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  try { await onDodoMessage(JSON.parse(raw)); return NextResponse.json({ ok: true }); } catch (e) {
    // Not a 2xx, so it is sent again.
    console.error("[CareerOS] a payment message could not be handled:", (e as Error).message);
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
}
