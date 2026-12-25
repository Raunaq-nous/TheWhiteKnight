import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";

const chatJSON = vi.fn();
vi.mock("../ai-client", async o => ({ ...(await o() as object), chatJSON: (...a: unknown[]) => chatJSON(...a) }));

import { getDb, _resetDbForTesting } from "../server/db";
import { createOrResetAdmin, createUser, deleteAccount, listUsers, getUserRecord } from "../server/auth";
import { applicationRepo, contactRepo, notificationRepo, profileRepo, settingsRepo } from "../server/repositories";
import { getCatalog, getSources, saveSources } from "../server/services/portfolio-catalog-service";
import { bucketsFor, planFor, savedPlan, withStage } from "../server/personal";
import { addPlanCompanies, confirmPlan, keepStated, proposePlan, readStart } from "../server/services/start-service";
import { jobSitesFor } from "../job-sites";
import { findAiRoles, isInPlace } from "../server/services/ai-role-search";
import { saveDailySettings } from "../server/services/daily-list-service";
import { dailyRoles, runDaily } from "../server/services/daily-service";
import { planScanParams } from "../server/services/automation-service";
import { AllowanceError, assertAiAllowance, isOwner, runAs, takeSearches, usageToday } from "../server/usage";
import { withOwnerSearchKeys } from "../server/services/contact-search-service";
import { rankPeople } from "../people-set";
import { proxy } from "../../proxy";
import { NextRequest } from "next/server";
import { designer, student, STUDENT_CV } from "./people-personas";
import type { Application } from "../store";

const OWNER = "owner@example.com", ASHA = "asha@example.org", MIRA = "mira@example.org";
let dir: string;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "many-"));
  process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER;
  _resetDbForTesting(); chatJSON.mockReset();
  await createOrResetAdmin(OWNER, "password-1"); await createUser(ASHA, "password-1"); await createUser(MIRA, "password-1");
});
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; delete process.env.USER_DAILY_AI_USD; delete process.env.USER_DAILY_SEARCHES; fs.rmSync(dir, { recursive: true, force: true }); vi.unstubAllGlobals(); });

const app = (id: string) => ({ id, slug: id, company: "Acme", role: "r", score: 0, bucket: "b", updatedAt: "2026-01-01", createdAt: "2026-01-01", status: "sourced", sourceUrl: `https://x/${id}` }) as unknown as Application;

describe("nobody gets anybody else's things", () => {
  it("an invited person starts with no portfolio, and cannot switch on the owner's", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const c = await getCatalog(ASHA);
    expect(c.tools).toEqual([]); expect(c.problems[0]).toMatch(/No portfolio is connected/);
    saveSources(ASHA, { builtIn: true, github: "asha-codes" });
    expect(getSources(ASHA)).toEqual({ builtIn: false, github: "asha-codes" });
    expect(getSources(MIRA)).toEqual({}); expect(getSources(OWNER)).toEqual({ builtIn: true });
    expect(f).not.toHaveBeenCalled();
  });
  it("only the owner's profile is without a stage, whatever is saved", () => {
    expect(withStage(ASHA, { ...student(), stage: undefined }).stage).toBe("student");
    expect(withStage(OWNER, designer()).stage).toBeUndefined();
    expect(planFor(OWNER, designer())).toBeNull();
    expect(planFor(MIRA, designer())!.stage).toBe("lead");
    expect(bucketsFor(MIRA, designer()).map(b => b.name).join()).toMatch(/Brand/);
    expect(bucketsFor(OWNER, designer())).toEqual(settingsRepo.getBuckets(OWNER));
  });
  it("shares the owner's search key but never the key that sends email", () => {
    settingsRepo.saveIntegrationSettings(OWNER, { exaApiKey: "owner-exa", resendApiKey: "owner-send", senderEmail: OWNER });
    expect(withOwnerSearchKeys(ASHA).exaApiKey).toBe("owner-exa");
    expect(withOwnerSearchKeys(ASHA)).not.toHaveProperty("resendApiKey");
    settingsRepo.saveIntegrationSettings(MIRA, { exaApiKey: "her-own" });
    expect(withOwnerSearchKeys(MIRA).exaApiKey).toBe("her-own");
  });
  it("deleting an account removes everything of theirs and nothing of anyone else's", () => {
    for (const e of [ASHA, MIRA]) { profileRepo.save(e, student()); applicationRepo.save(e, app("a1")); notificationRepo.add(e, { type: "automation_run", title: "t", body: "b" }); saveSources(e, { github: "x" }); }
    getDb().prepare("INSERT INTO ai_calls (at, task, provider, model_requested, model_served, cost_usd, user_email) VALUES ('2026-01-01','t','openrouter','m','m',0.2,?)").run(ASHA);
    deleteAccount(ASHA);
    expect(getUserRecord(ASHA)).toBeNull(); expect(profileRepo.get(ASHA)).toBeNull(); expect(applicationRepo.list(ASHA)).toEqual([]); expect(getSources(ASHA)).toEqual({});
    const tables = (getDb().prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(t => t.name);
    for (const t of tables) expect(JSON.stringify(getDb().prepare(`SELECT * FROM "${t}"`).all()), t).not.toContain(ASHA + '"');
    expect((getDb().prepare("SELECT SUM(cost_usd) AS c FROM ai_calls").get() as { c: number }).c).toBe(0.2);
    expect(profileRepo.get(MIRA)).not.toBeNull(); expect(applicationRepo.list(MIRA)).toHaveLength(1); expect(contactRepo.list(MIRA)).toEqual([]);
    expect(listUsers()).toEqual([OWNER, MIRA]);
  });
});

