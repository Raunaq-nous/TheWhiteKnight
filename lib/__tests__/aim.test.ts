// Where to aim: the list of companies, the people who open them, and the weekly half hour.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
const { ai } = vi.hoisted(() => ({ ai: { next: null as unknown, prompt: "" } }));
vi.mock("../ai-client", async o => ({ ...(await o() as object), chatJSON: vi.fn(async (m: { content: string }[]) => { ai.prompt = m[0].content; return ai.next; }) }));
import { blanks, EMPTY, harsh, listText, newVersion, note, waysIn, week, type Aim, type Target } from "../aim";
import { flagsFor } from "../draft-flags";
import type { Contact } from "../contacts-store";
import { _resetDbForTesting } from "../server/db";
import { profileRepo } from "../server/repositories";
import { AimError, getAim, markVersion, proposeAim, saveAim, suggestCompanies } from "../server/services/aim-service";
import { setUserSingleton } from "../server/user-singletons";
import { CARRIED } from "../server/services/transfer";
import { buildProfileContext } from "../prompts";
import { student as makeStudent } from "./people-personas";

const student = makeStudent(); const A = "asha@example.org", B = "ben@example.org", NOW = new Date("2027-01-10T09:00:00Z"); let dir: string;
const t = (company: string, x: Partial<Target> = {}): Target => ({ id: company, company, group: "g", why: "", tier: "B", stage: "new", from: "you", addedAt: "2027-01-01", ...x });
const p = (name: string, company: string, x: Partial<Contact> = {}): Contact => ({ id: name, name, company, role: "other", source: "manual", tags: [], createdAt: "2027-01-01", applicationSlugs: [], ...x });
const aim = (x: Partial<Aim> = {}): Aim => ({ ...EMPTY, groups: [{ id: "g", name: "Small transport companies", role: "Engineer", why: [], mustHave: [], filters: "", ways: [], rate: {} }], ...x });
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "aim-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); _resetDbForTesting(); profileRepo.save(A, student); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; fs.rmSync(dir, { recursive: true, force: true }); });

