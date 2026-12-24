import "server-only";
// WHO IS USING IT, AND HOW MUCH. AI and web searches run on the owner's keys,
// so everyone else has a daily allowance (USER_DAILY_AI_USD, default $0.50;
// USER_DAILY_SEARCHES, default 60). The owner is not limited here: the
// monthly caps in the model gateway still apply to everybody.

import { AsyncLocalStorage } from "node:async_hooks";
import { getDb } from "./db";
import { getUserSingleton, setUserSingleton } from "./user-singletons";
import { getUserRecord } from "./auth";

const acting = new AsyncLocalStorage<string>();
/** Runs work for a person outside a web request (the daily scan). */
export function runAs<T>(email: string, f: () => Promise<T>): Promise<T> { return acting.run(email, f); }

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
  return email.trim().toLowerCase() !== (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase() && getUserRecord(email)?.role === "user";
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
  readonly status = 429;
  constructor(what: string) { super(`You have used today's ${what} allowance. It starts again tomorrow (UTC).`); this.name = "AllowanceError"; }
}

export function aiSpentToday(email: string, now = new Date()): number {
  return (getDb().prepare("SELECT COALESCE(SUM(cost_usd), 0) AS t FROM ai_calls WHERE user_email = ? AND at >= ?").get(email, today(now)) as { t: number }).t;
}

export async function assertAiAllowance(): Promise<void> {
  const email = await currentUser();
  if (email && !isOwner(email) && aiSpentToday(email) >= dailyAiUsd()) throw new AllowanceError("AI");
}

/** Counts web searches against the day's allowance; refuses before spending. */
export function takeSearches(email: string, n: number, now = new Date()): void {
  if (isOwner(email)) return;
  const s = getUserSingleton<{ day: string; used: number }>(email, "search_usage");
  const used = s?.day === today(now) ? s.used : 0;
  if (used + n > dailySearches()) throw new AllowanceError("web search");
  setUserSingleton(email, "search_usage", { day: today(now), used: used + n });
}

export function usageToday(email: string): { limited: boolean; aiUsd: number; aiLimit: number; searches: number; searchLimit: number } {
  const s = getUserSingleton<{ day: string; used: number }>(email, "search_usage");
  return { limited: !isOwner(email), aiUsd: aiSpentToday(email), aiLimit: dailyAiUsd(), searches: s?.day === today() ? s.used : 0, searchLimit: dailySearches() };
}
