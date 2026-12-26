import "server-only";
// WHO HAS WHICH PLAN, AND UNTIL WHEN. A pass is 30 days of one plan, bought or
// given by the owner. With plans switched on, someone without a pass costs
// nothing: no AI and no paid searches.
import { getDb } from "../db";
import { PASS_DAYS, PLANS, RANK, isPaid, type Plan, type PlanId } from "../../plans";

const DAY = 86_400_000, SETTING = "plans_on";
export type Pass = { id: number; plan: PlanId; startsAt: string; endsAt: string; source: "paid" | "gift"; orderId: string | null };
type Row = { id: number; plan: string; starts_at: string; ends_at: string; source: string; order_id: string | null };
const to = (r: Row): Pass => ({ id: r.id, plan: isPaid(r.plan) ? r.plan : "free", startsAt: r.starts_at, endsAt: r.ends_at, source: r.source === "gift" ? "gift" : "paid", orderId: r.order_id });

/** On: only people with a pass may use what costs money. Off: everyone invited has the daily allowance, at the owner's cost. */
export function plansOn(): boolean { return !!getDb().prepare("SELECT 1 FROM singletons WHERE user_email = '*server*' AND key = ? AND data = 'true'").get(SETTING); }
export function setPlansOn(on: boolean): void {
  getDb().prepare("INSERT INTO singletons (user_email, key, data, updated_at) VALUES ('*server*', ?, ?, ?) ON CONFLICT (user_email, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at").run(SETTING, String(on), new Date().toISOString());
}
export function passesOf(email: string): Pass[] { return (getDb().prepare("SELECT * FROM passes WHERE user_email = ? ORDER BY starts_at, id").all(email) as Row[]).map(to); }
/** The pass in use now: the best plan, when two overlap. */
export function activePass(email: string, now = new Date()): Pass | null {
  const t = now.toISOString();
  return passesOf(email).filter(p => p.startsAt <= t && p.endsAt > t).sort((a, b) => RANK[b.plan] - RANK[a.plan] || a.endsAt.localeCompare(b.endsAt))[0] ?? null;
}
/** The plan someone has for free because the owner invited them by hand. */
export function guestPlan(email: string): "plus" | "pro" | null { const r = getDb().prepare("SELECT gift FROM invites WHERE used_by = ? AND gift IS NOT NULL").get(email) as { gift: string } | undefined; return r && isPaid(r.gift) ? r.gift : null; }
const at = (ms: number) => new Date(ms).toISOString(), ms = (iso: string) => new Date(iso).getTime();
/** Days that wait never leave a gap: with nothing running now, the next ones start now. */
function closeGap(email: string, now: Date): void {
  const t = now.toISOString(), all = passesOf(email);
  if (all.some(p => p.startsAt <= t && p.endsAt > t)) return;
  const later = all.filter(p => p.startsAt > t), first = Math.min(...later.map(p => ms(p.startsAt))), by = first - now.getTime();
  for (const p of later) getDb().prepare("UPDATE passes SET starts_at = ?, ends_at = ? WHERE id = ?").run(at(ms(p.startsAt) - by), at(ms(p.endsAt) - by), p.id);
}
/** What a pass has used: what was counted before it was paused, and what its owner used since it began. */
export function usedOf(email: string, p: Pass): number {
  const db = getDb(), before = (db.prepare("SELECT used_usd AS u FROM passes WHERE id = ?").get(p.id) as { u: number } | undefined)?.u ?? 0;
  return before + (db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS t FROM ai_calls WHERE user_email = ? AND at >= ?").get(email, p.startsAt) as { t: number }).t;
}
/** Free access on or off. Off ends what was given; days they paid for start at once if they were waiting. */
export function setGuest(email: string, on: boolean, now = new Date()): void {
  const db = getDb();
  db.transaction(() => {
    const n = db.prepare("UPDATE invites SET gift = ? WHERE used_by = ?").run(on ? "plus" : null, email).changes;
    if (on && !n) db.prepare("INSERT INTO invites (code, used, used_by, created_at, gift) VALUES (?, 1, ?, ?, 'plus')").run(`GUEST-${db.prepare("SELECT COUNT(*) + 1 AS n FROM invites").pluck().get()}-${now.getTime()}`, email, now.toISOString());
    if (!on) { endGifts(email, now); closeGap(email, now); }
  })();
}
function endGifts(email: string, now: Date): void {
  const t = now.toISOString();
  getDb().prepare("DELETE FROM passes WHERE user_email = ? AND source = 'gift' AND starts_at > ?").run(email, t);
  getDb().prepare("UPDATE passes SET ends_at = ? WHERE user_email = ? AND source = 'gift' AND ends_at > ?").run(t, email, t);
}
export function planOf(email: string, now = new Date()): { plan: Plan; pass: Pass | null; until: string | null; guest: boolean } {
  const guest = guestPlan(email);
  if (!activePass(email, now)) closeGap(email, now);
  // A guest's 30 days start again by themselves, each with its own limits, so the cost stays bounded.
  const pass = activePass(email, now) ?? (guest && plansOn() ? grantPass(email, guest, "gift", null, now) : null);
  if (!pass) return { plan: PLANS.free, pass: null, until: null, guest: false };
  // Passes of the same plan that follow on count as one stretch.
  let until = pass.endsAt;
  for (const p of passesOf(email)) if (p.plan === pass.plan && p.startsAt <= until && p.endsAt > until) until = p.endsAt;
  return { plan: PLANS[pass.plan], pass, until, guest: !!guest && pass.source === "gift" };
}

/**
 * Gives 30 days. The same plan is added to the end of what they have, unless
 * that is used up: then the new days start now. A better plan starts at once,
 * and the days left of the smaller one wait until it ends. What someone pays
 * for never waits behind what they have for free. One order gives one pass.
 */
export function grantPass(email: string, plan: "plus" | "pro", source: "paid" | "gift", orderId: string | null, now = new Date()): Pass {
  const db = getDb();
  return db.transaction(() => {
    const had = orderId ? db.prepare("SELECT * FROM passes WHERE order_id = ?").get(orderId) as Row | undefined : undefined;
    if (had) return to(had);
    const t = now.getTime();
    if (source === "paid" && guestPlan(email)) endGifts(email, now);
    const current = activePass(email, now);
    // Nothing is left in the one they have: the days they just paid for must be worth something today.
    if (current && RANK[current.plan] >= RANK[plan] && current.plan === plan && usedOf(email, current) >= PLANS[plan].aiUsd) db.prepare("UPDATE passes SET ends_at = ? WHERE id = ?").run(now.toISOString(), current.id);
    closeGap(email, now);
    const live = passesOf(email).filter(p => ms(p.endsAt) > t), start = Math.max(t, ...live.filter(p => RANK[p.plan] >= RANK[plan]).map(p => ms(p.endsAt))), end = start + PASS_DAYS * DAY;
    for (const p of live.filter(x => RANK[x.plan] < RANK[plan])) {
      const s = ms(p.startsAt), e = ms(p.endsAt);
      // One already going waits with the days it has left, and with what it has already used; a later one simply moves back.
      if (s <= start) db.prepare("UPDATE passes SET starts_at = ?, ends_at = ?, used_usd = ? WHERE id = ?").run(at(end), at(end + (e - start)), usedOf(email, p), p.id);
      else db.prepare("UPDATE passes SET starts_at = ?, ends_at = ? WHERE id = ?").run(at(s + PASS_DAYS * DAY), at(e + PASS_DAYS * DAY), p.id);
    }
    const id = db.prepare("INSERT INTO passes (user_email, plan, starts_at, ends_at, source, order_id) VALUES (?, ?, ?, ?, ?, ?)").run(email, plan, at(start), at(end), source, orderId).lastInsertRowid;
    return to(db.prepare("SELECT * FROM passes WHERE id = ?").get(id) as Row);
  })();
}
/** After a refund: that pass ends now, and those that follow it move up. */
export function endPass(orderId: string, now = new Date()): void {
  const db = getDb();
  db.transaction(() => {
    const r = db.prepare("SELECT * FROM passes WHERE order_id = ?").get(orderId) as (Row & { user_email: string }) | undefined, t = now.toISOString();
    if (!r || r.ends_at <= t) return;
    const freed = new Date(r.ends_at).getTime() - Math.max(now.getTime(), new Date(r.starts_at).getTime());
    db.prepare("UPDATE passes SET starts_at = MIN(starts_at, ?), ends_at = ? WHERE id = ?").run(t, t, r.id);
    for (const p of db.prepare("SELECT * FROM passes WHERE user_email = ? AND starts_at >= ? AND id <> ?").all(r.user_email, r.ends_at, r.id) as Row[]) db.prepare("UPDATE passes SET starts_at = ?, ends_at = ? WHERE id = ?").run(new Date(new Date(p.starts_at).getTime() - freed).toISOString(), new Date(new Date(p.ends_at).getTime() - freed).toISOString(), p.id);
    closeGap(r.user_email, now);
  })();
}
