/**
 * Authentication lives in the app's own SQLite database: register, sign in,
 * sign out, expired sessions, wrong passwords, invites, admin creation, and
 * (the point of the change) no outbound network call anywhere in it. fetch is
 * replaced with a function that throws, and counted.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import os from "os";
import path from "path";
import fs from "fs";
import { createHash } from "crypto";
import { PassThrough } from "stream";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";

const jar = vi.hoisted(() => ({ cookies: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (jar.cookies[n] ? { name: n, value: jar.cookies[n] } : undefined) }),
}));

import { _resetDbForTesting, getDb } from "../server/db";
import {
  createUser, createOrResetAdmin, verifyCredentials, createSession, validateSession, deleteSession, createInvite, getInvite, listInvites,
  getUserRecord, userExists, SESSION_DAYS,
} from "../server/auth";
import { COOKIE_NAME, getSession } from "../session";
import { POST as login, WRONG_LOGIN } from "../../app/api/auth/login/route";
import { POST as logout } from "../../app/api/auth/logout/route";
import { POST as register } from "../../app/api/auth/register/route";
import { POST as setup } from "../../app/api/admin/setup/route";
import { GET as listInvitesRoute, POST as makeInvite } from "../../app/api/admin/invite/route";
import { proxy } from "../../proxy";
import { readHidden } from "../../scripts/create-admin";

const ORIGINAL_FETCH = global.fetch;
const ORIGINAL_ENV = { ...process.env };
let fetchCalls: unknown[][];
let tmpDir: string;
let n = 0;

const json = (url: string, body: unknown, cookie?: string) =>
  new NextRequest(`http://localhost${url}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}) } });
const cookieFrom = (res: Response): string => {
  const line = res.headers.getSetCookie().find(l => l.startsWith(`${COOKIE_NAME}=`)) ?? "";
  return line.split(";")[0].slice(COOKIE_NAME.length + 1);
};
const setCookieLine = (res: Response): string => res.headers.getSetCookie().find(l => l.startsWith(`${COOKIE_NAME}=`)) ?? "";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-auth-"));
  process.env.CAREEROS_DB_PATH = path.join(tmpDir, `auth-${++n}.db`);
  _resetDbForTesting();
  jar.cookies = {};
  fetchCalls = [];
  // Authentication must never reach for the network.
  global.fetch = ((...args: unknown[]) => { fetchCalls.push(args); throw new Error("outbound network call during authentication"); }) as typeof fetch;
});
afterEach(() => {
  expect(fetchCalls).toEqual([]);
  global.fetch = ORIGINAL_FETCH;
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});
afterAll(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; });

describe("register (with an invite)", () => {
  it("creates a user account, signs them in, and uses the invite up", async () => {
    createInvite("ABCD2345");
    const res = await register(json("/api/auth/register", { email: "New.User@Example.com", password: "a-good-password", inviteCode: "abcd2345".toUpperCase() }));
    expect(res.status).toBe(200);
    expect((await res.json()).email).toBe("new.user@example.com");

    const user = getUserRecord("new.user@example.com")!;
    expect(user.role).toBe("user");
    expect(user.passwordHash).not.toContain("a-good-password");
    expect(await bcrypt.compare("a-good-password", user.passwordHash)).toBe(true);
    expect(validateSession(cookieFrom(res))).toEqual({ email: "new.user@example.com", isAdmin: false });
    expect(getInvite("ABCD2345")).toMatchObject({ used: true, usedBy: "new.user@example.com" });
  });

  it("an invite works once; a bad code, a duplicate email and a short password are refused in plain words", async () => {
    createInvite("ONCEONLY");
    const ok = await register(json("/api/auth/register", { email: "a@x.io", password: "password-1", inviteCode: "ONCEONLY" }));
    expect(ok.status).toBe(200);

    const reuse = await register(json("/api/auth/register", { email: "b@x.io", password: "password-2", inviteCode: "ONCEONLY" }));
    expect(reuse.status).toBe(400);
    expect((await reuse.json()).error).toBe("This invite code has already been used");
    expect(userExists("b@x.io")).toBe(false);

    const bad = await register(json("/api/auth/register", { email: "c@x.io", password: "password-3", inviteCode: "NOPE" }));
    expect((await bad.json()).error).toBe("Invalid invite code");

    createInvite("SECOND01");
    const dup = await register(json("/api/auth/register", { email: "A@X.io", password: "password-4", inviteCode: "SECOND01" }));
    expect(dup.status).toBe(409);
    expect(getInvite("SECOND01")!.used).toBe(false); // a refused sign-up does not burn the invite

    const short = await register(json("/api/auth/register", { email: "d@x.io", password: "short", inviteCode: "SECOND01" }));
    expect(short.status).toBe(400);
    expect((await short.json()).error).toMatch(/at least 8 characters/);
  });

  it("nobody can register as admin, and a registered user cannot list or create invites", async () => {
    createInvite("INVITE01");
    const res = await register(json("/api/auth/register", { email: "sneaky@x.io", password: "password-1", inviteCode: "INVITE01", role: "admin", isAdmin: true }));
    expect(getUserRecord("sneaky@x.io")!.role).toBe("user");
    jar.cookies[COOKIE_NAME] = cookieFrom(res);
    expect((await listInvitesRoute()).status).toBe(403);
    expect((await makeInvite(json("/api/admin/invite", {}))).status).toBe(403);
  });
});

describe("sign in", () => {
  beforeEach(async () => { await createUser("me@example.com", "right-password", "user"); });

  it("signs in with the right password: an httpOnly, SameSite cookie for 30 days; only the token's hash is stored", async () => {
    const res = await login(json("/api/auth/login", { email: "  ME@example.com ", password: "right-password" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, email: "me@example.com", isAdmin: false });

    const line = setCookieLine(res);
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=lax/i);
    expect(line).toMatch(/Path=\//);
    expect(line).toMatch(new RegExp(`Max-Age=${60 * 60 * 24 * SESSION_DAYS}`));
    const token = cookieFrom(res);
    expect(token.length).toBeGreaterThan(30);

    const rows = getDb().prepare("SELECT * FROM sessions").all() as { token_hash: string; user_email: string; expires_at: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(sha256(token));
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows[0].user_email).toBe("me@example.com");

    jar.cookies[COOKIE_NAME] = token;
    expect(await getSession()).toEqual({ email: "me@example.com", isAdmin: false });
  });

  it("a wrong password and an unknown email give the same plain answer, and no session", async () => {
    const wrong = await login(json("/api/auth/login", { email: "me@example.com", password: "wrong-password" }));
    const unknown = await login(json("/api/auth/login", { email: "nobody@example.com", password: "wrong-password" }));
    for (const r of [wrong, unknown]) {
      expect(r.status).toBe(401);
      expect((await r.json()).error).toBe("Wrong email or password");
      expect(setCookieLine(r)).toBe("");
    }
    expect(WRONG_LOGIN).toBe("Wrong email or password");
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    expect(await verifyCredentials("me@example.com", "wrong-password")).toBeNull();
  });

  it("a technical failure still shows only 'Wrong email or password'; the real cause goes to the log", async () => {
    getDb().exec("DROP TABLE sessions"); // makes creating the session fail
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await login(json("/api/auth/login", { email: "me@example.com", password: "right-password" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Wrong email or password" });
    expect(String(log.mock.calls[0].join(" "))).toMatch(/no such table: sessions/);
  });

  it("asks for both fields when one is missing", async () => {
    expect((await login(json("/api/auth/login", { email: "me@example.com" }))).status).toBe(400);
    expect((await login(json("/api/auth/login", {}))).status).toBe(400);
  });
});

describe("sign out and expiry", () => {
  beforeEach(async () => { await createUser("me@example.com", "right-password", "user"); });

  it("sign out ends the session in the database and clears the cookie", async () => {
    const token = cookieFrom(await login(json("/api/auth/login", { email: "me@example.com", password: "right-password" })));
    expect(validateSession(token)).not.toBeNull();

    const res = await logout(json("/api/auth/logout", {}, token));
    expect(res.status).toBe(200);
    expect(setCookieLine(res)).toMatch(/Max-Age=0/);
    expect(validateSession(token)).toBeNull(); // the copied token is dead, not just the cookie
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
    // Signing out with no session is harmless.
    expect((await logout(json("/api/auth/logout", {}))).status).toBe(200);
  });

  it("an expired session is refused and removed", () => {
    const issued = new Date(Date.now() - (SESSION_DAYS + 1) * 86_400_000);
    const token = createSession("me@example.com", issued);
    expect(validateSession(token, new Date(issued.getTime() + (SESSION_DAYS - 1) * 86_400_000))).not.toBeNull();
    expect(validateSession(token)).toBeNull();
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
  });

  it("unknown, malformed and orphaned tokens are refused; deleting a user ends their sessions", async () => {
    expect(validateSession(undefined)).toBeNull();
    expect(validateSession("")).toBeNull();
    expect(validateSession("short")).toBeNull();
    expect(validateSession("x".repeat(43))).toBeNull();
    const token = createSession("me@example.com");
    getDb().prepare("DELETE FROM users WHERE email = ?").run("me@example.com"); // user gone, session row left behind
    expect(validateSession(token)).toBeNull();
    deleteSession(token);
  });

  it("the gate (proxy): no cookie, a forged cookie and an expired cookie get 401 on API routes; a real one passes", async () => {
    const live = createSession("me@example.com");
    const expired = createSession("me@example.com", new Date(Date.now() - 40 * 86_400_000));
    const call = (cookie?: string) => proxy(new NextRequest("http://localhost/api/score", { method: "POST", headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {} }));

    expect((await call()).status).toBe(401);
    expect((await call("forged-token-that-was-never-issued-by-us")).status).toBe(401);
    const exp = await call(expired);
    expect(exp.status).toBe(401);
    expect(setCookieLine(exp)).toMatch(/Max-Age=0/);
    const ok = await call(live);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-middleware-next")).toBe("1");

    // Pages redirect to the login form; the login page and auth routes stay open.
    const page = await proxy(new NextRequest("http://localhost/applications"));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toMatch(/\/login$/);
    expect((await proxy(new NextRequest("http://localhost/login"))).headers.get("x-middleware-next")).toBe("1");
    expect((await proxy(new NextRequest("http://localhost/api/auth/login", { method: "POST" }))).headers.get("x-middleware-next")).toBe("1");
  });
});

describe("admin account", () => {
  it("create-admin creates the admin, and a second run resets the password and signs the account out everywhere", async () => {
    const created = await createOrResetAdmin("Admin@Example.com", "first-password");
    expect(created).toEqual({ email: "admin@example.com", created: true });
    expect(getUserRecord("admin@example.com")!.role).toBe("admin");
    const token = createSession("admin@example.com");
    expect(validateSession(token)?.isAdmin).toBe(true);

    const reset = await createOrResetAdmin("admin@example.com", "second-password");
    expect(reset.created).toBe(false);
    expect(await verifyCredentials("admin@example.com", "first-password")).toBeNull();
    expect(await verifyCredentials("admin@example.com", "second-password")).toMatchObject({ email: "admin@example.com", role: "admin" });
    expect(validateSession(token)).toBeNull();

    await expect(createOrResetAdmin("admin@example.com", "short")).rejects.toThrow(/at least 8/);
    await expect(createOrResetAdmin("not-an-email", "long-enough-pw")).rejects.toThrow(/valid email/);
  });

  it("resetting promotes an existing ordinary user to admin without touching anyone else", async () => {
    await createUser("boss@example.com", "old-password", "user");
    await createUser("other@example.com", "other-password", "user");
    await createOrResetAdmin("boss@example.com", "new-password");
    expect(getUserRecord("boss@example.com")!.role).toBe("admin");
    expect(getUserRecord("other@example.com")!.role).toBe("user");
    expect(await verifyCredentials("other@example.com", "other-password")).not.toBeNull();
  });

  it("the admin can make and list invites; the invite then registers a user", async () => {
    await createOrResetAdmin("admin@example.com", "admin-password");
    const signedIn = await login(json("/api/auth/login", { email: "admin@example.com", password: "admin-password" }));
    expect((await signedIn.json()).isAdmin).toBe(true);
    jar.cookies[COOKIE_NAME] = cookieFrom(signedIn);

    const made = await makeInvite(json("/api/admin/invite", { code: "friend01" }));
    expect((await made.json()).code).toBe("FRIEND01");
    const generated = (await (await makeInvite(json("/api/admin/invite", {}))).json()).code as string;
    expect(generated).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    const listed = (await (await listInvitesRoute()).json()).codes as { code: string }[];
    expect(listed.map(c => c.code).sort()).toEqual(["FRIEND01", generated].sort());
    expect(listInvites()).toHaveLength(2);

    const joined = await register(json("/api/auth/register", { email: "friend@example.com", password: "friend-password", inviteCode: "FRIEND01" }));
    expect(joined.status).toBe(200);
  });

  it("the one-time setup route needs the setup secret and ADMIN_EMAIL, and makes the admin only once", async () => {
    process.env.SETUP_SECRET = "the-setup-secret";
    process.env.ADMIN_EMAIL = "Owner@Example.com";
    expect((await setup(json("/api/admin/setup", { adminPassword: "long-enough-pw", setupSecret: "wrong" }))).status).toBe(403);
    expect((await setup(json("/api/admin/setup", { adminPassword: "short", setupSecret: "the-setup-secret" }))).status).toBe(400);
    const ok = await setup(json("/api/admin/setup", { adminPassword: "long-enough-pw", setupSecret: "the-setup-secret" }));
    expect(ok.status).toBe(200);
    expect(getUserRecord("owner@example.com")!.role).toBe("admin");
    expect((await setup(json("/api/admin/setup", { adminPassword: "long-enough-pw", setupSecret: "the-setup-secret" }))).status).toBe(409);
    delete process.env.ADMIN_EMAIL;
    expect((await setup(json("/api/admin/setup", { adminPassword: "long-enough-pw", setupSecret: "the-setup-secret" }))).status).toBe(400);
  });
});

describe("the password prompt", () => {
  it("shows the prompt but never the password (typed into a terminal)", async () => {
    const out = new PassThrough();
    const written: string[] = [];
    out.on("data", d => written.push(d.toString()));
    const handlers: Record<string, (c: string) => void> = {};
    const tty = {
      isTTY: true, setRawMode: vi.fn(), resume: vi.fn(), pause: vi.fn(), setEncoding: vi.fn(),
      on: (ev: string, fn: (c: string) => void) => { handlers[ev] = fn; },
      removeListener: vi.fn(),
    };
    const p = readHidden("Password: ", tty as never, out as never);
    handlers.data("hunter2-secret");
    handlers.data("X\u007f\r"); // a typo and backspace, then Enter
    expect(await p).toBe("hunter2-secret");
    const screen = written.join("");
    expect(screen).toContain("Password: ");
    expect(screen).not.toContain("hunter2");
    expect(tty.setRawMode).toHaveBeenCalledWith(true);
    expect(tty.setRawMode).toHaveBeenLastCalledWith(false);
  });

  it("reads a line from piped input without echoing it", async () => {
    const input = new PassThrough();
    const out = new PassThrough();
    const written: string[] = [];
    out.on("data", d => written.push(d.toString()));
    const p = readHidden("Password: ", input as never, out as never);
    input.write("piped-password\nsecond line\n");
    expect(await p).toBe("piped-password");
    // A second prompt gets the next line, not nothing (both lines arrived together).
    expect(await readHidden("Again: ", input as never, out as never)).toBe("second line");
    expect(written.join("")).not.toContain("piped-password");
  });
});

describe("authentication makes no network calls and has no outside dependency", () => {
  it("none of its source files can reach the network or name an outside auth service", () => {
    const root = path.resolve(__dirname, "../..");
    const files = [
      "lib/server/auth.ts", "lib/session.ts", "proxy.ts", "scripts/create-admin.ts",
      "app/api/auth/login/route.ts", "app/api/auth/logout/route.ts", "app/api/auth/register/route.ts", "app/api/auth/me/route.ts",
      "app/api/admin/setup/route.ts", "app/api/admin/invite/route.ts",
    ];
    for (const f of files) {
      // Code only: comments may mention fetch() or a URL.
      const src = fs.readFileSync(path.join(root, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      expect(src, f).not.toMatch(/\bfetch\s*\(|upstash|redis|KV_REST|lib\/kv|axios|https?:\/\//i);
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some(d => /upstash|redis/i.test(d))).toBe(false);
    expect(fs.existsSync(path.join(root, "lib/kv.ts"))).toBe(false);
  });
});