describe("getting started", () => {
  it("copies what the resume says, sets aside what it does not, and proposes a plan", async () => {
    chatJSON.mockImplementation(async (m: { content: string }[]) => m[0].content.includes("Copy these facts")
      ? { name: "Asha Verma", headline: "Third year B.Tech Computer Science student", phone: "+91 99999 99999", location: "Bangalore, India", linkedin: "", github: "", website: "" }
      : m[0].content.includes("Work out which jobs") ? { field: "Software", paths: [{ label: "Backend internships", titles: ["Backend Engineer Intern"], exclude: [], keywords: ["go"], why: "Built Bus Radar in Go." }], companies: [{ name: "Acme", website: "https://acme.com", why: "w" }] }
      : { experience: [{ company: "Lakeside Institute of Technology", role: "Teaching Assistant", tenure: "2026", bullets: ["Ran weekly labs on data structures for 60 students", "Won the national coding olympiad"] }], education: [{ institution: "Lakeside Institute of Technology", degree: "B.Tech", field: "Computer Science", years: "2024 - 2028" }], projects: [{ name: "Bus Radar", description: "live map of campus buses built with React and Go, used by 400 students" }], skills: [{ category: "Skills", items: ["Go", "Kubernetes"] }] });
    const r = await readStart(ASHA, { texts: [{ kind: "resume", name: "cv.pdf", text: STUDENT_CV }] });
    expect(r.profile).toMatchObject({ name: "Asha Verma", stage: "student", phone: "" });
    expect(r.profile.experience[0].bullets).toBe("Ran weekly labs on data structures for 60 students");
    expect(r.unsure).toEqual(["Won the national coding olympiad"]);
    expect(JSON.stringify(r.profile.skills)).not.toContain("Kubernetes");
    expect(r.profile.projects[0]).toMatchObject({ kind: "side_build", kindConfirmed: true });
    expect(profileRepo.get(ASHA)).toBeNull(); // nothing saved until they agree

    const p = await proposePlan(ASHA, r.profile, { stage: "student", answers: { available: "May 2027" }, questions: r.questions, workIds: [], wants: "backend", avoids: "", places: ["Bangalore"], remote: true });
    expect(p.plan.paths[0].label).toBe("Backend internships"); expect(p.plan.confirmed).toBe(false);
    confirmPlan(ASHA, p.plan);
    expect(savedPlan(ASHA)!.confirmed).toBe(true); expect(settingsRepo.getBuckets(ASHA)[0].name).toBe("Backend internships");
    expect(settingsRepo.getBuckets(MIRA)[0].name).not.toBe("Backend internships");
    const c = await addPlanCompanies(ASHA, (async () => ({ result: { ats: "ashby", tenant: "acme", careersUrl: "https://jobs.ashbyhq.com/acme" } })) as never);
    expect(c.added).toEqual(["Acme"]); expect(settingsRepo.getCompanyTargets(ASHA).some(t => t.id === "plan-acme")).toBe(true); expect(settingsRepo.getCompanyTargets(OWNER).some(t => t.id === "plan-acme")).toBe(false);
  });
  it("still gives a plan when the AI cannot be reached", async () => {
    chatJSON.mockRejectedValue(new Error("down"));
    const p = await proposePlan(MIRA, designer(), { stage: "lead", answers: {}, questions: [], workIds: [], wants: "", avoids: "", places: ["Mumbai"], remote: false });
    expect(p.plan.paths.flatMap(x => x.titles)).toContain("Head of Design"); expect(p.note).toMatch(/profile only/);
  });
  it("matches text across PDF line breaks", () => {
    expect(keepStated({ experience: [{ company: "Papaya Labs", role: "Head", tenure: "", bullets: ["Rebuilt the brand and packaging"] }] } as never, "Papaya Labs\nRebuilt the brand and pack-\naging").unsure).toEqual([]);
  });
});

