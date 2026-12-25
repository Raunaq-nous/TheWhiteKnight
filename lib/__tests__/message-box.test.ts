import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
const { chat, me } = vi.hoisted(() => ({ chat: vi.fn(), me: { email: "mira@example.org" as string | null } }));
vi.mock("../ai-client", async o => ({ ...(await o<object>()), chat }));
vi.mock("../session", async o => ({ ...(await o<object>()), getSession: async () => (me.email ? { email: me.email, isAdmin: false } : null) }));
import { NextRequest } from "next/server";
import { gmailAppLink, joinDraft, mailtoLink, openerFor, splitDraft } from "../mail-message";
import { _resetDbForTesting } from "../server/db";
import { createOrResetAdmin, createUser } from "../server/auth";
import { profileRepo } from "../server/repositories";
import { gmailStatus, mailFrom, prepareMail, setMailFrom } from "../server/services/gmail-service";
import { refineDraft } from "../server/services/refine-service";
import { POST } from "../../app/api/refine/route";
import { designer } from "./people-personas";

const m = { to: "ravi+jobs@acme.io", subject: "Pilots & brand: 50% faster?", text: "Hello Ravi,\n\nI led a team & shipped.\n\nMira" };
const PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 8) Mobile", IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";

describe("one press opens the message filled in", () => {
  it("on a computer: Gmail, from the person's own address, with to, subject and words", () => {
    const o = openerFor(m, { ua: MAC }, "mira@gmail.com")!, q = new URL(o.url).searchParams; expect(o.how).toBe("tab"); expect([q.get("authuser"), q.get("to"), q.get("su"), q.get("body")]).toEqual(["mira@gmail.com", m.to, m.subject, m.text]);
  });
  it("on an Android phone: the mail app, because Gmail's web address drops the message there", () => {
    const o = openerFor(m, { ua: PHONE }, "mira@gmail.com")!; expect(o.how).toBe("app"); const u = new URL(o.url); expect(u.protocol).toBe("mailto:"); expect(decodeURIComponent(u.pathname)).toBe(m.to); expect(u.searchParams.get("subject")).toBe(m.subject); expect(u.searchParams.get("body")!.replace(/\r\n/g, "\n")).toBe(m.text); expect(o.url).not.toMatch(/\+j|&brand/);
  });
  it("on an iPhone or iPad: the Gmail app", () => { for (const d of [{ ua: IPHONE }, { ua: MAC, touchMac: true }]) expect(openerFor(m, d)!.url).toBe(gmailAppLink(m)); expect(gmailAppLink(m)).toMatch(/^googlegmail:\/\/\/co\?to=ravi%2Bjobs%40acme\.io&subject=Pilots%20%26%20brand/); });
  it("an address cannot add a second person or a copy", () => { expect(mailtoLink({ ...m, to: "a@b.co?bcc=x@y.z&cc=q" })).not.toMatch(/\?bcc=|&cc=/); });
  it("a draft and its parts are the same thing", () => { expect(splitDraft(joinDraft("Hi there", "Line\n\nTwo"))).toEqual({ subject: "Hi there", text: "Line\n\nTwo" }); expect(joinDraft("", "x")).toBe("x"); });
});

let dir: string;
beforeEach(async () => { me.email = "mira@example.org"; dir = fs.mkdtempSync(path.join(os.tmpdir(), "msg-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = "owner@example.com"; _resetDbForTesting(); await createOrResetAdmin("owner@example.com", "password-1"); await createUser("mira@example.org", "password-1"); profileRepo.save("mira@example.org", { ...designer(), email: "mira.sen@gmail.com" }); chat.mockReset(); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });

describe("who it is from", () => {
  it("the profile's address, or the one they chose; never another person's", async () => {
    expect(gmailStatus("mira@example.org").connected).toBe(false); expect(mailFrom("mira@example.org")).toBe("mira.sen@gmail.com"); setMailFrom("mira@example.org", " Studio@Mira.design "); expect(mailFrom("mira@example.org")).toBe("studio@mira.design"); expect(() => setMailFrom("mira@example.org", "nope")).toThrow(); expect(mailFrom("owner@example.com")).toBe("owner@example.com");
    const r = await prepareMail("mira@example.org", { ...m, how: "opened" }); expect(r.message).toEqual(m); expect(new URL(r.link!).searchParams.get("authuser")).toBe("studio@mira.design");
  });
});

describe("what should change?", () => {
  const go = (x: object = {}) => refineDraft("mira@example.org", { kind: "email", text: "Subject: Hello\n\nI led a team of six.", instruction: "Shorter, and say I ran 12 pilots", ...x });
  it("changes only as asked, uses what they typed, and flags what nobody said", async () => {
    chat.mockResolvedValue("Subject: Hello\n\nI ran 12 pilots — and won 47 awards.\n\n[NOTE: No award figure was given.]"); const r = await go();
    expect(r.text).not.toContain("—"); expect(r.text).not.toContain("NOTE"); expect(r.note).toBe("No award figure was given."); expect(r.toCheck.join()).toMatch(/47/); expect(r.toCheck.join()).not.toMatch(/\b12\b/); expect(chat.mock.calls[0][0][0].content).toContain("say I ran 12 pilots");
  });
  it("a message to an outsider never gains the current employer", async () => {
    const now = designer().experience.find(e => e.current || /present/i.test(e.tenure))!; chat.mockResolvedValue(`Subject: Hi\n\nAt ${now.company} I lead design.`); expect((await go()).toCheck.join()).toContain(now.company); expect(chat.mock.calls[0][0][0].content).not.toContain(now.bullets.split("\n")[0]); expect((await go({ kind: "letter" })).toCheck.join()).not.toMatch(/current employer/);
  });
  it("needs something to change, a request and a person", async () => {
    await expect(go({ instruction: " " })).rejects.toThrow(/what should change/i); await expect(go({ text: "" })).rejects.toThrow(/nothing to change/i); const post = () => POST(new NextRequest("http://x/api/refine", { method: "POST", body: JSON.stringify({ kind: "email", text: "a", instruction: "b" }) })); chat.mockResolvedValue("  "); expect((await post()).status).toBe(502); me.email = null; expect((await post()).status).toBe(401);
  });
});
