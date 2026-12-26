"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Footer, Header } from "../components";
import { OpenBar } from "../open-bar";
import { money, PAID, PASS_DAYS, PLANS, priceIn, RANK, type PlanId, type Region } from "../../lib/plans";

type Pay = { orderId: string; plan: PlanId; amount: number; status: string; paymentId: string | null; paidAt: string | null; refundedAt: string | null; test: boolean; currency: string; via: "razorpay" | "dodo" };
type View = { on: boolean; people: boolean; pay: { ok: boolean; test: boolean; why?: string }; world: { ok: boolean; test: boolean; why?: string }; seller: { name: string; email: string } | null; me: null | { email: string; owner: boolean; plan: PlanId; until: string | null; gift: boolean; guest: boolean; usage: null | { aiShare: number; searches: number; searchLimit: number }; payments: Pay[] } };
type Paid = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global { interface Window { Razorpay?: new (o: object) => { open: () => void; on: (e: string, f: (r: { error?: { description?: string } }) => void) => void } } }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
/** A first guess from the clock of the device; the buyer can change it. */
const guess = (): Region => { try { return /^Asia\/(Kolkata|Calcutta)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone) ? "in" : "world"; } catch { return "world"; } };
/** Razorpay's own window, loaded only when someone presses Pay. */
const loadPay = () => new Promise<void>((ok, no) => { if (window.Razorpay) return ok(); const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => ok(); s.onerror = () => { s.remove(); no(new Error("The payment window could not load. Check your connection or ad blocker, then try again.")); }; document.head.appendChild(s); });

