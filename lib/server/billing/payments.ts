import "server-only";
// PAYING. An order is made here for a fixed price; Razorpay (India) or Dodo
// Payments (everywhere else) takes the money; a pass is given only after that
// company itself, asked by this server or by a signed message, says that the
// full price was paid for that order.
import { randomBytes } from "crypto";
import { getDb } from "../db";
import { PASS_DAYS, PLANS, isPaid, type PlanId, type Region } from "../../plans";
import { isAdminAccount } from "../usage";
import { endPass, grantPass } from "./passes";
import { capture, createOrder, getPayment, isTest, paymentsOf, PayError, razorpayKeys, signedPayment, type Keys, type RzpPayment } from "./razorpay";
import { createCheckout, dodoKeys, getDodoPayment, paymentOf, type DodoPayment } from "./dodo";
import { seller } from "./seller";

export type Payment = { orderId: string; plan: PlanId; amount: number; status: "created" | "paid" | "refunded"; paymentId: string | null; createdAt: string; paidAt: string | null; refundedAt: string | null; test: boolean; currency: string; via: "razorpay" | "dodo" };
type Row = { order_id: string; user_email: string | null; plan: string; amount: number; status: string; payment_id: string | null; created_at: string; paid_at: string | null; refunded_at: string | null; test: number; provider: string; currency: string };
const to = (r: Row): Payment => ({ orderId: r.order_id, plan: isPaid(r.plan) ? r.plan : "free", amount: r.amount, status: r.status as Payment["status"], paymentId: r.payment_id, createdAt: r.created_at, paidAt: r.paid_at, refundedAt: r.refunded_at, test: r.test === 1, currency: r.currency, via: r.provider === "dodo" ? "dodo" : "razorpay" });
const row = (orderId: string) => getDb().prepare("SELECT * FROM payments WHERE order_id = ?").get(orderId) as Row | undefined;

/** Whether this person can pay now, and if not, why. With test keys only the owner can: a test card would give anyone a free plan. */
export function canPay(email: string | null, region: Region = "in"): { ok: boolean; test: boolean; why?: string } {
  const k = razorpayKeys(), d = dodoKeys();
  if ((region === "in" ? !k : !d) || !seller()) return { ok: false, test: false, why: "Payments open soon." };
  const test = region === "in" ? isTest(k!) : !d!.live;
  return test && !(email && isAdminAccount(email)) ? { ok: false, test, why: "Payments open soon." } : { ok: true, test };
}
function keysFor(email: string): Keys { const c = canPay(email), k = razorpayKeys(); if (!c.ok || !k) throw new PayError(c.why ?? "Payments open soon.", 409); return k; }

export async function startPayment(email: string, plan: unknown, now = new Date()): Promise<{ orderId: string; amount: number; currency: string; keyId: string; test: boolean }> {
  if (!isPaid(plan)) throw new PayError("There is no such plan.", 400);
  const k = keysFor(email), amount = PLANS[plan].inr * 100;
  // The receipt says nothing about who is paying.
  const o = await createOrder(k, { amount, receipt: `cos_${randomBytes(8).toString("hex")}`, notes: { plan: `${PLANS[plan].name}, ${PASS_DAYS} days` } });
  if (o.amount !== amount || o.currency !== "INR") throw new PayError("The payment company answered with another price. Nothing was charged.");
  getDb().prepare("INSERT INTO payments (order_id, user_email, plan, amount, status, created_at, test) VALUES (?, ?, ?, ?, 'created', ?, ?)").run(o.id, email, plan, amount, now.toISOString(), isTest(k) ? 1 : 0);
  return { orderId: o.id, amount, currency: "INR", keyId: k.id, test: isTest(k) };
}

