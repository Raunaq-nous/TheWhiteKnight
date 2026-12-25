"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Footer, Header } from "../components";
import { OpenBar } from "../open-bar";
import { PAID, PASS_DAYS, PLANS, RANK, rupees, type PlanId } from "../../lib/plans";

type Pay = { orderId: string; plan: PlanId; amount: number; status: string; paymentId: string | null; paidAt: string | null; refundedAt: string | null; test: boolean };
type View = { on: boolean; people: boolean; pay: { ok: boolean; test: boolean; why?: string }; seller: { name: string; email: string } | null; me: null | { email: string; owner: boolean; plan: PlanId; until: string | null; gift: boolean; usage: null | { aiShare: number; searches: number; searchLimit: number }; payments: Pay[] } };
type Paid = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global { interface Window { Razorpay?: new (o: object) => { open: () => void; on: (e: string, f: (r: { error?: { description?: string } }) => void) => void } } }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
/** Razorpay's own window, loaded only when someone presses Pay. */
const loadPay = () => new Promise<void>((ok, no) => { if (window.Razorpay) return ok(); const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => ok(); s.onerror = () => { s.remove(); no(new Error("The payment window could not load. Check your connection or ad blocker, then try again.")); }; document.head.appendChild(s); });

export default function PlansPage() {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const call = async (body?: object) => { const r = await fetch("/api/billing", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "That did not work. Try again."); return d; };
  useEffect(() => { void call().then(setV).catch(e => setNote({ ok: false, text: (e as Error).message })); }, []);

  const buy = async (plan: "plus" | "pro") => {
    setBusy(plan); setNote(null);
    try {
      const [o] = await Promise.all([call({ action: "buy", plan, agreed }), loadPay()]);
      const w = new window.Razorpay!({
        key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency, name: v?.seller?.name, description: `${PLANS[plan].name}, ${PASS_DAYS} days`, prefill: { email: v?.me?.email },
        handler: (r: Paid) => { setBusy("confirm"); void call({ action: "confirm", orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }).then(d => { setV(d); setNote(d.done ? { ok: true, text: `Paid. You have ${PLANS[plan].name}.` } : { ok: false, text: "The payment is not complete yet. It can take a few minutes: press Check my payment." }); }).catch(e => setNote({ ok: false, text: `${(e as Error).message} If money left your account, press Check my payment.` })).finally(() => setBusy("")); },
        modal: { ondismiss: () => setBusy("") },
      });
      w.on("payment.failed", r => setNote({ ok: false, text: `The payment did not go through${r.error?.description ? `: ${r.error.description}` : "."}` }));
      w.open();
    } catch (e) { setNote({ ok: false, text: (e as Error).message }); setBusy(""); }
  };
  const check = async () => { setBusy("check"); setNote(null); try { const d = await call({ action: "check" }); setV(d); setNote(d.done ? { ok: true, text: "Found it. Your plan is on." } : { ok: false, text: "No completed payment was found yet. If money left your account, it is either on its way here or on its way back to you. Write to us if it is not settled tomorrow." }); } catch (e) { setNote({ ok: false, text: (e as Error).message }); } finally { setBusy(""); } };

  const me = v?.me, mine = me && !me.owner ? me.plan : null;
  return (
    <>
      {me ? <Header /> : <OpenBar />}
      <main className="page stack">
        {!me && <div><h1>Plans</h1><p style={{ marginTop: 12 }}>Thirty days at a time. You pay once, and nothing renews by itself.</p></div>}
        {note && <p className={note.ok ? "say" : "say bad"} role={note.ok ? "status" : "alert"}>{note.text}</p>}
        {v?.pay.test && v.pay.ok && <p className="say">Test mode. Use a test card: no real money moves. Only your account can see this.</p>}
        {mine && <section className="panel pad"><h2>You have {PLANS[mine].name}</h2><p style={{ marginTop: 8 }}>{me!.until ? `Until ${day(me!.until)}${me!.gift ? ", as a gift" : ""}.` : v!.on ? "No time limit." : "Plans are not switched on yet, so you can use everything within the daily limits."}{me!.usage && mine !== "free" && ` You have used ${Math.round(me!.usage.aiShare * 100)}% of its AI${v!.people ? ` and ${me!.usage.searches} of ${me!.usage.searchLimit} searches` : ""}.`}</p></section>}
        <div className="three plans">{Object.values(PLANS).map(p => {
          const has = mine === p.id, less = mine && RANK[p.id] < RANK[mine];
          return <section key={p.id} className={`panel pad stack${p.id === "plus" ? " on" : ""}`}>
            <div><h2>{p.name}</h2><p style={{ marginTop: 6 }}><b className="price">{rupees(p.inr)}</b> {p.inr ? <small>for {PASS_DAYS} days, all taxes included</small> : <small>no card needed</small>}</p></div>
            <p>{p.line}</p>
            <ul className="dots grow">{[...p.gives, ...(v?.people ? p.people : [])].map(g => <li key={g}>{g}</li>)}</ul>
            {p.id !== "free" && (me ? (v!.pay.ok ? <button className={`btn big full${p.id === "plus" ? " main" : ""}`} disabled={!!busy || !agreed} onClick={() => void buy(p.id as "plus")}>{busy === p.id ? "Opening..." : has ? `Add ${PASS_DAYS} days` : less ? `Add ${PASS_DAYS} days for later` : `Pay ${rupees(p.inr)}`}</button> : <p className="fine">{v!.pay.why}</p>) : <Link className="btn big full" href="/welcome/">Ask for an invite</Link>)}
          </section>;
        })}</div>
        {me && v?.pay.ok && <label className="check"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /><span>I am 18 or older and I accept the <Link href="/terms/">terms</Link> and the <Link href="/refunds/">refund rules</Link>.</span></label>}
        {me && v?.pay.ok && <p className="fine">Razorpay takes the payment, by UPI, card or net banking. This app never sees your card or bank details.</p>}
        <section className="panel pad stack tight"><h3>How the limits work</h3><p>{PAID.map(id => `${PLANS[id].name} includes $${PLANS[id].aiUsd.toFixed(2)} of AI for its ${PASS_DAYS} days, at most $${PLANS[id].aiUsdDay.toFixed(2)} on one day`).join(". ")}. That is counted at what the AI companies charge us. When it runs out, everything in Free goes on working, and you can add days. Moving from Plus to Pro starts Pro at once; the Plus days you have left wait until Pro ends.</p></section>
        {me && !me.owner && v?.pay.ok && <p><button className="btn small" disabled={!!busy} onClick={() => void check()}>{busy === "check" ? "Checking..." : "I paid but my plan is not on: check my payment"}</button></p>}
        {!!me?.payments.length && <section className="panel pad"><h2>Your payments</h2><ul className="rows" style={{ marginTop: 14 }}>{me.payments.map(p => <li key={p.orderId}><div style={{ flex: "1 1 220px", minWidth: 0 }}><b>{PLANS[p.plan].name}, {PASS_DAYS} days</b><br /><small style={{ overflowWrap: "anywhere" }}>{p.paidAt && day(p.paidAt)}. {p.paymentId}. Paid to {v?.seller?.name ?? "the seller"}{p.test ? ". Test, no real money" : ""}</small></div><b>{rupees(p.amount / 100)}{p.status === "refunded" && " (refunded)"}</b></li>)}</ul><p className="fine" style={{ marginTop: 12 }}><button className="btn small" onClick={() => window.print()}>Print this as a receipt</button></p></section>}
      </main>
      <Footer />
    </>
  );
}