export default function PlansPage() {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const call = async (body?: object) => { const r = await fetch("/api/billing", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "That did not work. Try again."); return d; };
  useEffect(() => {
    setRegion(guess());
    // Back from the payment page: it can take a moment until the payment is known.
    if (!new URLSearchParams(window.location.search).has("paid")) return;
    window.history.replaceState(null, "", "/plans/");
    let stop = false; setBusy("check"); setNote({ ok: true, text: "Checking your payment..." });
    void (async () => { for (let i = 0; i < 6 && !stop; i++) { try { const d = await call({ action: "check" }); if (d.done || i === 5) { setV(d); setNote(d.done ? { ok: true, text: "Paid. Your plan is on." } : { ok: false, text: "The payment is not complete. If you paid, wait a few minutes and press Check my payment." }); break; } } catch (e) { setNote({ ok: false, text: (e as Error).message }); break; } await new Promise(r => setTimeout(r, 3000)); } setBusy(""); })();
    return () => { stop = true; };
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);
  useEffect(() => { void call().then(setV).catch(e => setNote({ ok: false, text: (e as Error).message })); }, []);

  const buy = async (plan: "plus" | "pro") => {
    setBusy(plan); setNote(null);
    if (region === "world") {
      try { const d = await call({ action: "buy", plan, agreed, region }); window.location.assign(d.url); } catch (e) { setNote({ ok: false, text: (e as Error).message }); setBusy(""); }
      return;
    }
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

  const pay = region === "world" ? v?.world : v?.pay;
  const me = v?.me, mine = me && !me.owner ? me.plan : null;
  return (
    <>
      {me ? <Header /> : <OpenBar />}
      <main className="page stack">
        {!me && <div><h1>Plans</h1><p style={{ marginTop: 12 }}>Thirty days at a time. You pay once, and nothing renews by itself.</p></div>}
        {note && <p className={note.ok ? "say" : "say bad"} role={note.ok ? "status" : "alert"}>{note.text}</p>}
        {pay?.test && pay.ok && <p className="say">Test mode. Use a test card: no real money moves. Only your account can see this.</p>}
        {mine && <section className="panel pad"><h2>You have {PLANS[mine].name}</h2><p style={{ marginTop: 8 }}>{me!.guest ? "Free for you, because you were invited personally. Its limits start again every 30 days." : me!.until ? `Until ${day(me!.until)}${me!.gift ? ", as a gift" : ""}.` : v!.on ? "No time limit." : "Plans are not switched on yet, so you can use everything within the daily limits."}{me!.usage && mine !== "free" && ` You have used ${Math.round(me!.usage.aiShare * 100)}% of its AI${v!.people ? ` and ${me!.usage.searches} of ${me!.usage.searchLimit} searches` : ""}.`}</p></section>}
        {region && <div className="line"><span>Where do you pay from?</span><div className="chips" role="group" aria-label="Where do you pay from?">{([["in", "India"], ["world", "Anywhere else"]] as const).map(([id, name]) => <button key={id} type="button" className="chip" aria-pressed={region === id} disabled={!!busy} onClick={() => { setRegion(id); setNote(null); }}>{name}</button>)}</div></div>}
        <div className="three plans">{Object.values(PLANS).map(p => {
          const has = mine === p.id, less = mine && RANK[p.id] < RANK[mine];
          return <section key={p.id} className={`panel pad stack${p.id === "plus" ? " on" : ""}`}>
            <div><h2>{p.name}</h2><p style={{ marginTop: 6 }}><b className="price">{region ? priceIn(p, region) : "\u00a0"}</b> {p.inr ? <small>for {PASS_DAYS} days, all taxes included</small> : <small>no card needed</small>}</p></div>
            <p>{p.line}</p>
            <ul className="dots grow">{[...p.gives, ...(v?.people ? p.people : [])].map(g => <li key={g}>{g}</li>)}</ul>
            {p.id !== "free" && me?.guest && RANK[p.id] <= RANK[me.plan] ? <p className="fine">You already have this for free.</p> : p.id !== "free" && (me ? (pay!.ok ? <button className={`btn big full${p.id === "plus" ? " main" : ""}`} disabled={!!busy || !agreed} onClick={() => void buy(p.id as "plus")}>{busy === p.id ? "Opening..." : has ? `Add ${PASS_DAYS} days` : less ? `Add ${PASS_DAYS} days for later` : `Pay ${priceIn(p, region!)}`}</button> : <p className="fine">{pay!.why}</p>) : <Link className="btn big full" href="/welcome/">Ask for an invite</Link>)}
          </section>;
        })}</div>
        {me && pay?.ok && <label className="check"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /><span>I am 18 or older and I accept the <Link href="/terms/">terms</Link> and the <Link href="/refunds/">refund rules</Link>.</span></label>}
        {me && pay?.ok && <p className="fine">{region === "in" ? "Razorpay takes the payment, by UPI, or with an Indian card or bank." : "Dodo Payments takes the payment and is the seller on your receipt. It works out the sales tax of your country, which is already in the price, and sends you the receipt."} This app never sees your card or bank details.</p>}
        <section className="panel pad stack tight"><h3>How the limits work</h3><p>{PAID.map(id => `${PLANS[id].name} includes $${PLANS[id].aiUsd.toFixed(2)} of AI for its ${PASS_DAYS} days, at most $${PLANS[id].aiUsdDay.toFixed(2)} on one day`).join(". ")}. That is counted at what the AI companies charge us. When it runs out, everything in Free goes on working, and you can add days: when nothing is left in your plan, the new days start at once. Moving from Plus to Pro starts Pro at once; the Plus days you have left wait until Pro ends.</p></section>
        {me && pay?.ok && <p><button className="btn small" disabled={!!busy} onClick={() => void check()}>{busy === "check" ? "Checking..." : "I paid but my plan is not on: check my payment"}</button></p>}
        {!!me?.payments.length && <section className="panel pad"><h2>Your payments</h2><ul className="rows" style={{ marginTop: 14 }}>{me.payments.map(p => <li key={p.orderId}><div style={{ flex: "1 1 220px", minWidth: 0 }}><b>{PLANS[p.plan].name}, {PASS_DAYS} days</b><br /><small style={{ overflowWrap: "anywhere" }}>{p.paidAt && day(p.paidAt)}. {p.paymentId}. Paid to {p.via === "dodo" ? "Dodo Payments" : v?.seller?.name ?? "the seller"}{p.test ? ". Test, no real money" : ""}</small></div><b>{money(p.amount, p.currency)}{p.status === "refunded" && " (refunded)"}</b></li>)}</ul><p className="fine" style={{ marginTop: 12 }}><button className="btn small" onClick={() => window.print()}>Print this as a receipt</button></p></section>}
      </main>
      <Footer />
    </>
  );
}
