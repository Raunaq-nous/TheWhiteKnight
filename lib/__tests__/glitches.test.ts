// Bugs found by breaking the app on purpose (26 December 2026). Each stays fixed.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
const { who } = vi.hoisted(() => ({ who: { email: "", isAdmin: false } }));
vi.mock("../session", () => ({ COOKIE_NAME: "careeros_session", getSession: async () => (who.email ? { ...who } : null) }));
import { NextRequest } from "next/server";
import { flagsFor, splitPrivate, stillApplies } from "../draft-flags";
import { withAddress, withPerson } from "../people-set";
import { deadlineOf, tooOld } from "../job-age";
import { plainErrorMessage } from "../net-error";
import { _resetDbForTesting, getDb } from "../server/db";
import { createInvite, createOrResetAdmin, createUser, deleteAccount, registerWithInvite } from "../server/auth";
import { activePass, grantPass, passesOf, planOf, setGuest, setPlansOn } from "../server/billing/passes";
import { aiLeft, assertAiAllowance, isOwner, limitsOf, runAs } from "../server/usage";
import { PLANS } from "../plans";
import { applicationRepo, notificationRepo, profileRepo } from "../server/repositories";
import { setUserSingleton, getUserSingleton } from "../server/user-singletons";
import { GET as exportAll } from "../../app/api/data/export/route";
import { POST as importAll } from "../../app/api/data/import/route";
import { student } from "./people-personas";
import type { Application } from "../store";

