"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PLANS, rupees } from "../../lib/plans";

export type Money = { on: boolean; keys: "none" | "test" | "live"; world: "none" | "test" | "live"; seller: boolean; people: boolean; waiting: [string, string][]; takings: { paidUsd: number; paidInr: number; refundedInr: number; count: number; costUsd: number; unclaimed: number }; plans: Record<string, { plan: string; until: string | null; guest: boolean }> };
export function useMoney(): [Money | null, (b: object) => Promise<void>] {
  const [m, setM] = useState<Money | null>(null);
  const call = async (body?: object) => { const r = await fetch("/api/admin/billing", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined).catch(() => null); if (r?.ok) setM(await r.json()); };
  useEffect(() => { void call(); }, []);
  return [m, call];
}
/** For the owner: who pays, what comes in, and what still has to be set up. */
export function MoneyBox({ m, call }: { m: Money; call: (b: object) => Promise<void> }) {
  const todo = [!m.seller && "Your name, address, email and phone are not set on the server. Payments and the legal pages stay closed until they are.", m.keys === "none" && "Razorpay is not connected, so nobody in India can pay yet.", m.keys === "test" && "Razorpay is in test mode: only you can try a payment, with a test card.", m.world === "none" && "Dodo Payments is not connected, so nobody outside India can pay yet.", m.world === "test" && "Dodo Payments is in test mode: only you can try it."].filter(Boolean) as string[];
  return (
    <section className="panel pad stack">
      <div className="line apart"><div style={{ flex: "1 1 260px" }}><h2>Plans and money</h2><p style={{ marginTop: 8 }}>{m.on ? `Plans are on. People you invited by hand use Plus for free, at most $${PLANS.plus.aiUsd.toFixed(2)} of AI each per 30 days at your cost. Everyone else pays, or uses the free part, which costs you nothing.` : "Plans are off. Everyone you invited uses AI at your cost, within the daily limit."}</p></div><button className={m.on ? "btn" : "btn main"} onClick={() => void call({ action: "switch", on: !m.on })}>{m.on ? "Turn plans off" : "Turn plans on"}</button></div>
      <p>This month: {rupees(m.takings.paidInr)} in India and ${m.takings.paidUsd.toFixed(2)} elsewhere, before fees and tax, from {m.takings.count} payment{m.takings.count === 1 ? "" : "s"}{m.takings.refundedInr > 0 && `, ${rupees(m.takings.refundedInr)} refunded in India`}. Their AI cost ${m.takings.costUsd.toFixed(2)}. <Link href="/plans/">See the plans page</Link></p>
      {m.takings.unclaimed > 0 && <p className="say bad">{m.takings.unclaimed} payment{m.takings.unclaimed === 1 ? " belongs" : "s belong"} to a deleted account. Check in Razorpay whether to refund.</p>}
      {todo.length > 0 && <ul className="dots">{todo.map(t => <li key={t}>{t}</li>)}</ul>}
      {m.on && <details><summary>Sources that are off for customers</summary><p style={{ margin: "10px 0" }}>Their terms do not allow, or do not clearly allow, use in a paid product. They still work for you. Ask each for permission, then name it in SOURCES_CLEARED on the server.</p><ul className="dots">{m.waiting.map(([n, why]) => <li key={n}>{n}: {why}</li>)}</ul></details>}
    </section>
  );
}
