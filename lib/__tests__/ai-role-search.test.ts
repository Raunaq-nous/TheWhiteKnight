import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { matchAiRole } from "../ai-roles";
import { findAiRoles, isInPlace } from "../server/services/ai-role-search";
import { ashbyCollector, greenhouseCollector, leverCollector } from "../server/services/collectors";
import { parseHiringComment } from "../server/services/collectors/hackernews";
import { DEFAULT_COMPANY_TARGETS, AI_DEPLOYERS, MOVED_BOARDS, withMovedBoards, withAddedTargets, type CompanyTarget } from "../company-targets";
import { getSeedProfile } from "../profile";

const ai = { aiCompany: true }, other = { aiCompany: false };

describe("which titles are AI deployment, strategy or transformation work", () => {
  it("keeps the titles companies really use", () => {
    for (const t of ["AI Deployment Strategist", "Deployment Lead - UAE", "Strategist Lead, Agent Development (Singapore)", "Head of AI Transformation, APAC", "Applied AI Architect", "Manager, AI Outcomes Leads", "Engagement Manager - Dubai", "Forward Deployed Banker"]) {
      expect(matchAiRole(t, ai)?.fit, t).toBeGreaterThanOrEqual(80);
    }
  });
  it("drops look-alikes, and ranks hands-on engineering last", () => {
    for (const t of ["Content Strategist", "Pricing Strategist", "Applied AI Recruiter", "Capacity Deployment Lead - Data Center Operations", "Software Engineer", "AI Transformation Intern"]) expect(matchAiRole(t, ai), t).toBeNull();
    expect(matchAiRole("Forward Deployed Software Engineer", ai)!.fit).toBeLessThanOrEqual(45);
  });
  it("outside AI companies the title itself must say AI", () => {
    expect(matchAiRole("Engagement Manager", other)).toBeNull();
    expect(matchAiRole("AI Transformation Lead, Marketing", other)?.family).toBe("ai_transformation");
  });
});

describe("places", () => {
  const p = { location: "Mumbai", locationsOpenTo: "India, Dubai, Singapore" };
  it("reads remote roles by the country they name", () => {
    expect(isInPlace("Delhi, India", p)).toBe(true);
    expect(isInPlace("London; Dubai", p)).toBe(true);
    expect(isInPlace("Remote", p)).toBe(true);
    expect(isInPlace(undefined, p)).toBe(true);
    expect(isInPlace("Remote - US", p)).toBe(false);
    expect(isInPlace("Indianapolis", p)).toBe(false);
  });
  it("'Remote' in the profile does not open every country's remote jobs", () => {
    for (const locationsOpenTo of ["India, Dubai, Remote", "Remote (India), Dubai", "Remote"]) {
      const q = { location: "Mumbai", locationsOpenTo };
      expect(isInPlace("Remote - US", q), locationsOpenTo).toBe(false);
      expect(isInPlace("Boston, MA; Remote-Friendly, United States", q), locationsOpenTo).toBe(false);
      expect(isInPlace("Remote", q), locationsOpenTo).toBe(true);
      expect(isInPlace("Mumbai, India", q), locationsOpenTo).toBe(true);
    }
    expect(isInPlace("Remote - US", { location: "", locationsOpenTo: "Remote (Global)" })).toBe(true);
  });
});

describe("company boards", () => {
  const original = global.fetch;
  const mock = vi.fn();
  beforeEach(() => { mock.mockReset(); global.fetch = mock as unknown as typeof fetch; });
  afterEach(() => { global.fetch = original; });

  it("reads every Ashby location, and skips unlisted postings", async () => {
    mock.mockResolvedValue({ ok: true, json: async () => ({ jobs: [
      { title: "Applied AI Architect", location: "Delhi, India", secondaryLocations: [{ location: "Mumbai, India" }], workplaceType: "Hybrid", isRemote: true, jobUrl: "https://jobs.ashbyhq.com/openai/1", isListed: true },
      { title: "Hidden", location: "X", jobUrl: "https://jobs.ashbyhq.com/openai/2", isListed: false },
    ] }) });
    const r = await ashbyCollector.collect({ tenant: "openai", companyName: "OpenAI" });
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]).toMatchObject({ location: "Delhi, India; Mumbai, India", remote: false });
  });
  it("a board that is not there is an error, never zero jobs in silence", async () => {
    mock.mockResolvedValue({ ok: false, status: 404 });
    for (const c of [ashbyCollector, greenhouseCollector, leverCollector]) expect((await c.collect({ tenant: "gone" })).error).toMatch(/no \w+ board called "gone"/);
  });
});

