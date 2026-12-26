import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
const { chat, json } = vi.hoisted(() => ({ chat: vi.fn(), json: vi.fn() }));
vi.mock("../ai-client", async o => ({ ...(await o<object>()), chat, chatJSON: json }));
import { _resetDbForTesting, getDb } from "../server/db";
import { createInvite, createOrResetAdmin, createUser, registerWithInvite } from "../server/auth";
import { applicationRepo, approvalRepo, notificationRepo, profileRepo } from "../server/repositories";
import { deadlineOf, tooOld } from "../job-age";
import { cleanJobs, removedJobs, restoreJob } from "../server/services/clean-jobs";
import { guestPlan, planOf, setGuest, setPlansOn } from "../server/billing/passes";
import { aiLeft } from "../server/usage";
import { askForInvite, inviteNext, waitlist } from "../server/waitlist";
import { solverProblems, solverMessagePrompt, solverBlock, toolState, type ProblemSolver } from "../problem-solver";
import { makeSolver, writeSolverMessage } from "../server/services/solver-service";
import { founderPitchPrompt, targetedOutreachPrompt, type OutreachAngle } from "../outreach-brief";
import { saveGrowth } from "../server/growth";
import { designer } from "./people-personas";
import type { Application } from "../store";

const OWNER = "owner@example.com", MIRA = "mira@example.org", NOW = new Date("2026-12-25T10:00:00Z"), ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
let dir: string;
const POST = "We are a food delivery company. You will own packaging for 40 cities. Our kitchens still pack from a printed guide that is out of date by the time it arrives, and riders report leaks every week. You will work with suppliers who change materials without telling us. ".repeat(2);
const job = (id: string, x: Partial<Application> = {}) => ({ id, slug: `s-${id}`, company: "Tiffin", role: "Packaging Designer", status: "sourced", score: 8, bucket: "b", jdRaw: POST, capturedAt: ago(5), createdAt: ago(5), ...x }) as unknown as Application;
beforeEach(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "solve-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; _resetDbForTesting(); await createOrResetAdmin(OWNER, "password-1"); await createUser(MIRA, "password-1"); profileRepo.save(MIRA, designer()); chat.mockReset(); json.mockReset(); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });

describe("jobs too old to keep", () => {
  it("reads the last date from the posting", () => { for (const [t, d] of [["Last date to apply: 2026-11-10.", "2026-11-10"], ["Applications close on 3 October 2026", "2026-10-03"], ["Apply by November 1st, 2026 at noon", "2026-11-01"], ["Deadline: 15.10.2026", "2026-10-15"], ["Founded on 3 October 2016. Deadlines matter here.", null], ["Deadline: 31 February 2026", null]] as const) expect(deadlineOf({ jdRaw: t }), t).toBe(d); });
  it("31 days after the last date, or after saving when there is none; a job still open stays however old", () => {
    expect(tooOld(job("a", { jdRaw: "Last date to apply: 2026-11-23" }), NOW)).toMatch(/2026-11-23/); expect(tooOld(job("a", { jdRaw: "Last date to apply: 2026-11-25" }), NOW)).toBeNull(); expect(tooOld(job("a", { capturedAt: ago(200), jdRaw: "Last date to apply: 2027-01-10" }), NOW)).toBeNull(); expect(tooOld(job("a", { capturedAt: ago(32) }), NOW)).toMatch(/no date/); expect(tooOld(job("a", { capturedAt: ago(30) }), NOW)).toBeNull(); expect(tooOld(job("a", { capturedAt: "", createdAt: "" }), NOW)).toBeNull();
  });
  it("never one that was acted on", () => { for (const x of [{ status: "applied" }, { status: "interview" }, { status: "offer" }, { status: "rejected" }, { outreach: [{}] }, { appliedAt: ago(90) }, { interviews: [{}] }, { keep: true }]) expect(tooOld(job("a", { capturedAt: ago(200), ...x } as Partial<Application>), NOW), JSON.stringify(x)).toBeNull(); });
  it("comes off with what waited for it, only that person's, and can be brought back for good", () => {
    for (const e of [OWNER, MIRA]) { applicationRepo.save(e, job("old", { capturedAt: ago(100) })); applicationRepo.save(e, job("new")); applicationRepo.save(e, job("sent", { capturedAt: ago(100), status: "applied" })); }
    approvalRepo.create(OWNER, { kind: "recordSend", applicationId: "old", payload: { channel: "email", to: "a@b.co", subject: "s", text: "t" } }); notificationRepo.add(OWNER, { type: "pending_outreach", title: "t", body: "b", applicationSlug: "s-old" } as never);
    expect(cleanJobs(OWNER, NOW)).toBe(1); expect(applicationRepo.list(OWNER).map(a => a.id).sort()).toEqual(["new", "sent"]); expect(applicationRepo.list(MIRA)).toHaveLength(3); expect(approvalRepo.list(OWNER, "pending")).toEqual([]); expect(notificationRepo.list(OWNER)).toEqual([]); expect(removedJobs(OWNER)).toMatchObject([{ id: "old", company: "Tiffin" }]); expect(removedJobs(MIRA)).toEqual([]);
    expect(restoreJob(MIRA, "old")).toBe(false); expect(restoreJob(OWNER, "old")).toBe(true); expect(cleanJobs(OWNER, NOW)).toBe(0); expect(applicationRepo.list(OWNER)).toHaveLength(3);
  });
});

describe("invited by hand is free", () => {
  it("their own link: Plus without paying, again every 30 days, until the owner stops it; a waiting-list link: not", async () => {
    setPlansOn(true); createInvite("FRIEND01", "plus"); await registerWithInvite("friend@x.co", "password-1", "FRIEND01"); askForInvite("stranger@x.co"); inviteNext(1); await registerWithInvite("stranger@x.co", "password-1", waitlist().invited[0].code!);
    expect(planOf("friend@x.co")).toMatchObject({ guest: true, plan: { id: "plus" } }); expect(planOf("stranger@x.co").plan.id).toBe("free"); expect(aiLeft("stranger@x.co")).toBe(0); expect(aiLeft("friend@x.co")).toBeGreaterThan(0); expect(planOf("friend@x.co", new Date(Date.now() + 95 * 86_400_000)).plan.id).toBe("plus");
    setGuest("friend@x.co", false); expect(planOf("friend@x.co").plan.id).toBe("free"); setGuest(MIRA, true); expect(planOf(MIRA).plan.id).toBe("plus");
  });
  it("people who joined before this existed were invited by hand, so they are guests", async () => {
    createInvite("OLDLINK1"); await registerWithInvite("early@x.co", "password-1", "OLDLINK1"); const db = getDb(); db.exec("ALTER TABLE invites DROP COLUMN gift"); _resetDbForTesting(); setPlansOn(true); expect(guestPlan("early@x.co")).toBe("plus"); expect(planOf("early@x.co").guest).toBe(true);
  });
});

const own = () => designer().experience.at(-1)!.bullets.split("\n")[0];
const answer = (o: object = {}) => ({ problem: "Kitchen staff pack from a guide that is wrong by the time it is printed, so orders leak.", quote: "Our kitchens still pack from a printed guide that is out of date", who: "The kitchen lead", kind: "product", roadblocks: [{ title: "Suppliers swap materials", when: "A new lid arrives on a Friday.", quote: "suppliers who change materials without telling us", answer: "Tie each guide to a material code.", basis: "done", yours: own() }, { title: "Kitchens ignore new guides", when: "In the lunch rush.", quote: "made up words that are not there", answer: "One picture per dish.", basis: "done", yours: "Ran packaging for the whole of Asia" }], tool: { name: "Leak board", does: "Shows which dish leaks with which lid.", input: "made-up orders", output: "a ranked list", shows: "the worst pair", steps: ["a", "b", "c"], hours: 9, learn: ["Material testing"] }, ...o });

describe("solve their problem first", () => {
  beforeEach(() => applicationRepo.save(MIRA, job("j")));
  it("keeps only words that are really in the posting or the profile; the rest is what they would try", async () => {
    json.mockResolvedValue(answer()); const s = await makeSolver(MIRA, "j", "", NOW); expect(s.quote).toContain("printed guide"); expect(s.roadblocks.map(r => [r.basis, !!r.quote, !!r.yours])).toEqual([["done", true, true], ["would_try", false, false]]); expect(s.tool.status).toBe("idea"); expect(applicationRepo.getById(MIRA, "j")!.solver!.problem).toBe(s.problem);
    const p = json.mock.calls[0][0][0].content as string, now = designer().experience.find(e => e.current || /present/i.test(e.tenure))!; expect(p).not.toContain(now.bullets.split("\n")[0]); expect(p).toContain("nothing noted");
  });
  it("needs a posting, refuses a problem the posting does not show, and takes the person's own", async () => {
    applicationRepo.save(MIRA, job("bare", { jdRaw: "short" })); await expect(makeSolver(MIRA, "bare")).rejects.toThrow(/no posting/); json.mockResolvedValue(answer({ quote: "words that nobody wrote anywhere" })); await expect(makeSolver(MIRA, "j")).rejects.toThrow(/really shows/); const s = await makeSolver(MIRA, "j", "Riders get blamed for leaks"); expect(s.quote).toBe(""); await expect(makeSolver(OWNER, "j")).rejects.toThrow(/no longer/);
  });
  it("a tool being built or built is not swapped when they start again", async () => { json.mockResolvedValue(answer()); const s = await makeSolver(MIRA, "j"); applicationRepo.update(MIRA, "j", { solver: { ...s, tool: { ...s.tool, status: "built", link: "https://x.co/t" } } }); json.mockResolvedValue(answer({ tool: { ...answer().tool, name: "Something else" } })); expect((await makeSolver(MIRA, "j")).tool).toMatchObject({ name: "Leak board", status: "built" }); });
  const solver = (o: Partial<ProblemSolver["tool"]> = {}, k: ProblemSolver["kind"] = "product"): ProblemSolver => ({ ...(answer() as unknown as ProblemSolver), kind: k, studying: [], roadblocks: answer().roadblocks.map((r, i) => ({ ...r, id: `r${i}`, basis: i ? "would_try" : "done" })) as ProblemSolver["roadblocks"], madeAt: "", tool: { ...answer().tool, status: "idea", ...o } });
  const END = "\n\nYou know these far better than I do and may have solved them. If so, a referral would help. If not, is there one problem you would love somebody to work on?";
  it("what it may say about the tool follows where the tool stands", () => {
    expect(toolState(solver().tool)).toMatch(/only an IDEA/); expect(toolState(solver({ status: "building" }).tool)).toMatch(/never "I built"/); expect(toolState(solver({ status: "built", link: "https://x.co/t" }).tool)).toMatch(/do not claim a result[\s\S]*https:\/\/x\.co\/t/);
    for (const t of ["I built a small tool that shows leaks.", "I've made the Leak board for this.", "I have already created a prototype of it."]) expect(solverProblems(t.replace("already ", "") + END, solver({ status: "building" })), t).toHaveLength(1);
    expect(solverProblems("I am building a small tool that shows leaks. I built a brand for a food company." + END, solver({ status: "building" }))).toEqual([]); expect(solverProblems("I built the Leak board." + END, solver({ status: "built", link: "https://x.co/t" }))).toEqual(["The link to the tool is missing."]);
  });
  it("ends by asking for a problem in technical, product and research messages, with a question in others", () => {
    for (const k of ["technical", "product", "research"] as const) { expect(solverMessagePrompt(job("j"), solver({}, k), { channel: "email", from: "Mira", facts: "", signOff: "Mira" })).toMatch(/a referral[\s\S]*one good problem/); expect(solverProblems("Hello.\n\nCan we talk?", solver({}, k)).join()).toMatch(/asking for a problem/); }
    expect(solverMessagePrompt(job("j"), solver({}, "other"), { channel: "email", from: "Mira", facts: "", signOff: "Mira" })).not.toMatch(/one good problem/); expect(solverProblems("Hello.\n\nWhich is hardest?", solver({}, "other"))).toEqual([]); expect(solverProblems("I have been studying lids." + END, solver())).toHaveLength(1);
  });
  it("a message that claims too much is written again, and what stays wrong is shown", async () => {
    json.mockResolvedValue(answer()); await makeSolver(MIRA, "j"); const now = designer().experience.find(e => e.current || /present/i.test(e.tenure))!; json.mockResolvedValue({ claims: [] }); chat.mockResolvedValueOnce("Subject: Leaks\n\nI built the tool." + END).mockResolvedValueOnce(`Subject: Leaks\n\nI would build a tool \u2014 at ${now.company}, with 77 kitchens.` + END);
    const { solver: s, message: m } = await writeSolverMessage(MIRA, "j", "email", { name: "Ana Ray" }); expect(s.messages![0]).toEqual(m); expect(chat).toHaveBeenCalledTimes(2); expect(chat.mock.calls[1][0][0].content).toMatch(/It says the tool exists/); expect(m.draft).not.toContain("\u2014"); expect(m.toCheck.join()).toContain(now.company); expect(m.toCheck.join()).toContain("77"); expect(applicationRepo.getById(MIRA, "j")!.solver!.messages).toHaveLength(1);
  });
  it("says they are studying something only when their book shows it", async () => { saveGrowth(MIRA, "book", [{ id: "1", skill: "Material testing" }]); json.mockResolvedValue(answer()); const s = await makeSolver(MIRA, "j"); expect(s.studying).toEqual(["Material testing"]); });
  it("the older email and the founder pitch carry the same roadblocks and the same ending", () => {
    const angle = { problem: "p", whyItMatters: "w", quote: "q", source: { title: "t", url: "https://t.co" }, tool: { id: "x", name: "X", line: "l", links: {}, what: ["w"] }, bridge: "b", adapt: "a" } as unknown as OutreachAngle, a = job("j", { solver: solver() }), m = targetedOutreachPrompt("outreach-hm", "", designer(), a, undefined, angle), f = founderPitchPrompt("", designer(), a, angle);
    for (const t of [m, f]) { expect(t).toContain("Suppliers swap materials"); expect(t).toMatch(/one good problem/); expect(t).toMatch(/only an IDEA/); } expect(m.split("\nTASK\n")[0]).toContain("Suppliers swap materials"); expect(solverBlock(job("k"))).toBe(""); expect(targetedOutreachPrompt("outreach-hm", "", designer(), job("k"), undefined, angle)).not.toMatch(/ROADBLOCKS|one good problem/);
  });
});
