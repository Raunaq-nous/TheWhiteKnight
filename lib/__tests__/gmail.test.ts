import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
import { simpleParser } from "mailparser";
import { gmailLink, splitDraft, validAddress } from "../mail-message";
import { _resetDbForTesting, getDb } from "../server/db";
import { createOrResetAdmin, createUser, deleteAccount } from "../server/auth";
import { applicationRepo, profileRepo, settingsRepo } from "../server/repositories";
import { buildMessage, connectGmail, disconnectGmail, gmailStatus, mailLog, NEW_PEOPLE_A_DAY, prepareMail, type Mailbox } from "../server/services/gmail-service";
import { executeSend } from "../server/services/send-service";
import { designer } from "./people-personas";
import type { Application } from "../store";

describe("the message", () => {
  it("takes the subject off the draft", () => {
    expect(splitDraft("Subject: Loan calls after 7pm\n\nHi Ana,\nOne thing.")).toEqual({ subject: "Loan calls after 7pm", text: "Hi Ana,\nOne thing." }); expect(splitDraft("\n**Subject:** Calls\n\nHi")).toEqual({ subject: "Calls", text: "Hi" });
    expect(splitDraft("Hi there", "Given")).toEqual({ subject: "Given", text: "Hi there" }); expect(splitDraft("Hi. Subject: not this").subject).toBe("");
  });
  it("opens in Gmail exactly as written, or not at all", () => {
    const u = new URL(gmailLink({ to: "a@b.co", subject: "50% & more?", text: "Line 1\nLine 2 + três #1" }, "me@gmail.com")!); expect(u.origin).toBe("https://mail.google.com");
    expect([u.searchParams.get("to"), u.searchParams.get("su"), u.searchParams.get("body"), u.searchParams.get("authuser")]).toEqual(["a@b.co", "50% & more?", "Line 1\nLine 2 + três #1", "me@gmail.com"]); expect(gmailLink({ to: "", subject: "s", text: "x".repeat(9000) })).toBeNull();
  });
  it("addresses", () => { expect(validAddress("ana.b+x@acme.co.uk")).toBe(true); for (const b of ["a@b", "a b@c.de", "a@b.co, c@d.co", "a@b.co\r\nBcc: x@y.zz", "<a@b.co>"]) expect(validAddress(b)).toBe(false); });
  it("is a real email, attachment and accents included, and a subject cannot add a header", async () => {
    const pdf = Buffer.from("%PDF-1.4 " + "x".repeat(500)), text = "Olá Ana,\n\n₹50 lakh.\n.\nBye";
    const m = await simpleParser(buildMessage({ from: "me@gmail.com", to: "a@b.co", subject: "Três ideias for the very long subject line that wraps over ₹ lines\r\nBcc: evil@x.yz", text, file: { name: "José-\"Sen\"\r\n.pdf", pdf } }));
    expect(m.subject).toBe("Três ideias for the very long subject line that wraps over ₹ lines Bcc: evil@x.yz"); expect(m.bcc).toBeUndefined(); expect(m.text!.trim()).toBe(text); expect(m.attachments).toHaveLength(1); expect(m.attachments[0].content.equals(pdf)).toBe(true); expect(m.attachments[0].contentType).toBe("application/pdf");
    expect((await simpleParser(buildMessage({ from: "me@gmail.com", to: "", subject: "Hi", text: "x" }))).to).toBeUndefined();
  });
});

