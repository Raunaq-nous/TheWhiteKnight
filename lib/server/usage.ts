import "server-only";
// WHO IS USING IT, AND HOW MUCH. AI and web searches run on the owner's keys,
// so everyone else has a daily allowance (USER_DAILY_AI_USD, default $0.50;
// USER_DAILY_SEARCHES, default 60). The owner is not limited here: the
// monthly caps in the model gateway still apply to everybody.

import { AsyncLocalStorage } from "node:async_hooks";
import { getDb } from "./db";
import { getUserSingleton, setUserSingleton } from "./user-singletons";
import { deleteAccount, getUserRecord, isDeleted } from "./auth";
import { planOf, plansOn, usedOf } from "./billing/passes";
import type { Plan } from "../plans";

const acting = new AsyncLocalStorage<string>();
/** Runs work for a person outside a web request (the daily scan). */
export async function runAs<T>(email: string, f: () => Promise<T>): Promise<T> {
  try { return await acting.run(email, f); } finally {
    // The account went while this was running: nothing it wrote afterwards may stay.
    if (isDeleted(email)) deleteAccount(email);
  }
}

/** The person this work is for: set by runAs, else the signed-in user; null in scripts. */
export async function currentUser(): Promise<string | null> {
  const set = acting.getStore();
  if (set) return set;
  if (process.env.VITEST) return null;
  try {
    const { getSession } = await import("../session");
    return (await getSession())?.email ?? null;
  } catch { return null; }
}

/** An account made with an invite. Every signed-in person has an account record, so nobody can be missed here. */
export function isInvited(email: string): boolean {
  // An account deleted while work for it was still going is not the owner's either.
  return email.trim().toLowerCase() !== (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase() && (getUserRecord(email)?.role === "user" || isDeleted(email));
}
/** The admin account itself: what the built-in portfolio belongs to. */
export function isAdminAccount(email: string): boolean {
  const e = email.trim().toLowerCase();
  return !!e && (e === (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase() || getUserRecord(e)?.role === "admin");
}
export function isOwner(email: string): boolean { return !isInvited(email); }

const num = (v: string | undefined, d: number) => { const n = Number(v); return v?.trim() && Number.isFinite(n) && n >= 0 ? n : d; };
export const dailyAiUsd = () => num(process.env.USER_DAILY_AI_USD, 0.5);
export const dailySearches = () => num(process.env.USER_DAILY_SEARCHES, 60);
const today = (now = new Date()) => now.toISOString().slice(0, 10);

export class AllowanceError extends Error {
  readonly status: number;
  constructor(what: string, whole?: string, status = 402) { super(whole ?? `You have used today's ${what} allowance. It starts again tomorrow (UTC).`); this.name = "AllowanceError"; this.status = whole ? status : 429; }
}

/** What a person may use: by their plan when plans are on, else the same daily allowance for everyone. */
export function limitsOf(email: string, now = new Date()): { plan: Plan | null; since: string; until: string | null; /** Used in this pass so far, in dollars. */ used: number; aiDay: number; aiTotal: number; searchDay: number; searchTotal: number } {
  if (!plansOn()) return { plan: null, since: today(now), until: null, used: 0, aiDay: dailyAiUsd(), aiTotal: Infinity, searchDay: dailySearches(), searchTotal: Infinity };
  const { plan, pass, until } = planOf(email, now);
  return { plan, since: pass?.startsAt ?? today(now), until, used: pass ? usedOf(email, pass) : 0, aiDay: plan.aiUsdDay, aiTotal: plan.aiUsd, searchDay: plan.searchesDay, searchTotal: plan.searches };
}
const NEEDS = (what: string) => `${what} is part of a paid plan. See Plans, under You.`;
const USED_UP = (what: string, until: string | null) => `You have used all the ${what} in your plan${until ? `, which runs to ${until.slice(0, 10)}` : ""}. See Plans, under You, to add more.`;

export function aiSpentSince(email: string, since: string): number {
  return (getDb().prepare("SELECT COALESCE(SUM(cost_usd), 0) AS t FROM ai_calls WHERE user_email = ? AND at >= ?").get(email, since) as { t: number }).t;
}
export const aiSpentToday = (email: string, now = new Date()): number => aiSpentSince(email, today(now));

/** What is left for today, in dollars; for the owner there is no limit here. */
export function aiLeft(email: string, now = new Date()): number {
  if (isOwner(email)) return Infinity;
  if (isDeleted(email)) return 0;
  const l = limitsOf(email, now);
  return Math.max(0, Math.min(l.aiDay - aiSpentToday(email, now), l.aiTotal - l.used));
}
export async function assertAiAllowance(): Promise<void> {
  const email = await currentUser();
  if (!email || isOwner(email)) return;
  if (isDeleted(email)) throw new AllowanceError("AI", "This account no longer exists.", 410);
  const l = limitsOf(email);
  if (l.plan && l.aiTotal <= 0) throw new AllowanceError("AI", NEEDS("Anything the AI reads, scores or writes"));
  if (l.plan && l.used >= l.aiTotal) throw new AllowanceError("AI", USED_UP("AI", l.until));
  if (aiSpentToday(email) >= l.aiDay) throw new AllowanceError("AI");
}

/** Counts web searches against the day's allowance; refuses before spending. */
export function takeSearches(email: string, n: number, now = new Date()): void {
  if (isOwner(email)) return;
  const l = limitsOf(email, now), s = searchesUsed(email, l.since, now);
  if (l.plan && l.searchTotal <= 0) throw new AllowanceError("web search", NEEDS("Finding people and researching companies"));
  if (l.plan && !peopleOpen()) throw new AllowanceError("web search", "Searching for people is not open yet. Look on LinkedIn, put the person in under Someone you found yourself, and the message is written the same way.", 409);
  if (l.plan && s.total + n > l.searchTotal) throw new AllowanceError("web search", USED_UP("searches for people and companies", l.until));
  if (s.today + n > l.searchDay) throw new AllowanceError("web search");
  setUserSingleton(email, "search_usage", { day: today(now), used: s.today + n, since: l.since, total: s.total + n });
}
/** Today's count, and the count since a pass began. */
function searchesUsed(email: string, since: string, now = new Date()): { today: number; total: number } {
  const s = getUserSingleton<{ day: string; used: number; since?: string; total?: number }>(email, "search_usage");
  return { today: s?.day === today(now) ? s.used : 0, total: s?.since === since ? s.total ?? 0 : 0 };
}

/** Whether customers may use the paid people and company search (source-terms.ts). */
export const peopleOpen = () => /(^|,)\s*exa\s*(,|$)/i.test(process.env.SOURCES_CLEARED ?? "");

export type Usage = { limited: boolean; aiUsd: number; aiLimit: number; searches: number; searchLimit: number; plan?: { id: string; name: string; until: string | null; aiShare: number; searches: number; searchLimit: number } };
export function usageToday(email: string): Usage {
  const l = limitsOf(email), s = searchesUsed(email, l.since);
  return { limited: !isOwner(email), aiUsd: aiSpentToday(email), aiLimit: l.aiDay, searches: s.today, searchLimit: l.searchDay,
    ...(l.plan && !isOwner(email) ? { plan: { id: l.plan.id, name: l.plan.name, until: l.until, aiShare: l.aiTotal ? Math.min(1, l.used / l.aiTotal) : 0, searches: s.total, searchLimit: l.searchTotal } } : {}) };
}
