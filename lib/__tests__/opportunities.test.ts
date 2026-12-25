import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
import catalogue from "../../data/opportunities.json";
import { choose, current, fieldsFor, fitOf, inWindow, OPP_FIELDS, OPP_KINDS, type Opportunity, type OppStage } from "../opportunities";
import { callsForSpeakers, codeforcesRounds, ctfEvents, mlContests, paperDeadlines, readLiveOpportunities } from "../server/services/opportunity-feeds";
const chat = vi.hoisted(() => vi.fn());
vi.mock("../ai-client", async o => ({ ...(await o<object>()), chatJSON: chat }));
import { _resetDbForTesting } from "../server/db";
import { createOrResetAdmin, createUser } from "../server/auth";
import { notificationRepo, profileRepo } from "../server/repositories";
import { explain, liveOpportunities, mine, opportunitiesFor, remindDeadlines, setState, start, tick } from "../server/services/opportunities-service";
import { designer, student } from "./people-personas";

const NOW = new Date("2026-12-25T10:00:00Z"), CAT = catalogue as Opportunity[], who = (stage: OppStage, ...fields: Opportunity["fields"]) => ({ fields, stage, countries: ["India"], words: [] as string[] });

describe("the catalogue", () => {
  it("is complete, unique and safe to show", () => {
    expect(new Set(CAT.map(o => o.id)).size).toBe(CAT.length); expect(CAT.length).toBeGreaterThan(120);
    for (const o of CAT) { expect(o.url, o.id).toMatch(/^https:\/\//); expect(OPP_KINDS).toContain(o.kind); expect(o.fields.length && o.fields.every(f => OPP_FIELDS.includes(f)), o.id).toBe(true); expect(o.first_steps.length, o.id).toBeGreaterThan(1); expect(o.deadline === null || /^20\d\d-\d\d-\d\d$/.test(o.deadline), o.id).toBe(true); expect(JSON.stringify(o), o.id).not.toMatch(/—/); expect(o.stages.every(s => ["student", "early", "mid", "senior"].includes(s))).toBe(true); }
  });
  it("nobody gets an empty page: six or more for every field at every stage, today and in half a year", () => {
    for (const now of [NOW, new Date("2027-07-01")]) for (const s of ["student", "early", "mid", "senior"] as OppStage[]) for (const f of OPP_FIELDS) expect(choose(CAT, who(s, f), now).length, `${s} ${f}`).toBeGreaterThanOrEqual(6);
  });
  it("has the ones a programmer expects", () => { const n = choose(CAT, who("student", "software", "ai-data"), NOW, 60).map(o => o.name).join("|"); for (const x of [/Google Summer of Code/, /LeetCode/, /Codeforces/, /Good First Issue/]) expect(n).toMatch(x); });
});

describe("what suits", () => {
  const o = (x: Partial<Opportunity>): Opportunity => ({ id: "x", name: "X", org: "Y", kind: "competition", fields: ["software"], stages: ["student", "senior"], where: "online", deadline: null, cost: "free", reward: "", url: "https://x", who: "", effort: "", proof: "", first_steps: [], from: "live", ...x });
  const x = who("student", "software");
  it("not the closed, the wrong field, stage or country", () => { for (const bad of [{ deadline: "2026-12-24" }, { fields: ["law" as const] }, { stages: ["mid" as const] }, { where: "Canada" }]) expect(fitOf(o(bad), x, NOW)).toBeNull(); expect(fitOf(o({ where: "india" }), x, NOW)).toBeTruthy(); });
  it("never a paper with no time to write it", () => { const p = { kind: "research" as const, from: "CCF deadlines" }; expect(fitOf(o({ ...p, deadline: "2027-01-05" }), x, NOW)).toBeNull(); expect(fitOf(o({ ...p, deadline: "2027-03-05" }), x, NOW)).toBeTruthy(); expect(fitOf(o({ ...p, deadline: "2027-01-25" }), { ...x, researcher: true }, NOW)).toBeTruthy(); });
  it("a yearly programme comes back to its season after its date", () => { const g = o({ from: "catalogue", deadline: "2026-12-01", months: "Mar-Apr", first_steps: ["Apply by 1 Dec 2026.", "Read last year's projects."] }); expect(current(g, NOW)).toMatchObject({ deadline: null, first_steps: ["Read last year's projects."] }); expect(fitOf(current(g, NOW), x, NOW)!.reasons).toContain("Usually Mar-Apr"); });
  it("seasons can cross the new year", () => { expect(inWindow("Nov-Feb", NOW)).toBe(true); expect(inWindow("Feb-Apr", NOW)).toBe(false); expect(inWindow("Weekly", NOW)).toBe(true); });
  it("mixes kinds", () => { const all = [...Array.from({ length: 10 }, (_, i) => o({ id: `c${i}` })), o({ id: "h", kind: "hackathon" }), o({ id: "r", kind: "research" })]; expect(new Set(choose(all, x, NOW, 4).map(a => a.kind)).size).toBe(3); });
  it("reads fields from a person", () => { expect(fieldsFor({ roleType: "engineering", field: "Computer Science", titles: [] })[0]).toBe("software"); expect(fieldsFor({ field: "Brand strategy", titles: ["Art Director"] })).toEqual(expect.arrayContaining(["design", "marketing"])); });
});

describe("live lists", () => {
  it("competitions, papers, talks, rounds and security contests, only those still open", () => {
    const m = mlContests(JSON.stringify({ data: [{ name: "Bowl", url: "https://k.com/a?ref=mlcontests", tags: ["x"], launched: "6 Oct 2026", deadline: "6 Jan 2027", prize: "$1", sponsor: "NFL" }, { name: "Old", url: "https://k.com/b", deadline: "1 Jan 2020" }, { name: "Bad", url: "javascript:alert(1)", deadline: "6 Jan 2027" }, { name: "Odd", url: "https://k.com/c", deadline: "soon" }] }), NOW); expect(m).toHaveLength(1); expect(m[0]).toMatchObject({ url: "https://k.com/a", deadline: "2027-01-06" });
    const y = `- title: ACL\n  description: Comp Ling\n  sub: AI\n  rank: {ccf: A}\n  confs:\n    - {year: 2027, link: "https://acl.org", timeline: [{deadline: "2026-02-01 23:59:59"}, {deadline: "2027-03-04 23:59:59"}]}\n- title: Low\n  sub: AI\n  rank: {ccf: N}\n  confs: [{year: 2027, link: "https://l.org", timeline: [{deadline: "2027-03-04 23:59:59"}]}]`; expect(paperDeadlines(y, NOW).map(p => [p.name, p.deadline])).toEqual([["ACL 2027: submit a paper", "2027-03-04"]]);
    expect(callsForSpeakers("ux", JSON.stringify([{ name: "UX Day", cfpUrl: "https://u.x/c", cfpEndDate: "2027-01-18", online: true }, { name: "None" }]), NOW)[0]).toMatchObject({ kind: "speaking", fields: ["design"], where: "online" });
    expect(codeforcesRounds(JSON.stringify({ status: "OK", result: [{ id: 1, name: "R1", phase: "BEFORE", durationSeconds: 7200, startTimeSeconds: NOW.getTime() / 1000 + 86_400 }, { id: 2, name: "R0", phase: "FINISHED", durationSeconds: 1 }] }), NOW)).toHaveLength(1); expect(codeforcesRounds('{"status":"FAILED"}', NOW)).toEqual([]);
    expect(ctfEvents(JSON.stringify([{ id: 9, title: "C <b>TF</b>", start: "2027-01-02T10:00:00+00:00", restrictions: "Open", onsite: false, ctftime_url: "https://ctftime.org/event/9", organizers: [{ name: "T" }] }, { id: 8, title: "Closed", start: "2027-01-02T10:00:00+00:00", restrictions: "Prequalified", ctftime_url: "https://x.y" }]), NOW)[0]).toMatchObject({ name: "C TF", org: "T" });
  });
  it("one failing does not stop the rest", async () => { const r = await readLiveOpportunities(NOW, async u => { if (u.includes("mlcontests")) return JSON.stringify({ data: [{ name: "B", url: "https://k.com/a", deadline: "6 Jan 2027" }] }); throw new Error("down"); }); expect(r.items).toHaveLength(1); expect(r.failed.sort()).toEqual(["CCF deadlines", "CTFtime", "Codeforces", "confs.tech"]); });
});

const ASHA = "asha@example.org", MIRA = "mira@example.org"; let dir: string;
const live = async () => ({ at: NOW.toISOString(), items: [] as Opportunity[], errors: [] });
beforeEach(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "opp-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = "owner@example.com"; _resetDbForTesting(); await createOrResetAdmin("owner@example.com", "password-1"); await createUser(ASHA, "password-1"); await createUser(MIRA, "password-1"); profileRepo.save(ASHA, student()); profileRepo.save(MIRA, designer()); chat.mockReset(); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });

describe("for one person", () => {
  it("two people get different pages, and reasons are kept, checked and cannot add anything", async () => {
    const a = await opportunitiesFor(ASHA, NOW, live), m = await opportunitiesFor(MIRA, NOW, live); expect(a.picks[0].fields).toContain("software"); expect(m.picks[0].fields).toContain("design");
    chat.mockResolvedValue({ picks: [{ id: a.picks[0].id, why: "It builds on Bus Radar — your Go work.", suits: true }, { id: a.picks[1].id, why: "no", suits: false }, { id: "made-up", why: "x", suits: true }] });
    const b = await explain(ASHA, NOW, live); expect(b.picks[0].why).toMatch(/Bus Radar/); expect(b.picks[0].why).not.toContain("—"); expect(b.picks.at(-1)!.id).toBe(a.picks[1].id); expect(b.picks.some(p => p.id === "made-up")).toBe(false); expect((await opportunitiesFor(ASHA, NOW, live)).picks[0].why).toMatch(/Bus Radar/);
  });
  it("a start is a plan to do the work, with a draft only where one is needed", async () => {
    const all = (await opportunitiesFor(ASHA, NOW, live)).picks, comp = all.find(p => p.kind === "competition")!, os = all.find(p => p.kind === "open-source")!;
    chat.mockResolvedValue({ idea: "Extend Bus Radar.", whyYou: "You built it.", steps: ["Read the rules.", "Set up."], draft: { title: "Hello", text: "I shipped it to 977 people." } });
    expect((await start(ASHA, comp.id, NOW, live)).draft).toBeNull(); const s = await start(ASHA, os.id, NOW, live); expect(s.draft!.text).toContain("977"); expect(s.toCheck.join()).toMatch(/977/); expect(chat.mock.calls[0][0][0].content).toContain("Do not write any part of the entry itself");
    tick(ASHA, os.id, 0, true); expect(mine(ASHA)[os.id].starter!.steps[0].done).toBe(true); expect(mine(MIRA)).toEqual({}); const v = await opportunitiesFor(ASHA, NOW, live); expect(v.mine).toHaveLength(2); expect(v.picks.some(p => p.id === os.id)).toBe(false); expect(() => tick(ASHA, os.id, 99, true)).toThrow();
  });
  it("hides, finishes, and reminds once a week before the end", async () => {
    const soon = CAT.find(o => o.deadline === "2027-01-05")!; await setState(ASHA, soon.id, "saved", {}, NOW, live); expect(remindDeadlines(ASHA, NOW)).toBe(0); const near = new Date("2026-12-30T10:00:00Z"); expect(remindDeadlines(ASHA, near)).toBe(1); expect(remindDeadlines(ASHA, near)).toBe(0); expect(notificationRepo.list(ASHA)[0].title).toMatch(/closes in 6 days/);
    await setState(ASHA, soon.id, "done", { result: "Solved 9 of 12" }, NOW, live); expect(mine(ASHA)[soon.id]).toMatchObject({ state: "done", result: "Solved 9 of 12" }); await setState(ASHA, soon.id, "none", {}, NOW, live); expect(mine(ASHA)).toEqual({}); await expect(setState(ASHA, "nope", "saved", {}, NOW, live)).rejects.toThrow(/no longer listed/);
  });
  it("live lists are read once a day, and a failed one keeps yesterday's", async () => {
    const item = { ...CAT[0], id: "l1", from: "ML Contests" }, read = vi.fn(async () => ({ items: [item], failed: [], errors: [] })); await liveOpportunities(NOW, read); await liveOpportunities(NOW, read); expect(read).toHaveBeenCalledTimes(1);
    const next = await liveOpportunities(new Date(NOW.getTime() + 2 * 86_400_000), async () => ({ items: [], failed: ["ML Contests"], errors: ["ML Contests: down"] })); expect(next.items.map(i => i.id)).toEqual(["l1"]);
  });
});