const OWNER = "owner@example.com", MIRA = "mira@example.org", PASS = "abcd efgh ijkl mnop", NOW = new Date("2026-12-25T10:00:00Z");
let dir: string, saved: { path: string; raw: Buffer; flags: string[] }[];
const box = (x: Partial<Mailbox> = {}) => vi.fn((): Mailbox => ({ connect: async () => {}, list: async () => [{ path: "INBOX" }, { path: "[Gmail]/Entwürfe", specialUse: "\\Drafts" }], append: async (p, raw, flags) => { saved.push({ path: p, raw, flags }); return { uid: 1 }; }, logout: async () => {}, ...x }));
const msg = (x: object = {}) => ({ to: "ana@acme.co", subject: "Loan calls", text: "Hi Ana,", appId: "a1", how: "draft" as const, ...x });
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "gm-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; _resetDbForTesting(); saved = [];
  await createOrResetAdmin(OWNER, "password-1"); await createUser(MIRA, "password-1"); profileRepo.save(OWNER, { ...designer(), stage: undefined });
  applicationRepo.save(OWNER, { id: "a1", slug: "acme", company: "Acme", role: "Lead", status: "sourced", score: 8, bucket: "b", emailEvents: [], createdAt: "", updatedAt: "" } as unknown as Application);
});
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });

describe("connecting", () => {
  it("checks with Gmail first, and the password is never readable from the database or the status", async () => {
    await connectGmail(OWNER, " Me@Gmail.com ", PASS, box()); expect(gmailStatus(OWNER)).toEqual({ connected: true, address: "me@gmail.com" }); expect(gmailStatus(MIRA).connected).toBe(false);
    expect(JSON.stringify(getDb().prepare("SELECT data FROM singletons").all())).not.toMatch(/abcdefgh|abcd efgh/); expect(fs.statSync(path.join(dir, ".mail-key")).mode & 0o077).toBe(0);
    disconnectGmail(OWNER); expect(gmailStatus(OWNER).connected).toBe(false);
  });
  it("says what is wrong in plain words and keeps nothing", async () => {
    await expect(connectGmail(OWNER, "me@gmail.com", "my usual password 1", box())).rejects.toThrow(/16 letters/); await expect(connectGmail(OWNER, "me", PASS, box())).rejects.toThrow(/not an email/);
    await expect(connectGmail(OWNER, "me@gmail.com", PASS, box({ connect: async () => { throw Object.assign(new Error("x abcdefghijklmnop"), { authenticationFailed: true }); } }))).rejects.toThrow(/did not accept/);
    await expect(connectGmail(OWNER, "me@gmail.com", PASS, box({ list: async () => [{ path: "INBOX" }] }))).rejects.toThrow(/Show in IMAP/); expect(gmailStatus(OWNER).connected).toBe(false);
  });
  it("goes when the account is deleted, and is in no export", async () => {
    await connectGmail(MIRA, "m@gmail.com", PASS, box()); deleteAccount(MIRA); expect(gmailStatus(MIRA).connected).toBe(false);
    for (const f of ["app/api/data/export/route.ts", "app/api/data/bootstrap/route.ts"]) expect(fs.readFileSync(path.join(__dirname, "../..", f), "utf-8")).not.toMatch(/gmail/i);
  });
});