describe("finding jobs for each person", () => {
  const target = { id: "acme", name: "Acme", region: ["global"], sector: "ai-emerging", ats: "ashby", atsTenant: "acme", careersUrl: "https://x", enabled: true } as never;
  const job = (title: string, location: string) => ({ title, location, url: `https://x/${title}/${location}`, source: "ashby" as const });
  const board = { ashby: { name: "ashby", collect: async () => ({ jobs: [job("AI Deployment Strategist", "Mumbai, India"), job("Software Engineer Intern", "Bangalore, India"), job("Head of Brand Design", "Mumbai, India"), job("Software Engineer", "Bangalore, India")] }) } };
  it("the same board gives three people three different answers", async () => {
    const find = async (e: string, p: ReturnType<typeof student>) => (await findAiRoles({ targets: [target], profile: p, plan: planFor(e, p) }, board, null, [], [], [], [])).search.roles.map(r => r.title);
    expect(await find(OWNER, { ...designer(), stage: undefined })).toEqual(["AI Deployment Strategist"]);
    expect(await find(ASHA, student())).toEqual(["Software Engineer Intern", "Software Engineer"]); // the second is a stretch, after the first
    expect(await find(MIRA, designer())).toEqual(["Head of Brand Design"]);
  });
  it("reads a city by either of its names, searches Google Jobs for their titles, and shows sites for their field", async () => {
    expect(isInPlace("Bengaluru, Karnataka", { location: "", locationsOpenTo: "Bangalore" })).toBe(true); expect(isInPlace("Dubai, UAE", { location: "", locationsOpenTo: "United Arab Emirates" })).toBe(true); expect(isInPlace("Austin, US", { location: "", locationsOpenTo: "Bangalore" })).toBe(false);
    const collect = vi.fn(async (_: unknown) => ({ jobs: [job("Software Engineer Intern", "Bengaluru")] }));
    vi.stubEnv("SERPAPI_API_KEY", "k");
    const g = [{ source: "serpapi" as const, envKey: "SERPAPI_API_KEY", collector: { name: "serpapi", collect } }];
    const run = (e: string, p: ReturnType<typeof student>) => findAiRoles({ targets: [], profile: p, plan: planFor(e, p) }, {}, null, [], g, [], []);
    expect((await run(ASHA, student())).search.roles[0]).toMatchObject({ location: "Bengaluru", inPlace: true });
    expect(collect.mock.calls[0][0]).toMatchObject({ query: "Software Engineer Intern", location: "Bangalore, India" });
    collect.mockClear(); await run(OWNER, { ...designer(), stage: undefined }); expect(collect).not.toHaveBeenCalled(); vi.unstubAllEnvs();
    const sites = (p: object | null) => jobSitesFor(p as never).map(s => s.name).join();
    expect(sites(student())).toMatch(/Internshala/); expect(sites(student())).not.toMatch(/a16z|Dribbble/); expect(sites(designer())).toMatch(/Dribbble/); expect(sites(null)).toMatch(/a16z/); expect(sites(null)).not.toMatch(/Internshala/);
  });
  it("scheduled scans search for their titles, not a job title from their past", () => {
    expect(planScanParams(planFor(ASHA, student())!)).toMatchObject({ query: expect.stringContaining("Software Engineer Intern"), excludeKeywords: expect.arrayContaining(["senior"]) });
    expect(planScanParams(planFor(MIRA, designer())!).excludeKeywords).toContain("intern");
  });
  it("students are pointed to a recruiter; others are not", () => {
    const people = [{ name: "Rae", title: "University Recruiter", company: "Acme", source: "exa" as const, confidence: "high" as const }, { name: "Lee", title: "Engineering Manager", company: "Acme", source: "exa" as const, confidence: "high" as const }];
    expect(rankPeople(people, { profile: student(), role: "Software Engineer Intern" }).recruiter?.name).toBe("Rae");
    expect(rankPeople(people, { profile: designer(), role: "Head of Design" }).recruiter).toBeUndefined();
  });
});

