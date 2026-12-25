import "server-only";
// The payment company, spoken to directly over https. Card and UPI details
// never reach this app: Razorpay's own window takes them.
import { createHmac, timingSafeEqual } from "crypto";

const API = "https://api.razorpay.com/v1";
export type Keys = { id: string; secret: string; webhook: string };
export type RzpPayment = { id: string; order_id: string | null; amount: number; currency: string; status: "created" | "authorized" | "captured" | "refunded" | "failed"; amount_refunded?: number };
export class PayError extends Error { constructor(m: string, readonly status = 502) { super(m); } }

export function razorpayKeys(): Keys | null {
  const id = process.env.RAZORPAY_KEY_ID?.trim(), secret = process.env.RAZORPAY_KEY_SECRET?.trim(), webhook = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  return id && secret && webhook ? { id, secret, webhook } : null;
}
export const isTest = (k: Keys) => !k.id.startsWith("rzp_live_");

async function call<T>(k: Keys, path: string, body?: object): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${API}${path}`, { method: body ? "POST" : "GET", signal: AbortSignal.timeout(20_000), headers: { Authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString("base64")}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch { throw new PayError("The payment company could not be reached. Nothing was charged by this step. Try again."); }
  const d = await r.json().catch(() => null) as (T & { error?: { description?: string } }) | null;
  if (!r.ok || !d) { console.error(`[CareerOS] Razorpay ${path.split("/")[1]} answered ${r.status}`); throw new PayError(r.status === 401 ? "Payments are not set up correctly. Please tell us." : "The payment company did not accept that. Try again."); }
  return d;
}
export const createOrder = (k: Keys, o: { amount: number; receipt: string; notes: Record<string, string> }) => call<{ id: string; amount: number; currency: string }>(k, "/orders", { amount: o.amount, currency: "INR", receipt: o.receipt, notes: o.notes });
export const getPayment = (k: Keys, id: string) => call<RzpPayment>(k, `/payments/${encodeURIComponent(id)}`);
export const paymentsOf = async (k: Keys, orderId: string) => (await call<{ items: RzpPayment[] }>(k, `/orders/${encodeURIComponent(orderId)}/payments`)).items ?? [];
export const capture = (k: Keys, p: RzpPayment) => call<RzpPayment>(k, `/payments/${encodeURIComponent(p.id)}/capture`, { amount: p.amount, currency: p.currency });

function same(given: string, secret: string, text: string | Buffer): boolean {
  const want = createHmac("sha256", secret).update(text).digest(), got = /^[0-9a-f]{64}$/i.test(given) ? Buffer.from(given, "hex") : Buffer.alloc(0);
  return got.length === want.length && timingSafeEqual(got, want);
}
export const signedPayment = (k: Keys, orderId: string, paymentId: string, signature: string) => same(signature, k.secret, `${orderId}|${paymentId}`);
export const signedWebhook = (k: Keys, raw: string, signature: string) => same(signature, k.webhook, raw);
