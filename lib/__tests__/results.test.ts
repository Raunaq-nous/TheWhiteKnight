import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
import { chanceOfLuck, compare, computeResults, outcomeOf, wasSent } from "../results";
import { computeSourceConversion } from "../source-analytics";
import { limitFor } from "../company-limits";
import { _resetDbForTesting } from "../server/db";
import { createOrResetAdmin, createUser } from "../server/auth";
import { applicationRepo } from "../server/repositories";
import { feedbackRepo } from "../server/repositories/feedback-repo";
import { jobNews, messageNews, messageSent, resultsFor } from "../server/services/results-service";
import type { Application } from "../store";

const NOW = new Date("2026-12-25T10:00:00Z"), ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
let n = 0;
const app = (x: Partial<Application> = {}): Application => ({ id: `a${n++}`, slug: "s", company: "Acme", role: "Lead", status: "applied", score: 7, bucket: "b", source: "ashby", createdAt: ago(31), updatedAt: ago(1), appliedAt: ago(30), interviews: [], ...x }) as Application;
const many = (k: number, x: Partial<Application>) => Array.from({ length: k }, () => app(x));

describe("what counts", () => {
  it("a job archived without applying is not an application, nor an answer", () => {
    const never = app({ status: "rejected", appliedAt: undefined }); expect(wasSent(never)).toBe(false); expect(wasSent(app({ status: "rejected" }))).toBe(true); expect(wasSent(app({ status: "rejected", appliedAt: undefined, history: [{ status: "applied", at: ago(9) }] }))).toBe(true); expect(wasSent(app({ status: "sourced" }))).toBe(false);
    expect(computeResults([never, never], NOW).funnel).toMatchObject({ sent: 0, no: 0, answered: 0 }); expect(computeSourceConversion([never, app()])[0]).toMatchObject({ total: 2, applied: 1, responded: 0 });
  });
  it("a no after a talk is still a talk, and silence takes two weeks", () => {
    expect(outcomeOf(app({ status: "rejected", history: [{ status: "interview", at: ago(5) }] }), NOW)).toBe("talk"); expect(outcomeOf(app({ status: "rejected" }), NOW)).toBe("no"); expect(outcomeOf(app({ appliedAt: ago(13) }), NOW)).toBe("waiting"); expect(outcomeOf(app({ appliedAt: ago(14) }), NOW)).toBe("silent");
  });
  it("counts the stages, the week and the usual wait", () => {
    const r = computeResults([app(), app({ appliedAt: ago(3) }), app({ status: "offer", history: [{ status: "interview", at: ago(20) }, { status: "offer", at: ago(2) }] }), app({ status: "interview", appliedAt: ago(10), history: [{ status: "interview", at: ago(4) }] })], NOW);
    expect(r.funnel).toEqual({ sent: 4, answered: 2, talks: 2, offers: 1, waiting: 1, silent: 1, no: 0 }); expect(r.week).toMatchObject({ sent: 1, talks: 1 }); expect(r.daysToTalk).toBe(10);
  });
  it("an empty wall gives zeros, not guesses", () => { const r = computeResults([], NOW); expect(r.funnel.sent).toBe(0); expect(r.daysToTalk).toBeNull(); expect(r.ask).toEqual([]); expect(r.jobs.every(c => !c.finding)).toBe(true); });
});

describe("comparing", () => {
  const cases = (v: string, good: number, done: number, waiting = 0) => [...Array(good).fill({ value: v, done: true, good: true }), ...Array(done - good).fill({ value: v, done: true, good: false }), ...Array(waiting).fill({ value: v, done: false, good: false })];
  it("the test is Fisher's", () => { expect(chanceOfLuck(3, 4, 1, 4)).toBeCloseTo(0.4857, 3); expect(chanceOfLuck(8, 10, 1, 10)).toBeCloseTo(0.0055, 3); expect(chanceOfLuck(0, 9, 0, 9)).toBe(1); });
  it("speaks only about a wide gap in enough finished cases", () => {
    expect(compare("x", "?", [...cases("A", 9, 20), ...cases("B", 1, 40)], "conversation").finding).toBe("A: 9 of 20 led to a conversation, against 1 of 40 for the rest.");
    for (const [a, b] of [[[5, 45], [12, 23]], [[12, 23], [5, 45]]]) expect(compare("x", "?", [...cases("A", a[0], a[1]), ...cases("B", b[0], b[1])], "reply").finding).toMatch(/: 12 of 23 led/);
    expect(compare("x", "?", [...cases("A", 3, 20), ...cases("B", 2, 20)], "reply")).toMatchObject({ finding: null, need: "No clear difference yet." });
    expect(compare("x", "?", [...cases("A", 5, 5), ...cases("B", 0, 40)], "reply")).toMatchObject({ finding: null, need: expect.stringMatching(/Too early to say: 3 more finished under "A"/) }); expect(compare("x", "?", cases("A", 1, 30), "reply").need).toMatch(/only one kind/);
  });
  it("those still waiting are never counted as failures", () => { const r = compare("x", "?", cases("A", 1, 2, 30), "reply").rows[0]; expect(r).toEqual({ value: "A", sent: 32, done: 2, good: 1 }); });
  it("a message sent after the first talk does not get the credit", () => {
    const m = (at: string) => [{ id: "m", at, kind: "email" as const, to: "Ana", problem: true }]; const talk = { status: "interview" as const, history: [{ status: "interview" as const, at: ago(10) }] };
    const r = computeResults([app({ ...talk, outreach: m(ago(5)) }), app({ ...talk, outreach: m(ago(20)) })], NOW).jobs[0]; expect(r.rows.map(x => [x.value, x.good])).toEqual(expect.arrayContaining([["Form only", 1], ["Form and a message", 1]]));
  });
  it("finds what matters in a real-sized history", () => { const r = computeResults([...many(9, { status: "interview", dailyPick: {} as never }), ...many(16, { dailyPick: {} as never }), ...many(2, { status: "interview" }), ...many(48, {})], NOW); expect(r.jobs.find(c => c.id === "found")!.finding).toMatch(/^The daily list: 9 of 25/); });
});

