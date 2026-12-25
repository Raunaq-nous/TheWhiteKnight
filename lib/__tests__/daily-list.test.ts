import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
import { limitFor, STATED_LIMITS } from "../company-limits";
import { cleanDaily, defaultDaily, pickBest, type Scored } from "../daily-list";
import { _resetDbForTesting, getDb } from "../server/db";
import { createOrResetAdmin, createUser } from "../server/auth";
import { applicationRepo, notificationRepo, profileRepo, settingsRepo } from "../server/repositories";
import { setUserSingleton } from "../server/user-singletons";
import { dailyBudget, getDailySettings, lastRun, runDailyList, saveDailySettings, scoreLedger, type DailyDeps } from "../server/services/daily-list-service";
import { AI_SCAN_PARAMS } from "../server/services/automation-service";
import { matchAiRole } from "../ai-roles";
import { AllowanceError } from "../server/usage";
import { designer, student } from "./people-personas";
import type { Application } from "../store";

const NOW = new Date("2026-12-26T01:17:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const app = (x: Partial<Application>): Application => ({ id: Math.random().toString(36), slug: Math.random().toString(36), company: "Acme", role: "r", status: "applied", score: 5, bucket: "b", sourceUrl: "https://a/" + Math.random(), capturedAt: "2026-12-01", createdAt: daysAgo(1), updatedAt: daysAgo(1), ...x }) as Application;
const scored = (company: string, score: number, x: Partial<Scored> = {}): Scored => ({ url: `https://j/${company}/${score}/${x.title ?? ""}`, company, title: "Role", at: daysAgo(0), score, recommendation: "apply", label: "Apply", fit: 90, why: "w", gaps: [], ...x });

describe("company limits", () => {
  it("counts what was really sent, in the company's own window", () => {
    const apps = [app({ company: "OpenAI", appliedAt: daysAgo(10) }), app({ company: "OpenAI", appliedAt: daysAgo(200) }), app({ company: "OpenAI", status: "rejected", updatedAt: daysAgo(3) }), app({ company: "OpenAI", status: "sourced" })];
    expect(limitFor("OpenAI", apps, NOW)).toMatchObject({ used: 1, max: 5, left: 4, nextOn: null });
    const full = [40, 30, 20].map(d => app({ company: "Google", appliedAt: daysAgo(d - 15) }));
    expect(limitFor("Google", full, NOW)).toMatchObject({ used: 3, left: 0, nextOn: "2026-12-31" });
    for (const l of STATED_LIMITS) expect(l.source).toMatch(/^https:/);
    expect(limitFor("Acme", [], NOW)).toMatchObject({ max: 3, days: 30, stated: null });
  });
});

describe("choosing the few", () => {
  it("takes the best, two a company at most, and says why others wait", () => {
    const { picks, held } = pickBest([scored("A", 9), scored("A", 8.9), scored("A", 8.8), scored("B", 8), scored("C", 7), scored("D", 9.9, { recommendation: "review_manually" }), scored("E", 6)], [], 4, NOW);
    expect(picks.map(p => [p.company, p.score])).toEqual([["A", 9], ["A", 8.9], ["B", 8], ["C", 7]]);
    expect(held.map(h => h.because)).toEqual([expect.stringMatching(/two A jobs/), expect.stringMatching(/list is full/)]);
  });
  it("never goes over a company's limit, counting picks still waiting", () => {
    const sent = [1, 2, 3, 4].map(d => app({ company: "OpenAI", appliedAt: daysAgo(d) }));
    expect(pickBest([scored("OpenAI", 9), scored("OpenAI", 8)], sent, 5, NOW).picks).toHaveLength(1);
    const waiting = app({ company: "OpenAI", status: "sourced", dailyPick: { date: "2026-12-25" } as never });
    const r = pickBest([scored("OpenAI", 9)], [...sent, waiting], 5, NOW);
    expect(r.picks).toEqual([]); expect(r.held[0].because).toMatch(/already waiting/);
  });
  it("settings stay within bounds", () => {
    expect(cleanDaily({ score: 9999, picks: 3, outreach: 9 }, defaultDaily(true))).toEqual({ on: true, score: 200, picks: 3, outreach: 3 });
    expect(cleanDaily({ score: "" as never, picks: -4 }, defaultDaily(false))).toEqual({ on: true, score: 60, picks: 0, outreach: 0 });
  });
});

describe("the scheduled scan looks for the right work", () => {
  it("the owner's words are the AI roles, not a current job title", () => {
    expect(AI_SCAN_PARAMS.query).toMatch(/Deployment Strategist/); expect(AI_SCAN_PARAMS.query).not.toMatch(/project|leader|capital/i);
    expect(matchAiRole("Project Leader, Capital Projects", { aiCompany: false })).toBeNull();
  });
});

const OWNER = "owner@example.com", MIRA = "mira@example.org";
let dir: string;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "daily-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; delete process.env.DAILY_LIST_USD;
  _resetDbForTesting(); await createOrResetAdmin(OWNER, "password-1"); await createUser(MIRA, "password-1");
  profileRepo.save(OWNER, { ...designer(), stage: undefined }); settingsRepo.saveIntegrationSettings(OWNER, { exaApiKey: "k" });
});
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; delete process.env.DAILY_LIST_USD; fs.rmSync(dir, { recursive: true, force: true }); });

