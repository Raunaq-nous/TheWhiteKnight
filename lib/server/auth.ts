// AUTHENTICATION, in the app's own SQLite database. Nothing here makes a
// network call: users, sessions and invites are rows in careeros.db.
//   - Passwords: bcrypt (cost 12), worked out beside the app's own thread, so
//     many people signing in or joining at once do not stop it for the others.
//   - Sessions: a random 256-bit token lives only in the httpOnly cookie; the
//     database keeps its SHA-256, the user and an expiry (30 days). A stolen
//     database therefore cannot be replayed as cookies.
//   - Roles: "admin" or "user". ADMIN_EMAIL names the admin account.
import { createHash, randomBytes } from "crypto";
import { availableParallelism } from "os";
import { hash as bcryptHash, verify as bcryptVerify } from "@node-rs/bcrypt";
import { getDb } from "./db";

export const SESSION_DAYS = 30;
export const MIN_PASSWORD_LENGTH = 8;
export type Role = "admin" | "user";
export type AuthUser = { email: string; role: Role; createdAt: string };
export type AuthSession = { email: string; isAdmin: boolean };

export const normaliseEmail = (email: string): string => String(email ?? "").trim().toLowerCase();
const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

// ─── Passwords ──────────────────────────────────────────────────────────────

const BCRYPT_COST = 12;
// One processor is always left for the app itself; on a small server one password is worked out at a time.
const AT_ONCE = Math.max(1, Math.min(4, availableParallelism() - 1));
let busy = 0;
const line: (() => void)[] = [];
async function inTurn<T>(f: () => Promise<T>): Promise<T> {
  if (busy < AT_ONCE) busy++; else await new Promise<void>(go => line.push(go));
  try { return await f(); } finally { const next = line.shift(); if (next) next(); else busy--; }
}
export const hashPassword = (password: string): Promise<string> => inTurn(() => bcryptHash(password, BCRYPT_COST));

// Compared against when the email is unknown, so "no such user" and "wrong
// password" take the same time and cannot be told apart from outside.
let dummyHash: Promise<string> | null = null;
const dummy = () => (dummyHash ??= bcryptHash("not-a-real-password", BCRYPT_COST));

// ─── Users ──────────────────────────────────────────────────────────────────

type UserRow = { email: string; password_hash: string; role: string; created_at: string };

export function getUserRecord(email: string): (AuthUser & { passwordHash: string }) | null {
  const row = getDb().prepare("SELECT * FROM users WHERE email = ?").get(normaliseEmail(email)) as UserRow | undefined;
  return row ? { email: row.email, passwordHash: row.password_hash, role: row.role === "admin" ? "admin" : "user", createdAt: row.created_at } : null;
}

export function userExists(email: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM users WHERE email = ?").get(normaliseEmail(email));
}

export async function createUser(email: string, password: string, role: Role = "user"): Promise<AuthUser> {
  const e = normaliseEmail(email);
  if (!e || !e.includes("@")) throw new Error("A valid email is required");
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (userExists(e)) throw new Error("An account with this email already exists");
  const createdAt = new Date().toISOString();
  getDb().prepare("INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)").run(e, await hashPassword(password), role, createdAt);
  return { email: e, role, createdAt };
}

/** Everyone with an account; the ADMIN_EMAIL account is first, even if it has not signed in yet. */
export function listUsers(): string[] {
  const owner = normaliseEmail(process.env.ADMIN_EMAIL ?? "");
  const rows = (getDb().prepare("SELECT email FROM users ORDER BY created_at").all() as { email: string }[]).map(r => r.email);
  return [...new Set([...(owner ? [owner] : []), ...rows])];
}

// Accounts deleted since the app started: work already going for them must stop and leave nothing.
const gone = ((globalThis as { __careeros_gone?: Set<string> }).__careeros_gone ??= new Set<string>());
export const isDeleted = (email: string): boolean => gone.has(normaliseEmail(email)) && !userExists(email);

/** Removes a person and every row stored for them, in every table that has their address. */
export function deleteAccount(email: string): void {
  const e = normaliseEmail(email);
  gone.add(e);
  const db = getDb();
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map(t => t.name);
  db.transaction(() => {
    for (const t of tables) {
      if (!(db.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).some(c => c.name === "user_email")) continue;
      // The AI call log keeps its costs for the monthly caps, without saying whose they were.
      // Payments stay in the books the same way.
      db.prepare(t === "ai_calls" || t === "payments" ? `UPDATE ${t} SET user_email = NULL WHERE user_email = ?` : `DELETE FROM "${t}" WHERE user_email = ?`).run(e);
    }
    db.prepare("UPDATE invites SET used_by = NULL WHERE used_by = ?").run(e);
    db.prepare("DELETE FROM users WHERE email = ?").run(e);
  })();
}