describe("the list", () => {
  it("gets a new version only when its names change, and says what changed", () => {
    const one = newVersion(aim({ list: [t("Acme"), t("Bolt")] }), NOW); expect(one.versions).toHaveLength(1); expect(newVersion(one, NOW)).toBe(one);
    const two = newVersion({ ...one, list: [t("Acme"), t("Bolt", { out: { reason: "Role filled" } }), t("Coda")] }, NOW); expect(two.versions[1]).toMatchObject({ n: 2, added: ["Coda"], removed: ["Bolt"] });
  });
  it("shows the ones left out with a fair reason, never gossip", () => {
    const a = aim({ list: [t("Acme", { why: "They run buses" }), t("Bolt", { out: { reason: "Role filled last month", unless: "it opens again" } }), t("Coda", { out: { reason: "Toxic boss" } })] }), s = listText(a, "Asha", { out: true });
    expect(s).toContain("Acme: They run buses"); expect(s).toContain("would look again if it opens again"); expect(s).not.toContain("Coda"); expect(listText(a, "Asha")).not.toContain("Bolt"); expect(harsh("Not the scope I want")).toBe(false);
  });
});
describe("people and the week", () => {
  it("a way in is someone who works there, or who said they can open it", () => { const l = [p("Ana", "Acme Inc"), p("Bo", "Other", { opens: ["Acme"] }), p("Cy", "Bolt")]; expect(waysIn(t("Acme"), l).map(x => x.name)).toEqual(["Ana", "Bo"]); });
  it("names who is due, who drifts, open introductions, closed doors, and who has not seen the list", () => {
    const a = newVersion(aim({ list: [t("Acme", { tier: "A" }), t("Bolt", { tier: "C" })] }), NOW), w = week([p("Due", "X", { nextTouch: "2027-01-12" }), p("Later", "X", { nextTouch: "2027-03-01" }), p("Drift", "X", { lastContactedAt: "2026-12-01" }), p("Quiet", "X", { lastContactedAt: "2026-12-01", done: true }), p("New", "X", { introducedBy: "Due" }), p("Conn", "X", { knows: "connector" }), p("Saw", "X", { knows: "connector", sawList: 1 })], a, NOW);
    expect([w.due, w.drifting, w.intros, w.showList].map(l => l.map(x => x.name))).toEqual([["Due"], ["Drift"], ["New"], ["Conn"]]); expect(w.noWay.map(x => x.company)).toEqual(["Acme"]);
  });
  it("messages invent nothing: what is missing is a gap that warns until it is filled", () => {
    const m = note("start", aim(), { me: "Asha Rao", target: t("Acme") }), f = blanks(m); expect(f.length).toBeGreaterThan(1); expect(flagsFor(f, m, m)).toEqual(f); expect(flagsFor(f, m.replace(/\[[^\]]+\]/g, "x"), m)).toEqual([]);
    expect(blanks(note("list", aim({ list: [t("Acme")] }), { me: "Asha", to: "Ana Li" }))).toEqual([]);
    expect(note("list", aim({ list: [t("Acme")] }), { me: "Asha" })).toContain("  Acme"); // the list itself goes with the question
    for (const k of ["list", "recruiter", "start", "thanks", "intro", "link"] as const) expect(note(k, aim(), { me: "Asha" })).not.toMatch(/[\u2014\u2013]|undefined/);
  });
});
describe("kept on the server", () => {
  it("each person has their own, names once, bad input refused, versions kept here, and it is in the copy", () => {
    saveAim(A, { ...aim({ list: [t("Acme"), t("ACME"), t("Bolt", { website: "javascript:alert(1)" })] }), versions: [{ n: 99 }] }); expect(getAim(A).list.map(x => x.company)).toEqual(["Acme", "Bolt"]); expect(getAim(A).list[1].website).toBeUndefined(); expect(getAim(A).versions).toEqual([]);
    expect(markVersion(A).versions[0].n).toBe(1); expect(getAim(B)).toEqual(EMPTY); expect(() => saveAim(A, { list: "x" })).toThrow(AimError); expect(CARRIED).toContain("aim");
  });
  it("a proof with no words of theirs behind it is dropped", async () => {
    const own = buildProfileContext(student).split("\n").map(l => l.trim()).find(l => l.split(" ").length > 5)!.split(" ").slice(0, 7).join(" ");
    ai.next = { page: { line: "I help", strongest: [], jobs: [], proof: [{ text: "True one", from: own }, { text: "Invented", from: "led a bank through a merger" }], roles: [], notFor: [], blurb: "", headline: "", about: "" }, groups: [{ name: "Kind", role: "", why: [], mustHave: [], filters: "", ways: [] }] };
    const a = await proposeAim(A, "both", NOW); expect(a.page!.proof.map(x => x.text)).toEqual(["True one"]); expect(a.groups).toHaveLength(1);
  });
  it("a company stays only when seen hiring or its website answers, and never the current employer", async () => {
    profileRepo.save(A, { ...student, experience: [{ ...(student.experience[0] ?? {}), company: "Current Co", role: "Engineer", tenure: "2025 to present", current: true } as never] }); saveAim(A, aim({ list: [t("Acme")] }));
    setUserSingleton(A, "ai_role_search", { roles: [{ company: "Seen Hiring", title: "x" }] });
    const c = (company: string, website = "") => ({ company, website, why: "", tier: "B" }); ai.next = { companies: [c("Seen Hiring"), c("Real", "real.example"), c("Ghost", "ghost.example"), c("No Site"), c("Current Co", "current.example"), c("Acme", "acme.example")] };
    const r = await suggestCompanies(A, "g", NOW, async u => /real/.test(u)); expect(r.aim.list.map(x => x.company)).toEqual(["Acme", "Seen Hiring", "Real"]); expect(r.dropped).toEqual(["Ghost", "No Site"]); expect(r.aim.list[1].hiring).toBe(true);
    ai.next = { companies: [c("Ghost", "ghost.example")] }; await expect(suggestCompanies(A, "g", NOW, async () => false)).rejects.toThrow("could not be confirmed");
  });
});