/** From outside India: opens Dodo's own page for this plan and remembers which visit was whose. */
export async function startWorldPayment(email: string, plan: unknown, site: string, now = new Date()): Promise<{ url: string; test: boolean }> {
  if (!isPaid(plan)) throw new PayError("There is no such plan.", 400);
  const c = canPay(email, "world"), k = dodoKeys();
  if (!c.ok || !k) throw new PayError(c.why ?? "Payments open soon.", 409);
  const s = await createCheckout(k, plan, email, site);
  getDb().prepare("INSERT INTO payments (order_id, user_email, plan, amount, status, created_at, test, provider, currency) VALUES (?, ?, ?, ?, 'created', ?, ?, 'dodo', 'USD')").run(s.id, email, plan, PLANS[plan].usd * 100, now.toISOString(), k.live ? 0 : 1);
  return { url: s.url, test: !k.live };
}
/** The same for Dodo: our own visit, our own product, paid. What was really charged is what is written down. */
export function settleDodo(p: DodoPayment, now = new Date()): boolean {
  const db = getDb(), r = p.checkout_session_id ? row(p.checkout_session_id) : undefined, k = dodoKeys();
  if (!r || !k || r.provider !== "dodo" || p.status !== "succeeded" || !isPaid(r.plan) || !(p.total_amount > 0) || !p.product_cart?.some(x => x.product_id === k.products[r.plan as "plus"] && x.quantity >= 1)) return false;
  return db.transaction(() => {
    if (r.status !== "created") return true;
    db.prepare("UPDATE payments SET status = 'paid', payment_id = ?, paid_at = ?, amount = ?, currency = ? WHERE order_id = ? AND status = 'created'").run(p.payment_id, now.toISOString(), p.total_amount, p.currency, r.order_id);
    if (r.user_email) grantPass(r.user_email, r.plan as "plus" | "pro", "paid", r.order_id, now);
    return true;
  })();
}
function takeBack(r: Row, now: Date): void { getDb().prepare("UPDATE payments SET status = 'refunded', refunded_at = ? WHERE order_id = ?").run(now.toISOString(), r.order_id); endPass(r.order_id, now); }
/** A signed message from Dodo. The payment is asked for again rather than taken from the message. */
export async function onDodoMessage(e: { type?: string; data?: { payment_id?: string } }, now = new Date()): Promise<void> {
  const k = dodoKeys(), id = e.data?.payment_id;
  if (!k || !id) return;
  if (e.type === "payment.succeeded") { settleDodo(await getDodoPayment(k, id), now); return; }
  if (e.type !== "refund.succeeded" && e.type !== "dispute.lost" && e.type !== "dispute.accepted") return;
  const r = getDb().prepare("SELECT * FROM payments WHERE payment_id = ? AND provider = 'dodo'").get(id) as Row | undefined;
  if (!r || r.status !== "paid") return;
  // Money taken back by the buyer's bank ends the plan too; part of it returned does not.
  if (e.type.startsWith("dispute.") || (await getDodoPayment(k, id)).refund_status === "full") takeBack(r, now);
}

/** Marks an order paid and gives its pass, once, however many times it is told. False when the payment does not cover it. */
export function settle(p: Pick<RzpPayment, "id" | "order_id" | "amount" | "currency" | "status">, now = new Date()): boolean {
  const db = getDb(), r = p.order_id ? row(p.order_id) : undefined;
  if (!r || r.provider !== "razorpay" || p.status !== "captured" || p.currency !== "INR" || p.amount !== r.amount || !isPaid(r.plan)) return false;
  return db.transaction(() => {
    if (r.status !== "created") return true;
    db.prepare("UPDATE payments SET status = 'paid', payment_id = ?, paid_at = ? WHERE order_id = ? AND status = 'created'").run(p.id, now.toISOString(), r.order_id);
    // Someone who deleted their account in between has nobody to give it to: the owner sees the payment and refunds it.
    if (r.user_email) grantPass(r.user_email, r.plan as "plus" | "pro", "paid", r.order_id, now);
    return true;
  })();
}
async function settleFrom(k: Keys, p: RzpPayment): Promise<boolean> { return settle(p.status === "authorized" ? await capture(k, p) : p); }