describe("targets", () => {
  it("no default target points at a board known to be dead", () => {
    for (const t of DEFAULT_COMPANY_TARGETS) expect(MOVED_BOARDS[t.id]?.from, t.id).not.toBe(`${t.ats}:${t.atsTenant ?? ""}`);
    expect(new Set(DEFAULT_COMPANY_TARGETS.map(t => t.id)).size).toBe(DEFAULT_COMPANY_TARGETS.length);
  });
  it("a saved list is repointed, keeps the person's own edits, and gains the new companies once", () => {
    const base = DEFAULT_COMPANY_TARGETS.find(t => t.id === "mistral")!;
    const saved: CompanyTarget[] = [{ ...base, atsTenant: "mistral", enabled: false }, { ...base, id: "cohere", ats: "ashby", atsTenant: "my-own-edit" }, { ...base, id: "uber", ats: "greenhouse", atsTenant: "uber" }];
    const [m, c, u] = withMovedBoards(saved);
    expect(m).toMatchObject({ ats: "ashby", atsTenant: "mistral.ai", enabled: false });
    expect(c.atsTenant).toBe("my-own-edit");
    expect(u).toMatchObject({ ats: "custom" }); expect(u.atsTenant).toBeUndefined();
    expect(withAddedTargets(saved, []).length).toBe(3 + AI_DEPLOYERS.length);
    expect(withAddedTargets(saved, AI_DEPLOYERS.map(t => t.id))).toHaveLength(3);
  });
});

describe("the search", () => {
  const target = (id: string, sector: CompanyTarget["sector"]): CompanyTarget => ({ id, name: id, region: ["global"], sector, ats: "ashby", atsTenant: id, careersUrl: "https://x.test", enabled: true });
  it("ranks roles in place first, reports each board, and survives a failing one", async () => {
    const collector = { name: "ashby", collect: async ({ tenant }: { tenant?: string }) => tenant === "down" ? { jobs: [], error: "HTTP 500" } : { jobs: [
      { title: "Deployment Strategist", location: "New York", url: `https://${tenant}/ny`, source: "ashby" as const },
      { title: "Applied AI Architect", location: "Dubai", url: `https://${tenant}/dxb`, source: "ashby" as const },
      { title: "Accountant", location: "Dubai", url: `https://${tenant}/acc`, source: "ashby" as const },
    ] } };
    const { search } = await findAiRoles({ targets: [target("acme", "ai-emerging"), target("down", "ai-emerging")], profile: { ...getSeedProfile(), location: "", locationsOpenTo: "Dubai" } }, { ashby: collector }, null);
    expect(search.roles.map(r => [r.title, r.inPlace])).toEqual([["Applied AI Architect", true], ["Deployment Strategist", false]]);
    expect(search.boards.find(b => b.company === "down")?.error).toBe("HTTP 500");
  });
});

describe("one role posted several times", () => {
  it("is listed once, by its posting in the person's places", async () => {
    const job = (location: string, url: string) => ({ title: "Deployment Strategist", location, url, source: "ashby" as const });
    const target = { id: "acme", name: "Acme", region: ["global"], sector: "ai-emerging", ats: "ashby", atsTenant: "acme", careersUrl: "https://x.test", enabled: true } as CompanyTarget;
    const { search } = await findAiRoles({ targets: [target], profile: { ...getSeedProfile(), location: "", locationsOpenTo: "India" } }, { ashby: { name: "ashby", collect: async () => ({ jobs: [job("London", "u1"), job("India", "u2"), job("Remote - India", "u3")] }) } }, null);
    expect(search.roles).toHaveLength(1);
    expect(search.roles[0]).toMatchObject({ location: "India", inPlace: true, otherPostings: 2 });
  });
});

describe("Hacker News postings", () => {
  it("reads 'Company | Role | Location' and skips anything else", () => {
    const [j] = parseHiringComment("Acme AI (YC W25) | Forward Deployed Strategist | Dubai or REMOTE | Full-time | https://acme.ai<p>We build agents.", 7, "2026-12-01");
    expect(j).toMatchObject({ company: "Acme AI", title: "Forward Deployed Strategist", location: "Dubai or REMOTE", url: "https://news.ycombinator.com/item?id=7", source: "hackernews" });
    expect(parseHiringComment("Is anyone hiring in Lisbon?", 8)).toEqual([]);
  });
});
