import "server-only";
// Who is asking, for limits. A signed-in person is counted as themselves: a
// college or an office shares one address, and must not share one limit.
import type { NextRequest } from "next/server";
import { getSession } from "../session";

/** The caller's address as the web server in front reports it: the last hop it added, which a caller cannot choose. */
export function addressOf(req: Pick<NextRequest, "headers">): string {
  return (req.headers.get("x-forwarded-for")?.split(",").pop() ?? req.headers.get("x-real-ip") ?? "local").trim().slice(0, 60) || "local";
}
export async function whoIsAsking(req: Pick<NextRequest, "headers">): Promise<string> { return (await getSession().catch(() => null))?.email ?? addressOf(req); }

const WINDOW = 15 * 60_000, tries = new Map<string, number[]>();
const recent = (k: string, now: number) => (tries.get(k) ?? []).filter(t => t > now - WINDOW);
/** Seconds to wait when any of these has failed too often in a quarter of an hour; 0 when free to try. */
export function tooManyTries(keys: [string, number][], now = Date.now()): number {
  let wait = 0;
  for (const [k, most] of keys) { const r = recent(k, now); if (r.length >= most) wait = Math.max(wait, Math.ceil((r[r.length - most] + WINDOW - now) / 1000)); }
  return wait;
}
export function failedTry(keys: string[], now = Date.now()): void {
  if (tries.size > 10_000) for (const k of tries.keys()) if (!recent(k, now).length) tries.delete(k);
  for (const k of keys) tries.set(k, [...recent(k, now), now].slice(-100));
}
export function _forgetTries(): void { tries.clear(); }
