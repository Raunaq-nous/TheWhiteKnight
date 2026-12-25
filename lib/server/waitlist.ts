import "server-only";
// People who asked for an invite on the front page: an address and, if they
// said so, what they want. Only the owner sees it. A row goes when they join.
import { randomBytes } from "crypto";
import { getDb } from "./db";
import { createInvite, normaliseEmail, userExists } from "./auth";
import { validAddress } from "../mail-message";

export const WAITLIST_MAX = 20_000;
export type Waiting = { email: string; wants: string; createdAt: string; code: string | null; invitedAt: string | null };
type Row = { email: string; wants: string; created_at: string; code: string | null; invited_at: string | null };
const to = (r: Row): Waiting => ({ email: r.email, wants: r.wants, createdAt: r.created_at, code: r.code, invitedAt: r.invited_at });

export function newCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return [...randomBytes(8)].map(b => chars[b % chars.length]).join("");
}
/** False only for something that is not an address. Whether it was already there, or has an account, is not told to anyone. */
export function askForInvite(email: string, wants = "", now = new Date()): boolean {
  const e = normaliseEmail(email);
  if (e.length > 200 || !validAddress(e)) return false;
  const db = getDb();
  if (userExists(e) || (db.prepare("SELECT COUNT(*) AS n FROM waitlist").get() as { n: number }).n >= WAITLIST_MAX) return true;
  db.prepare("INSERT OR IGNORE INTO waitlist (email, wants, created_at) VALUES (?, ?, ?)").run(e, wants.replace(/\s+/g, " ").trim().slice(0, 140), now.toISOString());
  return true;
}
/** Those not invited yet, oldest first, after those invited who have not joined. */
export function waitlist(limit = 200): { waiting: number; invited: Waiting[]; next: Waiting[] } {
  const db = getDb();
  return {
    waiting: (db.prepare("SELECT COUNT(*) AS n FROM waitlist WHERE code IS NULL").get() as { n: number }).n,
    invited: (db.prepare("SELECT * FROM waitlist WHERE code IS NOT NULL ORDER BY invited_at DESC, created_at LIMIT ?").all(limit) as Row[]).map(to),
    next: (db.prepare("SELECT * FROM waitlist WHERE code IS NULL ORDER BY created_at LIMIT ?").all(limit) as Row[]).map(to),
  };
}
/** Makes an invite for each of the next few. Nothing is sent: the owner sends each one. */
export function inviteNext(n: number, now = new Date()): number {
  const db = getDb(), count = Math.max(0, Math.min(50, Math.floor(n) || 0));
  return db.transaction(() => {
    const rows = db.prepare("SELECT email FROM waitlist WHERE code IS NULL ORDER BY created_at LIMIT ?").all(count) as { email: string }[];
    for (const r of rows) { const code = newCode(); createInvite(code); db.prepare("UPDATE waitlist SET code = ?, invited_at = ? WHERE email = ?").run(code, now.toISOString(), r.email); }
    return rows.length;
  })();
}
/** Takes someone off, and their unused invite with them. */
export function removeWaiting(email: string): void {
  const db = getDb(), e = normaliseEmail(email), r = db.prepare("SELECT code FROM waitlist WHERE email = ?").get(e) as { code: string | null } | undefined;
  if (r?.code) db.prepare("DELETE FROM invites WHERE code = ? AND used = 0").run(r.code);
  db.prepare("DELETE FROM waitlist WHERE email = ?").run(e);
}