const OWNER = "owner@example.com", MIRA = "mira@example.org"; let dir: string;
beforeEach(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "res-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; _resetDbForTesting(); await createOrResetAdmin(OWNER, "password-1"); await createUser(MIRA, "password-1"); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });

describe("keeping it", () => {
  it("every move is dated; a slip back takes the application off the count and the company's limit", () => {
    applicationRepo.save(OWNER, app({ id: "j", status: "sourced", appliedAt: undefined })); applicationRepo.update(OWNER, "j", { status: "applied" }); applicationRepo.update(OWNER, "j", { notes: "x" }); applicationRepo.update(OWNER, "j", { status: "applied" });
    expect(applicationRepo.getById(OWNER, "j")!.history!.map(h => h.status)).toEqual(["applied"]); expect(limitFor("Acme", applicationRepo.list(OWNER)).used).toBe(1);
    applicationRepo.update(OWNER, "j", { status: "sourced" }); const a = applicationRepo.getById(OWNER, "j")!; expect(a.appliedAt).toBeUndefined(); expect(resultsFor(OWNER).funnel.sent).toBe(0); expect(limitFor("Acme", applicationRepo.list(OWNER)).used).toBe(0);
  });
  it("older moves come from the feedback log", () => {
    applicationRepo.save(OWNER, app({ id: "old", status: "rejected", appliedAt: undefined })); expect(resultsFor(OWNER).funnel.sent).toBe(0);
    feedbackRepo.add(OWNER, { kind: "status_change", from: "sourced", to: "applied", applicationId: "old" }, ago(20)); feedbackRepo.add(OWNER, { kind: "status_change", from: "applied", to: "interview", applicationId: "old" }, ago(12)); expect(resultsFor(OWNER, NOW)).toMatchObject({ funnel: { sent: 1, talks: 1 }, daysToTalk: 8 });
  });
  it("a sent message is noted once, asked about, and its answer kept", () => {
    applicationRepo.save(OWNER, app({ id: "j", appliedAt: ago(1), outreachBrief: { angles: [{}] } as never })); for (let i = 0; i < 2; i++) messageSent(OWNER, "j", { kind: "email", to: "Ana", title: "Head" }, new Date(ago(5)));
    const q = resultsFor(OWNER, NOW).ask; expect(q).toHaveLength(1); expect(q[0]).toMatchObject({ kind: "message", to: "Ana" }); const id = (q[0] as { id: string }).id;
    messageNews(OWNER, "j", id, "waiting", NOW); expect(resultsFor(OWNER, NOW).ask).toEqual([]); expect(resultsFor(OWNER, new Date(NOW.getTime() + 7 * 86_400_000)).ask.some(x => x.kind === "message")).toBe(true);
    messageNews(OWNER, "j", id, "yes", NOW); expect(resultsFor(OWNER, NOW).messageCount).toEqual({ sent: 1, replies: 1, waiting: 0 }); expect(applicationRepo.getById(OWNER, "j")!.outreach![0].problem).toBe(true); messageNews(OWNER, "j", id, "unsent"); expect(resultsFor(OWNER, NOW).messageCount.sent).toBe(0);
  });
  it("news on a job moves it; nobody can touch another person's", () => {
    applicationRepo.save(OWNER, app({ id: "j" })); expect(resultsFor(OWNER, NOW).ask).toHaveLength(1); jobNews(OWNER, "j", "waiting", NOW); expect(resultsFor(OWNER, NOW).ask).toEqual([]); jobNews(OWNER, "j", "talk"); expect(applicationRepo.getById(OWNER, "j")!.status).toBe("interview");
    expect(() => jobNews(MIRA, "j", "no")).toThrow(/not on your wall/); expect(() => messageSent(MIRA, "j", { kind: "email", to: "x" })).toThrow(); expect(() => messageSent(OWNER, "j", { kind: "fax", to: "x" })).toThrow(/Unknown/); expect(resultsFor(MIRA).funnel.sent).toBe(0);
  });
});