describe("one message", () => {
  beforeEach(async () => { await connectGmail(OWNER, "me@gmail.com", PASS, box()); });
  it("lands in the drafts folder, whatever language it is named in, once", async () => {
    const r = await prepareMail(OWNER, msg(), { now: NOW, open: box() }); expect(r).toMatchObject({ how: "draft", lastWrote: null }); expect(saved).toHaveLength(1); expect(saved[0]).toMatchObject({ path: "[Gmail]/Entwürfe", flags: ["\\Draft", "\\Seen"] });
    expect((await simpleParser(saved[0].raw)).subject).toBe("Loan calls"); expect(await prepareMail(OWNER, msg(), { now: NOW, open: box() })).toMatchObject({ already: true }); expect(saved).toHaveLength(1);
    expect(applicationRepo.getById(OWNER, "a1")).toMatchObject({ status: "sourced", emailEvents: [{ channel: "gmail", status: "draft", to: "ana@acme.co" }] });
    expect((await prepareMail(OWNER, msg({ text: "Hi again" }), { now: NOW, open: box() })).lastWrote).toBe(NOW.toISOString());
  });
  it("attaches the checked resume, or says why not and saves nothing", async () => {
    await expect(prepareMail(OWNER, msg({ resume: true }), { now: NOW, open: box() })).rejects.toThrow(/no resume/); applicationRepo.update(OWNER, "a1", { resumeContent: {} as never, resumeArchetype: "general" });
    await expect(prepareMail(OWNER, msg({ resume: true }), { now: NOW, open: box(), exporter: (async () => ({ ok: false, body: { error: "three pages" } })) as never })).rejects.toThrow(/three pages/); expect(saved).toHaveLength(0);
    await prepareMail(OWNER, msg({ resume: true }), { now: NOW, open: box(), exporter: (async () => ({ ok: true, pdfBuffer: Buffer.from("%PDF-ok") })) as never }); expect((await simpleParser(saved[0].raw)).attachments[0].content.toString()).toBe("%PDF-ok");
  });
  it("stops at ten new people a day, but earlier contacts and the next day are fine", async () => {
    for (let i = 0; i < NEW_PEOPLE_A_DAY; i++) await prepareMail(OWNER, msg({ to: `p${i}@acme.co`, how: "opened" }), { now: NOW });
    await expect(prepareMail(OWNER, msg({ to: "new@acme.co", how: "opened" }), { now: NOW })).rejects.toThrow(/10 new people/); await prepareMail(OWNER, msg({ to: "P1@acme.co", text: "More", how: "opened" }), { now: NOW });
    await prepareMail(OWNER, msg({ to: "new@acme.co", how: "opened" }), { now: new Date(NOW.getTime() + 86_400_000) }); expect(mailLog(MIRA)).toEqual([]);
  });
  it("a failed save is not written down as done", async () => {
    await expect(prepareMail(OWNER, msg(), { now: NOW, open: box({ append: async () => false }) })).rejects.toThrow(/did not take/); await expect(prepareMail(OWNER, msg(), { now: NOW, open: box({ connect: async () => { throw new Error("down"); } }) })).rejects.toThrow(/could not be reached/); expect(mailLog(OWNER)).toEqual([]);
  });
  it("refuses an empty message, no subject, two addresses, and a draft without a connection; opening needs none", async () => {
    for (const [x, e] of [[{ text: " " }, /empty/], [{ subject: "" }, /subject/], [{ to: "a@b.co,c@d.co" }, /not right/]] as const) await expect(prepareMail(OWNER, msg(x), { open: box() })).rejects.toThrow(e);
    await expect(prepareMail(MIRA, msg({ appId: undefined }), { open: box() })).rejects.toThrow(/Connect Gmail/); expect((await prepareMail(MIRA, msg({ appId: undefined, how: "opened" }))).link).toMatch(/^https:\/\/mail\.google\.com/);
  });
  it("a connection that cannot be opened says so", async () => { fs.writeFileSync(path.join(dir, ".mail-key"), "00".repeat(32)); await expect(prepareMail(OWNER, msg(), { open: box() })).rejects.toThrow(/Connect it again/); });
});

it("an approved email needs a way out: a sending service or Gmail, never silence", async () => {
  await expect(executeSend(OWNER, "a1", "email", { to: "a@b.co", subject: "s", html: "<p>x</p>", text: "x" })).rejects.toThrow(/not configured/); expect(settingsRepo.getIntegrationSettings(OWNER).resendApiKey).toBeFalsy();
});
it("the Gmail part can add a draft and nothing else", () => {
  const code = fs.readFileSync(path.join(__dirname, "../server/services/gmail-service.ts"), "utf-8").split("\n").filter(l => !l.trim().startsWith("//")).join("\n");
  expect(code).not.toMatch(/smtp|nodemailer|\.fetch\(|\.search\(|getMailboxLock|messageDelete|messageMove|messageFlags/i); expect(code).toContain('host: "imap.gmail.com"');
  expect(fs.readFileSync(path.join(__dirname, "../../mcp/server.ts"), "utf-8")).not.toMatch(/gmail-service|prepareMail/);
});