/** Removes a user and every session of theirs. Their data rows are left alone. */
export function deleteUser(email: string): void {
  const e = normaliseEmail(email);
  const db = getDb();
  db.prepare("DELETE FROM sessions WHERE user_email = ?").run(e);
  db.prepare("DELETE FROM users WHERE email = ?").run(e);
}

/**
 * Creates the account as admin, or resets an existing account's password and
 * makes it admin. Every existing session of the account is signed out.
 */
export async function createOrResetAdmin(email: string, password: string): Promise<{ email: string; created: boolean }> {
  const e = normaliseEmail(email);
  if (!e || !e.includes("@")) throw new Error("A valid email is required");
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  const hash = await hashPassword(password);
  const db = getDb();
  const existed = userExists(e);
  if (existed) db.prepare("UPDATE users SET password_hash = ?, role = 'admin' WHERE email = ?").run(hash, e);
  else db.prepare("INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, 'admin', ?)").run(e, hash, new Date().toISOString());
  db.prepare("DELETE FROM sessions WHERE user_email = ?").run(e);
  return { email: e, created: !existed };
}

/** The user when the email and password match; null otherwise (same work either way). */
export async function verifyCredentials(email: string, password: string): Promise<AuthUser | null> {
  const user = getUserRecord(email);
  const known = user?.passwordHash ?? await dummy(), ok = await inTurn(() => bcryptVerify(String(password ?? ""), known)).catch(() => false);
  return user && ok ? { email: user.email, role: user.role, createdAt: user.createdAt } : null;
}

/** Changes the person's own password and signs out their other devices. */
export async function changePassword(email: string, next: string, keepToken?: string | null): Promise<void> {
  if (next.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  const e = normaliseEmail(email), hash = await hashPassword(next), db = getDb();
  db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(hash, e);
  db.prepare("DELETE FROM sessions WHERE user_email = ? AND token_hash <> ?").run(e, keepToken ? sha256(keepToken) : "");
}

const RESET_HOURS = 48;
/** A link for someone who forgot their password: works once, for two days. Only its hash is kept. Never for an admin account. */
export function createReset(email: string, now = new Date()): string | null {
  const u = getUserRecord(email);
  if (!u || u.role !== "user") return null;
  const token = randomBytes(32).toString("base64url"), db = getDb();
  db.prepare("INSERT INTO singletons (user_email, key, data, updated_at) VALUES (?, 'password_reset', ?, ?) ON CONFLICT (user_email, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at")
    .run(u.email, JSON.stringify({ hash: sha256(token), until: new Date(now.getTime() + RESET_HOURS * 3_600_000).toISOString() }), now.toISOString());
  return token;
}
/** Sets a new password from such a link and signs out every device. The email, or null when the link is wrong, used or old. */
export async function useReset(token: string, next: string, now = new Date()): Promise<string | null> {
  if (next.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (!token || token.length < 20 || token.length > 200) return null;
  const db = getDb(), want = sha256(token);
  const row = (db.prepare("SELECT user_email, data FROM singletons WHERE key = 'password_reset'").all() as { user_email: string; data: string }[]).find(r => { try { const d = JSON.parse(r.data) as { hash: string; until: string }; return d.hash === want && d.until > now.toISOString(); } catch { return false; } });
  if (!row) return null;
  // Used up first, so the same link cannot be used twice at once.
  if (db.prepare("DELETE FROM singletons WHERE user_email = ? AND key = 'password_reset' AND data = ?").run(row.user_email, row.data).changes !== 1) return null;
  await changePassword(row.user_email, next);
  return row.user_email;
}

export type PersonRow = { email: string; joined: string; lastSeen: string | null; ready: boolean; aiMonthUsd: number };
/** For the owner: who joined, when they were last signed in, whether setup is done, and what their AI use cost. Nothing they wrote. */
export function peopleOverview(now = new Date()): PersonRow[] {
  const month = now.toISOString().slice(0, 7);
  return getDb().prepare(`SELECT u.email AS email, u.created_at AS joined, (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_email = u.email) AS lastSeen,
    EXISTS (SELECT 1 FROM singletons p WHERE p.user_email = u.email AND p.key = 'career_plan' AND json_extract(p.data, '$.confirmed') = 1) AS ready,
    (SELECT COALESCE(SUM(a.cost_usd), 0) FROM ai_calls a WHERE a.user_email = u.email AND a.at >= ?) AS aiMonthUsd FROM users u WHERE u.role = 'user' ORDER BY u.created_at`).all(month)
    .map(r => { const x = r as PersonRow & { ready: number | boolean }; return { ...x, ready: !!x.ready, joined: x.joined.slice(0, 10), lastSeen: x.lastSeen?.slice(0, 10) ?? null }; });
}

// ─── Sessions ───────────────────────────────────────────────────────────────

/** A new session for the user: returns the token (for the cookie); only its hash is stored. */
export function createSession(email: string, now: Date = new Date()): string {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  const db = getDb();
  db.prepare("INSERT INTO sessions (token_hash, user_email, created_at, expires_at) VALUES (?, ?, ?, ?)").run(sha256(token), normaliseEmail(email), now.toISOString(), expires.toISOString());
  // Housekeeping: expired sessions are removed as new ones are made.
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now.toISOString());
  return token;
}

/** The signed-in user for a token, or null when unknown, expired or the user is gone. */
export function validateSession(token: string | undefined | null, now: Date = new Date()): AuthSession | null {
  if (!token || token.length < 20 || token.length > 200) return null;
  const db = getDb();
  const hash = sha256(token);
  const row = db.prepare(`
    SELECT s.expires_at AS expires_at, u.email AS email, u.role AS role
    FROM sessions s JOIN users u ON u.email = s.user_email
    WHERE s.token_hash = ?
  `).get(hash) as { expires_at: string; email: string; role: string } | undefined;
  if (!row) return null;
  if (row.expires_at <= now.toISOString()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
    return null;
  }
  return { email: row.email, isAdmin: row.role === "admin" };
}

export function deleteSession(token: string | undefined | null): void {
  if (token) getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
}

/** Cookie options: httpOnly, SameSite=Lax, Secure in production, 30 days. */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
    path: "/",
  };
}