const role = (i: number, company = `Co${i}`, inPlace = true) => ({ url: `https://j/${i}`, title: `Deployment Strategist ${i}`, company, location: "Mumbai", source: "ashby" as const, label: "x", fit: 90, inPlace });
const setSearch = (email: string, roles: ReturnType<typeof role>[]) => setUserSingleton(email, "ai_role_search", { ranAt: NOW.toISOString(), roles, boards: [{ company: "x", board: "b", postings: 1000, matched: roles.length }], jd: Object.fromEntries(roles.map(r => [r.url, "A long job description. ".repeat(20)])) });
const out = (score: number, recommendation = "apply") => ({ totalScore: score, recommendation, recommendationLabel: "Apply", global: score / 2, bucket: "b", bucketName: "B", archetype: { primary: "x" }, parsed: null, legitimacy: { tier: "high_confidence", signals: [] }, scores: { cv_match: { score: 4, reasoning: "Led similar work.", gaps: ["No banking"] }, north_star: { score: 4, reasoning: "" }, comp: { score: 4, reasoning: "" }, culture: { score: 4, reasoning: "" }, red_flags: { score: 4, reasoning: "" } } }) as never;
const angle = { problem: "p", whyItMatters: "w", quote: "q", source: { title: "t", url: "https://s" }, tool: {}, bridge: "b", adapt: "a" };
const deps = (x: Partial<DailyDeps> = {}): DailyDeps => ({
  search: vi.fn(), text: vi.fn(async () => "jd ".repeat(100)), score: vi.fn(async (_e, _r, r) => out(9 - Number(r.url.split("/").pop()) / 10)),
  resume: vi.fn(async () => ({ data: { name: "n", contactLine: "", summary: "s", experience: [], skills: [], education: [] }, archetype: "general", evaluation: { verdict: "PASS" } }) as never),
  brief: vi.fn(async () => ({ angles: [angle], chosen: 0, madeAt: "", dropped: 0, notes: [], researched: true }) as never),
  people: vi.fn(async () => ({ hiringManager: { name: "Boss", title: "Head", company: "c", reasons: [], score: 1 }, otherManagers: [], referrals: [{ name: "Friend", company: "c", reasons: [], score: 1 }], notes: [], madeAt: "" }) as never),
  draft: vi.fn(async (i: { action: string }) => ({ text: `hello ${i.action}`, toCheck: ["check me"], evaluation: { verdict: "PASS" }, confidentiality: { ok: true, labels: [] } }) as never), ...x,
});

