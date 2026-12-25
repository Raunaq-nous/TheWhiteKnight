import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path"; import Database from "better-sqlite3";
const { who } = vi.hoisted(() => ({ who: { email: "", isAdmin: false } }));
vi.mock("../session", () => ({ COOKIE_NAME: "careeros_session", getSession: async () => (who.email ? { ...who } : null) }));
import { simpleParser } from "mailparser";
import { NextRequest } from "next/server";
import { _resetDbForTesting, getDb } from "../server/db";
import { changePassword, createOrResetAdmin, createReset, createSession, createUser, peopleOverview, useReset, validateSession, verifyCredentials } from "../server/auth";
import { backupDir, KEEP_BACKUPS, listBackups, makeBackup } from "../server/backup";
import { _forgetTries, addressOf, failedTry, tooManyTries, whoIsAsking } from "../server/who";
import { approvalRepo } from "../server/repositories/approval-repo";
import { sendNow } from "../server/services/gmail-send";
import { _setDeliverForTesting } from "../server/services/gmail-deliver";
import { connectGmail, MailError } from "../server/services/gmail-service";
import { POST as login } from "../../app/api/auth/login/route";
import { GET as gateway } from "../../app/api/gateway/route";
import { GET as people, POST as makeLink } from "../../app/api/admin/people/route";
import { POST as push } from "../../app/api/portfolio/push/route";

const OWNER = "owner@example.com", ASHA = "asha@example.org", MIRA = "mira@example.org"; let dir: string;
const req = (body: object, headers: Record<string, string> = {}) => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body), headers });
const sent: { from: string; to: string; raw: string }[] = [];
beforeEach(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "pilot-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; _resetDbForTesting(); _forgetTries(); who.email = ""; who.isAdmin = false; sent.length = 0; await createOrResetAdmin(OWNER, "password-1"); await createUser(ASHA, "password-1"); await createUser(MIRA, "password-1"); _setDeliverForTesting(async m => { sent.push({ from: m.from, to: m.to, raw: m.raw.toString() }); }); });
afterEach(() => { _setDeliverForTesting(null); _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });
const connect = (e: string) => connectGmail(e, e.replace("example.org", "gmail.com"), "abcd efgh ijkl mnop", FAKE as never);
const FAKE = () => ({ on() {}, async connect() {}, async list() { return [{ path: "[Gmail]/Drafts", specialUse: "\\Drafts" }]; }, async append() { return {}; }, async logout() {}, close() {} });

describe("Send now", () => {
  it("one press is one approval on record and one email, from the person's own Gmail; the same again is refused", async () => {
    await connect(ASHA); await sendNow(ASHA, { to: "hm@co.com", subject: "Hello", text: "A short note." });
    expect(sent).toHaveLength(1); expect(sent[0]).toMatchObject({ from: "asha@gmail.com", to: "hm@co.com" }); expect((await simpleParser(sent[0].raw)).text).toContain("A short note.");
    const a = approvalRepo.list(ASHA); expect(a).toHaveLength(1); expect(a[0]).toMatchObject({ status: "consumed", action: { payload: { channel: "gmail_send", to: "hm@co.com" } } });
    await expect(sendNow(ASHA, { to: "hm@co.com", subject: "Hello", text: "A short note." })).rejects.toThrow(/already sent/); expect(sent).toHaveLength(1);
  });
  it("without Gmail, an address or a success nothing goes out, and nothing is left waiting to go later", async () => {
    await expect(sendNow(MIRA, { to: "a@b.co", subject: "s", text: "t" })).rejects.toThrow(/Connect Gmail/); await connect(ASHA);
    await expect(sendNow(ASHA, { to: "", subject: "s", text: "t" })).rejects.toThrow(); await expect(sendNow(ASHA, { to: "a@b.co\r\nBcc: x@y.z", subject: "s", text: "t" })).rejects.toThrow();
    _setDeliverForTesting(async () => { throw new MailError("This server could not reach Gmail to send, so nothing was sent."); }); await expect(sendNow(ASHA, { to: "a@b.co", subject: "s", text: "t" })).rejects.toThrow(/could not reach Gmail/);
    expect(sent).toEqual([]); expect(approvalRepo.list(ASHA).filter(a => a.status === "pending" || a.status === "approved")).toEqual([]);
    _setDeliverForTesting(async m => { sent.push({ from: m.from, to: m.to, raw: "" }); }); await sendNow(ASHA, { to: "a@b.co", subject: "s", text: "t" }); expect(sent).toHaveLength(1); // a failed one can be tried again
  });
  it("only the route a person presses reaches it: no tool, no daily run", () => {
    const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? (/__tests__|node_modules/.test(f.name) ? [] : files(path.join(d, f.name))) : [path.join(d, f.name)])), use = (re: RegExp) => ["app", "lib", "mcp", "extension", "scripts"].flatMap(files).filter(f => /\.(ts|tsx|js|mjs)$/.test(f) && re.test(fs.readFileSync(f, "utf-8"))).sort();
    expect(use(/from "[^"]*\/gmail-send"/)).toEqual(["app/api/mail/send/route.ts"]); expect(use(/from "[^"]*\/gmail-deliver"/)).toEqual(["lib/server/services/send-service.ts"]); expect(use(/from "nodemailer"/)).toEqual(["lib/server/services/gmail-deliver.ts"]);
    expect(use(/gmail_send/).filter(f => f.startsWith("mcp") || f.startsWith("extension"))).toEqual([]);
  });
});

