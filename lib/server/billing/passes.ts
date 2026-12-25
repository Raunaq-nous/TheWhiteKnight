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
/** Free access on or off. Off ends what was given; days they paid for stay. */
export function setGuest(email: string, on: boolean, now = new Date()): void {
  const db = getDb(), n = db.prepare("UPDATE invites SET gift = ? WHERE used_by = ?").run(on ? "plus" : null, email).changes;
  if (on && !n) db.prepare("INSERT INTO invites (code, used, used_by, created_at, gift) VALUES (?, 1, ?, ?, 'plus')").run(`GUEST-${db.prepare("SELECT COUNT(*) + 1 AS n FROM invites").pluck().get()}-${now.getTime()}`, email, now.toISOString());
  if (!on) db.prepare("UPDATE passes SET ends_at = ? WHERE user_email = ? AND source = 'gift' AND ends_at > ?").run(now.toISOString(), email, now.toISOString());
}
export function planOf(email: string, now = new Date()): { plan: Plan; pass: Pass | null; until: string | null; guest: boolean } {
  const guest = guestPlan(email);
  // A guest's 30 days start again by themselves, each with its own limits, so the cost stays bounded.
  const pass = activePass(email, now) ?? (guest && plansOn() ? grantPass(email, guest, "gift", null, now) : null);
  if (!pass) return { plan: PLANS.free, pass: null, until: null, guest: false };
  // Passes of the same plan that follow on count as one stretch.
  let until = pass.endsAt;
  for (const p of passesOf(email)) if (p.plan === pass.plan && p.startsAt <= until && p.endsAt > until) until = p.endsAt;
  return { plan: PLANS[pass.plan], pass, until, guest: !!guest && pass.source === "gift" };
}

/**
 * Gives 30 days. The same plan is added to the end of what they have. A better
 * plan starts at once, and the days left of the smaller one wait until it ends.
 * One order can only ever give one pass.
 */
export function grantPass(email: string, plan: "plus" | "pro", source: "paid" | "gift", orderId: string | null, now = new Date()): Pass {
  const db = getDb(), at = (ms: number) => new Date(ms).toISOString();
  return db.transaction(() => {
    const had = orderId ? db.prepare("SELECT * FROM passes WHERE order_id = ?").get(orderId) as Row | undefined : undefined;
    if (had) return to(had);
    const t = now.getTime(), live = passesOf(email).filter(p => new Date(p.endsAt).getTime() > t);
    const same = live.filter(p => RANK[p.plan] >= RANK[plan]).map(p => new Date(p.endsAt).getTime()), start = Math.max(t, ...same), end = start + PASS_DAYS * DAY;
    for (const p of live.filter(x => RANK[x.plan] < RANK[plan])) {
      const s = new Date(p.startsAt).getTime(), e = new Date(p.endsAt).getTime();
      // One already going waits with the days it has left; a later one simply moves back.
      db.prepare("UPDATE passes SET starts_at = ?, ends_at = ? WHERE id = ?").run(at(s <= start ? end : s + PASS_DAYS * DAY), at(s <= start ? end + (e - start) : e + PASS_DAYS * DAY), p.id);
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
  })();
}