// ─── Invites ────────────────────────────────────────────────────────────────

export type Invite = { code: string; used: boolean; usedBy: string | null; createdAt: string; /** The plan this person has for free, for as long as the owner says. */ gift: string | null };
type InviteRow = { code: string; used: number; used_by: string | null; created_at: string; gift: string | null };
const toInvite = (r: InviteRow): Invite => ({ code: r.code, used: r.used === 1, usedBy: r.used_by, createdAt: r.created_at, gift: r.gift });

export function createInvite(code: string, gift: "plus" | null = null): void {
  getDb().prepare("INSERT OR IGNORE INTO invites (code, used, used_by, created_at, gift) VALUES (?, 0, NULL, ?, ?)").run(code, new Date().toISOString(), gift);
}

export function getInvite(code: string): Invite | null {
  const r = getDb().prepare("SELECT * FROM invites WHERE code = ?").get(code) as InviteRow | undefined;
  return r ? toInvite(r) : null;
}

export function listInvites(): Invite[] {
  return (getDb().prepare("SELECT * FROM invites ORDER BY created_at DESC").all() as InviteRow[]).map(toInvite);
}

/** Marks an invite used; false when it does not exist or was already used (so two sign-ups cannot share one). */
export function useInvite(code: string, email: string): boolean {
  return getDb().prepare("UPDATE invites SET used = 1, used_by = ? WHERE code = ? AND used = 0").run(normaliseEmail(email), code).changes === 1;
}

export type RegisterResult = { ok: true; user: AuthUser } | { ok: false; reason: "invalid_invite" | "invite_used" | "exists" };

/**
 * Creates an account from an invite code. The check, the account and the
 * invite being marked used happen in one transaction, so one invite can
 * only ever create one account. New accounts are never admins.
 */
export async function registerWithInvite(email: string, password: string, code: string): Promise<RegisterResult> {
  const e = normaliseEmail(email);
  if (!e || !e.includes("@")) throw new Error("A valid email is required");
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  // A made-up code costs nothing: it is refused before the slow work, and checked again below.
  const early = getInvite(code);
  if (!early) return { ok: false, reason: "invalid_invite" };
  if (early.used) return { ok: false, reason: "invite_used" };
  const hash = await hashPassword(password); // slow work stays outside the transaction
  const db = getDb();
  return db.transaction((): RegisterResult => {
    const invite = getInvite(code);
    if (!invite) return { ok: false, reason: "invalid_invite" };
    if (invite.used) return { ok: false, reason: "invite_used" };
    if (userExists(e)) return { ok: false, reason: "exists" };
    const createdAt = new Date().toISOString();
    db.prepare("INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, 'user', ?)").run(e, hash, createdAt);
    useInvite(code, e);
    db.prepare("DELETE FROM waitlist WHERE email = ? OR code = ?").run(e, code);
    return { ok: true, user: { email: e, role: "user", createdAt } };
  })();
}