describe("accounts", () => {
  it("guessing a password is slowed, for that person from that place, and others are not locked out", async () => {
    const go = (email: string, password: string, ip: string) => login(req({ email, password }, { "x-real-ip": ip })).then(r => r.status);
    for (let i = 0; i < 8; i++) expect(await go(ASHA, "wrong-one", "1.1.1.1")).toBe(401);
    expect(await go(ASHA, "password-1", "1.1.1.1")).toBe(429); expect(await go(MIRA, "password-1", "1.1.1.1")).toBe(200); expect(await go(ASHA, "password-1", "2.2.2.2")).toBe(200);
    failedTry(["k"], 0); expect(tooManyTries([["k", 1]], 1000)).toBeGreaterThan(0); expect(tooManyTries([["k", 1]], 16 * 60_000)).toBe(0);
  });
  it("a caller cannot pick their own address, and a signed-in person counts as themselves", async () => { expect(addressOf(req({}, { "x-forwarded-for": "9.9.9.9, 3.3.3.3" }))).toBe("3.3.3.3"); who.email = ASHA; expect(await whoIsAsking(req({}))).toBe(ASHA); });
  it("a password link works once, for two days, never for the owner, and signs every device out", async () => {
    expect(createReset(OWNER)).toBeNull(); expect(createReset("nobody@x.y")).toBeNull(); const s = createSession(ASHA), t = createReset(ASHA)!; expect(JSON.stringify(getDb().prepare("SELECT * FROM singletons").all())).not.toContain(t);
    expect(await useReset(t, "new-password", new Date(Date.now() + 49 * 3_600_000))).toBeNull(); expect(await useReset("x".repeat(43), "new-password")).toBeNull(); expect(await useReset(t, "new-password")).toBe(ASHA); expect(await useReset(t, "other-password")).toBeNull();
    expect(validateSession(s)).toBeNull(); expect(await verifyCredentials(ASHA, "new-password")).toBeTruthy(); expect(await verifyCredentials(MIRA, "password-1")).toBeTruthy();
    const here = createSession(ASHA), there = createSession(ASHA); await changePassword(ASHA, "third-password", here); expect(validateSession(here)).toBeTruthy(); expect(validateSession(there)).toBeNull();
  });
  it("what everyone spends and who they are is the owner's to see; others get nothing", async () => {
    who.email = ASHA; expect((await people()).status).toBe(403); expect((await makeLink(req({ email: MIRA }))).status).toBe(403); expect((await push(req({}))).status).toBe(403); expect(await (await gateway()).json()).toMatchObject({ caps: {}, spend: {}, recentCalls: {} });
    who.email = OWNER; who.isAdmin = true; const d = await (await people()).json(); expect(d.people.map((p: { email: string }) => p.email)).toEqual([ASHA, MIRA]); expect(Object.keys(peopleOverview()[0]).sort()).toEqual(["aiMonthUsd", "email", "joined", "lastSeen", "ready"]);
  });
});

describe("backups", () => {
  it("a whole, checked copy without sign-ins, two weeks kept", async () => {
    createSession(ASHA); createReset(MIRA); for (let i = 1; i <= KEEP_BACKUPS + 2; i++) await makeBackup(new Date(Date.UTC(2026, 11, i)));
    const b = listBackups(); expect(b).toHaveLength(KEEP_BACKUPS); expect(b[0].file).toContain("2026-12-16"); expect(fs.statSync(b[0].file).mode & 0o077).toBe(0); expect(fs.readdirSync(backupDir()).filter(f => !f.endsWith(".db"))).toEqual([]);
    const c = new Database(b[0].file, { readonly: true }); expect((c.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n).toBe(3); expect((c.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n).toBe(0); expect(c.prepare("SELECT * FROM singletons WHERE key = 'password_reset'").all()).toEqual([]); c.close(); expect((getDb().prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n).toBe(1);
  });
});
