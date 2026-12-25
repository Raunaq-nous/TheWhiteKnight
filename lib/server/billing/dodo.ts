import "server-only";
// PAYING FROM OUTSIDE INDIA. Dodo Payments is the seller there: it takes the
// money on its own page, works out and pays the sales tax of the buyer's
// country, and passes the rest on. Formats from their official package
// (dodopayments 2.68.0 on npm).
import { createHmac, timingSafeEqual } from "crypto";
import { PLANS, type PlanId } from "../../plans";
import { PayError } from "./razorpay";

type Paid = "plus" | "pro";
export type DodoKeys = { key: string; webhook: string; live: boolean; products: Record<Paid, string> };
export type DodoPayment = { payment_id: string; status?: string | null; total_amount: number; currency: string; checkout_session_id?: string | null; product_cart?: { product_id: string; quantity: number }[] | null; refund_status?: "partial" | "full" | null };
type Product = { is_recurring: boolean; price: { type: string; price: number; currency: string; tax_inclusive?: boolean | null; discount?: number; discount_bps?: number | null; pay_what_you_want?: boolean } };

export function dodoKeys(): DodoKeys | null {
  const v = (k: string) => process.env[k]?.trim() ?? "", k = { key: v("DODO_API_KEY"), webhook: v("DODO_WEBHOOK_SECRET"), live: v("DODO_MODE") === "live", products: { plus: v("DODO_PRODUCT_PLUS"), pro: v("DODO_PRODUCT_PRO") } };
  return k.key && k.webhook && k.products.plus && k.products.pro ? k : null;
}
async function call<T>(k: DodoKeys, path: string, body?: object): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`https://${k.live ? "live" : "test"}.dodopayments.com${path}`, { method: body ? "POST" : "GET", signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${k.key}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch { throw new PayError("The payment company could not be reached. Nothing was charged by this step. Try again."); }
  const d = await r.json().catch(() => null) as T | null;
  if (!r.ok || !d) { console.error(`[CareerOS] Dodo Payments ${path.split("/")[1]} answered ${r.status}`); throw new PayError(r.status === 401 || r.status === 403 ? "Payments are not set up correctly. Please tell us." : "The payment company did not accept that. Try again."); }
  return d;
}

/** The price is kept at Dodo as well. If it is not exactly the one on our page, with tax inside it, nothing is sold. */
export async function priceProblem(k: DodoKeys, plan: Paid): Promise<string | null> {
  const p = await call<Product>(k, `/products/${encodeURIComponent(k.products[plan])}`), x = p.price, want = PLANS[plan as PlanId].usd * 100;
  if (p.is_recurring || x.type !== "one_time_price") return "it is not a one-time price";
  if (x.currency !== "USD" || x.price !== want) return `it costs ${x.price / 100} ${x.currency} there and ${want / 100} USD here`;
  if (!x.tax_inclusive) return "tax is added on top there, and our page says it is included";
  return x.discount_bps || x.discount || x.pay_what_you_want ? "it has a discount or an open price there" : null;
}
export async function createCheckout(k: DodoKeys, plan: Paid, email: string, site: string): Promise<{ id: string; url: string }> {
  const wrong = await priceProblem(k, plan);
  if (wrong) { console.error(`[CareerOS] ${PLANS[plan].name} at Dodo Payments does not match our page: ${wrong}`); throw new PayError("This price is being updated. Nothing was charged. Please try again later.", 409); }
  const s = await call<{ session_id: string; checkout_url?: string | null }>(k, "/checkouts", {
    product_cart: [{ product_id: k.products[plan], quantity: 1 }], customer: { email }, billing_currency: "USD", return_url: `${site}/plans?paid=1`, cancel_url: `${site}/plans`,
    feature_flags: { allow_currency_selection: false, allow_discount_code: false },
  });
  if (!s.session_id || !s.checkout_url || !/^https:\/\/([a-z0-9-]+\.)*dodopayments\.com\//.test(s.checkout_url)) throw new PayError("The payment page could not be opened. Nothing was charged. Try again.");
  return { id: s.session_id, url: s.checkout_url };
}
export const getDodoPayment = (k: DodoKeys, id: string) => call<DodoPayment>(k, `/payments/${encodeURIComponent(id)}`);
export async function paymentOf(k: DodoKeys, session: string): Promise<DodoPayment | null> {
  const s = await call<{ payment_id?: string | null }>(k, `/checkouts/${encodeURIComponent(session)}`);
  return s.payment_id ? getDodoPayment(k, s.payment_id) : null;
}

/** Their messages follow the Standard Webhooks form: id, time and body signed together, no older than five minutes. */
export function signedDodo(k: DodoKeys, raw: string, h: { id: string; time: string; signature: string }, now = Date.now()): boolean {
  if (!h.id || !/^\d{1,12}$/.test(h.time) || Math.abs(now / 1000 - Number(h.time)) > 300) return false;
  const want = createHmac("sha256", Buffer.from(k.webhook.replace(/^whsec_/, ""), "base64")).update(`${h.id}.${h.time}.${raw}`).digest();
  return h.signature.split(" ").some(s => { const [v, sig] = s.split(","); if (v !== "v1" || !sig) return false; const got = Buffer.from(sig, "base64"); return got.length === want.length && timingSafeEqual(got, want); });
}