const OWNER = "owner@example.com", G = "guest@example.org", P = "payer@example.org", DAY = 86_400_000, T0 = new Date("2027-01-01T00:00:00Z"), on = (d: number) => new Date(T0.getTime() + d * DAY); let dir: string;
const job = (id: string, x: object = {}) => ({ id, slug: `s-${id}`, company: "Acme", role: "Lead", status: "sourced", score: 7, bucket: "b", jdRaw: "", capturedAt: "2026-10-01", createdAt: "2026-10-01", ...x }) as unknown as Application;
const spend = (e: string, usd: number, at: Date) => getDb().prepare("INSERT INTO ai_calls (at, task, provider, model_requested, model_served, cost_usd, user_email) VALUES (?,'t','openrouter','m','m',?,?)").run(at.toISOString(), usd, e);
beforeEach(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "glitch-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; _resetDbForTesting(); await createOrResetAdmin(OWNER, "password-1"); createInvite("HAND0001", "plus"); await registerWithInvite(G, "password-1", "HAND0001"); await createUser(P, "password-1"); setPlansOn(true); who.email = P; who.isAdmin = false; });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });

describe("warnings on a draft", () => {
  it("go when their words go, come back when the text does, and stay when it cannot be told", () => {
    const a = "I built the tool. We grew 77 stores at Acme.", tool = 'It says the tool exists, and it does not yet: "I built the tool."', num = "The figure 77 is not in your profile", emp = "It names your current employer, Acme: leave that out", vague = '"led every launch": nothing in your profile supports this';
    expect(flagsFor([tool, num, emp, vague], a, a)).toHaveLength(4); expect(flagsFor([tool, num, emp, vague], "I built the tool.", a)).toEqual([tool, vague]); expect(flagsFor([tool, num, emp], "I would build it.", a)).toEqual([]); expect(stillApplies("Put in the name of the person instead of [First Name]", "Hi Ana", "Hi [First Name]")).toBe(false); expect(stillApplies("It does not end by asking for a problem to work on.", "x\n\nIs there one problem you would love solved?", "x")).toBe(false);
  });
  it("the founder pitch's private notes are cut off, however they are written", () => {
    for (const mark of ["---\nBEFORE YOU SEND THIS (for Mira only)\nDay 1: build", "\n**Before you send this (for Mira only)**\nDay 1: build", "## BEFORE YOU SEND THIS\nDay 1: build"]) { const r = splitPrivate(`THE FINDING\n\nWhat I ask: a call?\n\n${mark}`); expect(r.message).toBe("THE FINDING\n\nWhat I ask: a call?"); expect(r.notes).toContain("Day 1"); expect(r.notes).not.toMatch(/before you send/i); }
    expect(splitPrivate("Hello\n\nBye")).toEqual({ message: "Hello\n\nBye", notes: "" });
  });
  it("someone added by hand goes first, once, and their address can be corrected", () => { const a = withPerson(null, { name: "Ana", company: "Acme" }, "hiring"), b = withPerson(a, { name: "Bo", company: "Acme" }, "hiring"); expect([b.hiringManager!.name, b.otherManagers.map(p => p.name)]).toEqual(["Bo", ["Ana"]]); const c = withPerson(b, { name: "ana", company: "Acme" }, "referral"); expect([c.otherManagers, c.referrals.map(p => p.name)]).toEqual([[], ["ana"]]); expect(withAddress(c, "Bo", "bo@x.co").hiringManager!.email).toBe("bo@x.co"); });
  it("an AI fault is said in plain words", () => { for (const m of ['OpenRouter error 503: {"error":{}}', "OpenRouter error 502 (empty_content): m returned no content", "Unexpected token 'S', \"Sorry\" is not valid JSON", "Unexpected end of JSON input", "Unterminated string in JSON at position 5"]) expect(plainErrorMessage(new Error(m)), m).toMatch(/^The AI/); expect(plainErrorMessage(new Error("Add your profile first"))).toBe("Add your profile first"); });
});

describe("dates in postings", () => {
  it("as they are written in India and elsewhere, the latest when extended, and kept when unreadable", () => {
    for (const [t, d] of [["Last date: 15/03/2027", "2027-03-15"], ["Closing Date\n31-Jan-2027", "2027-01-31"], ["Apply by Jan. 31, 2027", "2027-01-31"], ["Applications are due January 31, 2027", "2027-01-31"], ["Deadline extended from 15 November 2026 to 31 January 2027", "2027-01-31"], ["Last date 05/02/2027", "2027-05-02"], ["Apply before 3rd of March 2027", "2027-03-03"], ["Applications must be received by 2 Feb 2027", "2027-02-02"]] as const) expect(deadlineOf({ jdRaw: t }), t).toBe(d);
    const now = new Date("2026-12-26T10:00:00Z"); expect(tooOld(job("a", { jdRaw: "Last date to apply: 31st of the 1st, 27" }), now)).toBeNull(); expect(tooOld(job("a", { jdRaw: "You keep deadlines and like order." }), now)).toMatch(/no date/); expect(tooOld(job("a", { emailEvents: [{ status: "sent" }] }), now)).toBeNull();
  });
});

describe("plans", () => {
  it("a guest who pays gets the paid days first, and keeps them when free access stops", () => {
    planOf(G, T0); grantPass(G, "plus", "paid", "o1", on(1)); expect(activePass(G, on(1.1))).toMatchObject({ source: "paid" }); setGuest(G, false, on(2)); expect(planOf(G, on(2.1))).toMatchObject({ plan: { id: "plus" }, guest: false }); expect(planOf(G, on(29)).plan.id).toBe("plus"); expect(planOf(G, on(32)).plan.id).toBe("free"); setGuest(G, true, on(33)); expect(planOf(G, on(33)).guest).toBe(true);
  });
  it("asking many times never piles up free months", () => { grantPass(G, "plus", "paid", "o1", T0); setGuest(G, false, on(1)); setGuest(G, true, on(1)); for (let i = 0; i < 6; i++) planOf(G, on(1 + i / 10)); expect(passesOf(G)).toHaveLength(1); planOf(G, on(31)); planOf(G, on(31)); expect(passesOf(G)).toHaveLength(2); expect(limitsOf(G, on(31)).since <= on(31).toISOString()).toBe(true); });
  it("a used-up plan bought again works at once; one with something left is added to", () => { grantPass(P, "plus", "paid", "a", T0); spend(P, PLANS.plus.aiUsd, on(3)); expect(aiLeft(P, on(8))).toBe(0); grantPass(P, "plus", "paid", "b", on(8)); expect(aiLeft(P, on(8.1))).toBeGreaterThan(0); expect(planOf(P, on(9)).until).toBe(on(38).toISOString()); grantPass(P, "plus", "paid", "c", on(9)); expect(planOf(P, on(9)).until).toBe(on(68).toISOString()); });
  it("a plan paused by a better one comes back with what was already used", () => { grantPass(P, "plus", "paid", "a", T0); spend(P, 2, on(2)); grantPass(P, "pro", "paid", "b", on(8)); const later = on(39); expect(planOf(P, later).plan.id).toBe("plus"); expect(limitsOf(P, later).used).toBeCloseTo(2); });
  it("a refund leaves no gap before days already paid for", () => { grantPass(P, "plus", "paid", "a", T0); grantPass(P, "plus", "paid", "b", on(1)); setGuest(P, false, on(2)); expect(planOf(P, on(2)).until).toBe(on(60).toISOString()); });
});

describe("an account deleted while work runs for it", () => {
  it("is nobody's owner, spends nothing more and leaves nothing behind", async () => {
    await runAs(P, async () => { deleteAccount(P); setUserSingleton(P, "daily_run", { left: 1 }); expect(isOwner(P)).toBe(false); expect(aiLeft(P)).toBe(0); await expect(assertAiAllowance()).rejects.toThrow(/no longer exists/); }); expect(getUserSingleton(P, "daily_run")).toBeNull(); expect(isOwner(OWNER)).toBe(true); await createUser(P, "password-1"); expect(aiLeft(P)).toBe(0); expect(isOwner(P)).toBe(false);
  });
});

describe("a copy of an account", () => {
  const put = async (data: unknown, mode = "replace") => { const r = await importAll(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ data, mode }) })); return { status: r.status, d: await r.json() }; };
  it("a wrong or damaged file changes nothing", async () => { applicationRepo.save(P, job("a")); for (const f of [{}, { hello: 1 }, { applications: "x" }, { applications: [job("b"), { id: "c" }] }, { applications: [job("b")], contacts: [{}] }]) { const r = await put(f); expect(r.status, JSON.stringify(f).slice(0, 40)).toBe(400); expect(r.d.error).toMatch(/Nothing was changed/); } expect(applicationRepo.list(P).map(a => a.id)).toEqual(["a"]); });
  it("goes out and comes back whole in another account, without allowances or sign-ins", async () => {
    profileRepo.save(P, student()); applicationRepo.save(P, job("a")); setUserSingleton(P, "career_plan", { confirmed: true, paths: [] }); setUserSingleton(P, "saved_answers", { a: 1 }); setUserSingleton(P, "search_usage", { used: 1 }); getDb().prepare("INSERT INTO removed_jobs VALUES (?,?,?,?,?)").run(P, "old", "w", "2026-12-01", JSON.stringify(job("old"))); notificationRepo.add(P, { type: "info", title: "t", body: "b" } as never);
    const copy = await (await exportAll()).json(); expect(JSON.stringify(copy)).not.toMatch(/search_usage|gmail_account|password/); who.email = G; for (let i = 0; i < 2; i++) expect((await put({ ...copy, more: { ...copy.more, kept: { ...copy.more.kept, search_usage: { used: -99 }, gmail_account: { x: 1 } } } })).status).toBe(200);
    expect(getUserSingleton(G, "career_plan")).toEqual({ confirmed: true, paths: [] }); expect(getUserSingleton(G, "saved_answers")).toEqual({ a: 1 }); expect(getUserSingleton(G, "search_usage")).toBeNull(); expect(getUserSingleton(G, "gmail_account")).toBeNull(); expect(getDb().prepare("SELECT id FROM removed_jobs WHERE user_email = ?").all(G)).toEqual([{ id: "old" }]); expect(notificationRepo.list(G)).toHaveLength(1);
  });
});
