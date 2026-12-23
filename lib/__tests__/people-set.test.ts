import { describe, it, expect, vi } from "vitest";
import { managerTitles, manualPeopleSearches, rankPeople, type FoundPerson } from "../people-set";
import { buildPeopleSet } from "../server/services/people-set-service";
import { getSeedProfile, type Profile } from "../profile";
import type { Application } from "../store";

const exp = (company: string, current = false) => ({ id: company, company, role: "x", tenure: "", location: "", current, bullets: "" });
const profile = { ...getSeedProfile(), name: "Test Person", location: "Mumbai", experience: [exp("Northwind", true), exp("Aranca")], education: [{ id: "e", institution: "Manipal Institute of Technology", degree: "BTech", years: "" }] } as unknown as Profile;
const p = (name: string, title: string, extra: Partial<FoundPerson> = {}): FoundPerson => ({ name, title, company: "Acme AI", linkedinUrl: `https://linkedin.com/in/${name.replace(/ /g, "")}`, source: "exa", confidence: "medium", ...extra });
const ctx = { profile, role: "AI Deployment Strategist", location: "Dubai" };

describe("people for a job", () => {
  const set = rankPeople([
    p("Boss Lady", "Head of Deployment", { location: "Dubai" }),
    p("Big Chief", "Chief Executive Officer"),
    p("Old Colleague", "Solutions Consultant", { text: "Experience: Aranca, 2019 to 2022" }),
    p("School Mate", "Deployment Strategist", { text: "Education: Manipal Institute of Technology" }),
    p("Peer One", "Deployment Strategist", { location: "Dubai" }),
    p("Peer Two", "Accountant"),
    p("Rec Ruiter", "Technical Recruiter", { text: "Aranca" }),
    p("Test Person", "Deployment Strategist"),
    p("Peer One", "Deployment Strategist"),
  ], ctx);
  it("picks who would run the team, not the CEO", () => expect(set.hiringManager?.name).toBe("Boss Lady"));
  it("puts shared background first, with a checkable reason, at most three", () => {
    expect(set.referrals.map(r => r.name)).toEqual(["Old Colleague", "School Mate", "Peer One"]);
    expect(set.referrals[0].connection).toBe("both worked at Aranca");
    expect(set.referrals[1].reasons).toContain("both studied at Manipal Institute of Technology");
  });
  it("never lists the person themselves, recruiters, or anyone with no reason", () => {
    const names = set.referrals.map(r => r.name);
    for (const n of ["Test Person", "Rec Ruiter", "Peer Two"]) expect(names).not.toContain(n);
  });
  it("does not send raw profile text to the browser", () => expect(JSON.stringify(set)).not.toContain("2019 to 2022"));
  it("says so when there are too few, or when a contact shares the current employer", () => {
    expect(rankPeople([], ctx).notes.join()).toMatch(/Only 0 likely referrals/);
    expect(rankPeople([p("A B", "Deployment Strategist", { text: "Northwind" })], ctx).notes.join()).toMatch(/current employer, Northwind/);
  });
  it("builds titles from the role, and LinkedIn searches to open by hand", () => {
    expect(managerTitles("Applied AI Architect")).toContain("Head of Applied AI");
    expect(decodeURIComponent(manualPeopleSearches("Acme AI", profile)[1].url)).toContain('"Acme AI" "Aranca"');
  });
});

describe("the search behind it", () => {
  const app = { company: "Acme AI", role: "Deployment Strategist", location: "Dubai" } as Application;
  it("asks for shared employers and schools, keeps people at the company, and survives one provider failing", async () => {
    const exa = vi.fn(async (q: string) => q.includes("Aranca") ? [{ id: "1", url: "https://linkedin.com/in/a", title: "Ann Ray - Strategist at Acme AI | LinkedIn", text: "Acme AI. Aranca." }, { id: "2", url: "https://linkedin.com/in/b", title: "Bo - Analyst at Other Co | LinkedIn", text: "Aranca" }] : []);
    const apollo = vi.fn(async () => { throw Object.assign(new Error("x"), { status: 403 }); });
    const set = await buildPeopleSet(app, profile, { exaApiKey: "k", apolloApiKey: "k2" }, { exa: exa as never, apollo: apollo as never }, {});
    expect(set.referrals.map(r => r.name)).toEqual(["Ann Ray"]);
    expect(set.notes.join()).toMatch(/Apollo: the plan doesn't include API access/);
    expect(JSON.stringify(exa.mock.calls)).not.toContain("Test Person");
  });
  it("says what is missing when no key is set", async () => {
    await expect(buildPeopleSet(app, profile, {}, { exa: vi.fn() as never, apollo: vi.fn() as never }, {})).rejects.toThrow(/Exa or Apollo key/);
  });
});