/** What the payment window gives back is checked twice: its signature, and then with Razorpay itself. */
export async function confirmPayment(email: string, b: { orderId: string; paymentId: string; signature: string }): Promise<boolean> {
  const k = keysFor(email), r = row(b.orderId);
  if (!r || r.user_email !== email || !signedPayment(k, b.orderId, b.paymentId, b.signature)) throw new PayError("That payment does not match your order. If money left your account, write to us.", 400);
  const p = await getPayment(k, b.paymentId);
  return p.order_id === b.orderId && await settleFrom(k, p);
}
/** Asks the payment company about a person's unfinished orders: for a payment whose window closed too early. */
export async function checkUnfinished(email: string): Promise<boolean> {
  const k = canPay(email).ok ? razorpayKeys() : null, d = canPay(email, "world").ok ? dodoKeys() : null; let any = false;
  for (const r of getDb().prepare("SELECT * FROM payments WHERE user_email = ? AND status = 'created' ORDER BY created_at DESC LIMIT 5").all(email) as Row[]) {
    if (r.provider === "dodo") { const p = d && await paymentOf(d, r.order_id); any = (!!p && settleDodo(p)) || any; }
    else if (k) for (const p of await paymentsOf(k, r.order_id)) if (p.status === "captured" || p.status === "authorized") any = await settleFrom(k, p) || any;
  }
  // Or the company told us first, a moment ago.
  return any || !!getDb().prepare("SELECT 1 FROM payments WHERE user_email = ? AND status = 'paid' AND paid_at >= ?").get(email, new Date(Date.now() - 10 * 60_000).toISOString());
}
/** Approved but not collected yet: collected now, so nobody waits for a plan they paid for. */
export async function collect(e: { event?: string; payload?: { payment?: { entity?: RzpPayment } } }): Promise<void> {
  const k = razorpayKeys(), p = e.payload?.payment?.entity, r = p?.order_id ? row(p.order_id) : undefined;
  if (!k || e.event !== "payment.authorized" || !p || !r || r.status !== "created" || p.amount !== r.amount) return;
  const now = await getPayment(k, p.id);
  if (now.order_id === r.order_id && (now.status === "authorized" || now.status === "captured")) await settleFrom(k, now);
}
/** A signed message from Razorpay. Unknown ones are fine: it may be about something else on the same account. */
export function onWebhook(e: { event?: string; payload?: { payment?: { entity?: RzpPayment }; refund?: { entity?: { payment_id?: string } } } }, now = new Date()): void {
  const p = e.payload?.payment?.entity;
  if ((e.event === "payment.captured" || e.event === "order.paid") && p) settle(p, now);
  if (e.event === "refund.processed" || e.event === "payment.refunded") {
    const id = p?.id ?? e.payload?.refund?.entity?.payment_id, r = id ? getDb().prepare("SELECT * FROM payments WHERE payment_id = ?").get(id) as Row | undefined : undefined;
    // Part of the money back leaves the pass as it is.
    if (r && r.status === "paid" && p && (p.amount_refunded ?? 0) >= r.amount) takeBack(r, now);
  }
}
export function paymentsBy(email: string): Payment[] { return (getDb().prepare("SELECT * FROM payments WHERE user_email = ? AND status <> 'created' ORDER BY created_at DESC").all(email) as Row[]).map(to); }
/** For the owner: this month's money in, and real cost of the people who are not the owner. */
export function takings(now = new Date()): { month: string; paidInr: number; refundedInr: number; count: number; paidUsd: number; costUsd: number; unclaimed: number } {
  const month = now.toISOString().slice(0, 7), db = getDb(), one = <T,>(q: string, ...a: unknown[]) => db.prepare(q).get(...a) as T;
  const p = one<{ n: number; s: number | null; d: number | null }>("SELECT COUNT(*) AS n, SUM(CASE WHEN currency = 'INR' THEN amount END) AS s, SUM(CASE WHEN currency = 'USD' THEN amount END) AS d FROM payments WHERE test = 0 AND paid_at LIKE ?", `${month}%`), r = one<{ s: number | null }>("SELECT SUM(amount) AS s FROM payments WHERE test = 0 AND currency = 'INR' AND refunded_at LIKE ?", `${month}%`);
  return { month, count: p.n, paidInr: (p.s ?? 0) / 100, paidUsd: (p.d ?? 0) / 100, refundedInr: (r.s ?? 0) / 100, costUsd: one<{ c: number | null }>("SELECT SUM(cost_usd) AS c FROM ai_calls WHERE at >= ? AND user_email IN (SELECT email FROM users WHERE role = 'user')", month).c ?? 0, unclaimed: one<{ n: number }>("SELECT COUNT(*) AS n FROM payments WHERE test = 0 AND status = 'paid' AND user_email IS NULL").n };
}