describe("the daily run", () => {
  it("covers everyone, and one failure does not stop the next", async () => {
    const automation = vi.fn(async (e: string) => { if (e === ASHA) throw new Error("boom"); return { status: "ok" } as never; });
    const r = await runDaily(new Date(), { roles: vi.fn(async () => ({ ran: true, fresh: 1 })), list: vi.fn(async (e: string) => ({ error: e === MIRA ? "no key" : undefined }) as never), automation: automation as never });
    expect(r.map(x => x.email)).toEqual([OWNER, ASHA, MIRA]); expect(r[1].error).toMatch(/boom/); expect(r[2].run).toBeTruthy(); expect(r[2].error).toMatch(/list: no key/);
    expect(automation.mock.calls.every(c => (c as unknown[])[2] && ((c as unknown[])[2] as { scheduled: boolean }).scheduled)).toBe(true);
  });
  it("announces new roles once, and only to someone whose plan is agreed", async () => {
    const role = { url: "https://x/1", title: "Head of Design", company: "Acme", source: "ashby" as const, label: "Design", fit: 90, inPlace: true };
    const search = vi.fn(async () => ({ ranAt: new Date().toISOString(), roles: [role], boards: [] }));
    profileRepo.save(MIRA, designer());
    expect(await dailyRoles(MIRA, new Date(), search)).toEqual({ ran: false, fresh: 0 });
    confirmPlan(MIRA, planFor(MIRA, designer())!);
    saveDailySettings(MIRA, { on: false }); // with the list on, the list's own message is the one sent
    expect(await dailyRoles(MIRA, new Date(), search)).toEqual({ ran: true, fresh: 1 });
    expect(notificationRepo.list(MIRA)[0].title).toBe("1 new role for you today"); expect(notificationRepo.list(ASHA)).toEqual([]);
  });
  it("the scheduler gets past the login check; everything else still needs a login", async () => {
    const at = async (p: string) => (await proxy(new NextRequest(`http://localhost:3000${p}`))).status;
    expect(await at("/api/cron/automation")).toBe(200);
    expect(await at("/api/portfolio/catalog")).toBe(401); expect(await at("/api/cronies")).toBe(401);
  });
});

describe("allowances", () => {
  const spend = (e: string, usd: number) => getDb().prepare("INSERT INTO ai_calls (at, task, provider, model_requested, model_served, cost_usd, user_email) VALUES (?,'t','openrouter','m','m',?,?)").run(new Date().toISOString(), usd, e);
  it("stops an invited person at their daily limit, never the owner", async () => {
    process.env.USER_DAILY_AI_USD = "0.10"; spend(ASHA, 0.11); spend(OWNER, 5);
    await expect(runAs(ASHA, assertAiAllowance)).rejects.toThrow(AllowanceError);
    await expect(runAs(OWNER, assertAiAllowance)).resolves.toBeUndefined(); await expect(runAs(MIRA, assertAiAllowance)).resolves.toBeUndefined();
    expect(isOwner(OWNER)).toBe(true); expect(isOwner(ASHA)).toBe(false);
  });
  it("counts searches by the day", () => {
    process.env.USER_DAILY_SEARCHES = "20";
    takeSearches(ASHA, 13); expect(() => takeSearches(ASHA, 13)).toThrow(/web search allowance/); takeSearches(MIRA, 13); takeSearches(OWNER, 500);
    expect(usageToday(ASHA)).toMatchObject({ limited: true, searches: 13, searchLimit: 20 });
    expect(() => takeSearches(ASHA, 13, new Date(Date.now() + 86_400_000))).not.toThrow();
  });
});