describe("a day", () => {
  it("a posting that cannot be read does not use up the day, and is shown to open by hand", async () => {
    setSearch(OWNER, Array.from({ length: 12 }, (_, i) => role(i))); saveDailySettings(OWNER, { score: 5, picks: 2, outreach: 0 });
    const d = deps(); let n = 0; d.text = vi.fn(async () => (n++ < 6 ? "" : "x".repeat(300))) as never;
    const r = (await runDailyList(OWNER, { now: NOW }, d))!; expect(r.scored).toBe(5); expect(r.unread).toHaveLength(6); expect(r.left).toBe(1); expect(r.picked).toBe(2); expect(r.closest).toBeDefined();
  });
  it("scores the local ones, saves the best few with drafts, and sends nothing", async () => {
    setSearch(OWNER, [...Array.from({ length: 8 }, (_, i) => role(i)), role(50, "Far", false)]);
    const d = deps(); const r = (await runDailyList(OWNER, { now: NOW }, d))!;
    expect(r).toMatchObject({ read: 1000, matching: 9, local: 9, scored: 9, worth: 9, picked: 5, stage: "done", left: 0 }); expect(r.held).toHaveLength(4); // a thin day also looks further away, last
    const apps = applicationRepo.list(OWNER).sort((a, b) => a.dailyPick!.rank - b.dailyPick!.rank);
    expect(apps.map(a => a.company)).toEqual(["Co0", "Co1", "Co2", "Co3", "Co4"]); expect(apps.every(a => a.status === "sourced" && !a.appliedAt && a.dailyPick!.resume === "ready" && a.resumeContent)).toBe(true);
    expect(apps[0].dailyPick!.drafts.map(x => [x.kind, x.to.name, x.toCheck[0]])).toEqual([["linkedin-dm", "Boss", "check me"], ["referral-dm", "Friend", "check me"]]);
    expect(apps[2].dailyPick!.drafts).toEqual([]); expect(d.brief).toHaveBeenCalledTimes(2);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM approvals").get() as { n: number }).n).toBe(0);
    expect(notificationRepo.list(OWNER)[0].title).toBe("5 jobs worth applying to today");
  });
  it("runs once a day, never pays twice for a score, and brings yesterday's held jobs back", async () => {
    setSearch(OWNER, Array.from({ length: 8 }, (_, i) => role(i)));
    await runDailyList(OWNER, { now: NOW }, deps()); expect(await runDailyList(OWNER, { now: NOW }, deps())).toBeNull();
    const d = deps(), next = new Date(NOW.getTime() + 86_400_000); setSearch(OWNER, [...Array.from({ length: 7 }, (_, i) => role(i)), role(9)]);
    const r = (await runDailyList(OWNER, { now: next }, d))!;
    expect(r).toMatchObject({ scored: 1, alreadyScored: 2, picked: 3 }); // 7 is no longer listed, so it is not offered
    expect(applicationRepo.list(OWNER).some(a => a.company === "Co7")).toBe(false);
  });
  it("stops at the budget and keeps what it has", async () => {
    process.env.DAILY_LIST_USD = "0.05"; saveDailySettings(OWNER, { outreach: 0 });
    getDb().prepare("INSERT INTO ai_calls (at, task, provider, model_requested, model_served, cost_usd, user_email) VALUES (?,'t','openrouter','m','m',0.04,?)").run(NOW.toISOString(), OWNER);
    setSearch(OWNER, [role(1), role(2)]);
    const r = (await runDailyList(OWNER, { now: NOW }, deps()))!;
    expect(r).toMatchObject({ scored: 0, left: 2, picked: 0 }); expect(r.notes[0]).toMatch(/budget.*2 jobs are left/); expect(dailyBudget(MIRA)).toBe(0.5);
  });
  it("one failed score is retried another day; many in a row stop the run", async () => {
    setSearch(OWNER, [role(1), role(2)]);
    const r = (await runDailyList(OWNER, { now: NOW }, deps({ score: vi.fn(async (_e, _r, x) => { if (x.url.endsWith("/1")) throw new Error("timeout"); return out(9); }) })))!;
    expect(r).toMatchObject({ scored: 1, left: 1, picked: 1 }); expect(Object.keys(scoreLedger(OWNER))).toEqual(["https://j/2"]);
    setSearch(OWNER, Array.from({ length: 40 }, (_, i) => role(100 + i)));
    const bad = vi.fn(async () => { throw new Error("no key"); });
    const r2 = (await runDailyList(OWNER, { now: NOW, force: true }, deps({ score: bad as never })))!;
    expect(bad.mock.calls.length).toBeLessThan(12); expect(r2.notes.join()).toMatch(/stopped after 6 failures/);
    expect(r2.error).toMatch(/no key/);
    // The AI was down: the same day can be tried again.
    expect((await runDailyList(OWNER, { now: NOW }, deps({ score: vi.fn(async () => out(8)) })))!.scored).toBe(40);
  });
  it("a failed resume or message leaves the job on the list with the reason", async () => {
    setSearch(OWNER, [role(1)]);
    await runDailyList(OWNER, { now: NOW }, deps({ resume: vi.fn(async () => { throw new Error("model down"); }), brief: vi.fn(async () => ({ angles: [], chosen: 0, madeAt: "", dropped: 0, notes: [], rejected: [] }) as never) }));
    const p = applicationRepo.list(OWNER)[0].dailyPick!;
    expect(p).toMatchObject({ resume: "failed", resumeNote: "model down", drafts: [] }); expect(p.outreachNote).toMatch(/specific enough/);
  });
  it("adds nothing when earlier picks pile up", async () => {
    saveDailySettings(OWNER, { picks: 1 }); for (let i = 0; i < 3; i++) applicationRepo.save(OWNER, app({ company: `W${i}`, status: "sourced", dailyPick: { date: "2026-12-20", rank: 1 } as never }));
    setSearch(OWNER, [role(1)]); const r = (await runDailyList(OWNER, { now: NOW }, deps()))!;
    expect(r.picked).toBe(0); expect(r.notes.join()).toMatch(/3 earlier picks are still waiting/);
  });
  it("an invited person waits for their plan, has their own list, and their allowance ends it politely", async () => {
    profileRepo.save(MIRA, student()); setSearch(MIRA, [role(1)]);
    expect(await runDailyList(MIRA, { now: NOW, force: true }, deps())).toBeNull(); expect(getDailySettings(MIRA)).toMatchObject({ score: 60, outreach: 1 });
    setUserSingleton(MIRA, "career_plan", { stage: "student", field: "Software", paths: [{ id: "a", label: "A", titles: ["X"], exclude: [], keywords: [], why: "" }], places: [], remote: true, wants: "", avoids: "", companies: [], confirmed: true, madeAt: "" });
    const r = (await runDailyList(MIRA, { now: NOW }, deps({ score: vi.fn(async () => { throw new AllowanceError("AI"); }) })))!;
    expect(r.notes[0]).toMatch(/today's AI allowance/); expect(applicationRepo.list(OWNER)).toEqual([]); expect(lastRun(OWNER)).toBeNull();
  });
  it("cannot send or submit: neither is within its reach", () => {
    const src = fs.readFileSync(path.join(__dirname, "../server/services/daily-list-service.ts"), "utf-8");
    expect(src.split("\n").filter(l => l.startsWith("import")).join("\n")).not.toMatch(/approval|send-service|email-channel|actuator/);
  });
  it("marking a job applied dates it once", () => {
    const a = app({ status: "sourced" }); applicationRepo.save(OWNER, a);
    applicationRepo.update(OWNER, a.id, { status: "applied" }); const at = applicationRepo.getById(OWNER, a.id)!.appliedAt; expect(at).toBeTruthy();
    applicationRepo.update(OWNER, a.id, { status: "interview" }); expect(applicationRepo.getById(OWNER, a.id)!.appliedAt).toBe(at);
    const b = app({ status: "sourced" }); applicationRepo.save(OWNER, b); applicationRepo.update(OWNER, b.id, { status: "rejected" }); expect(applicationRepo.getById(OWNER, b.id)!.appliedAt).toBeUndefined();
  });
});
