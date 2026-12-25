import { describe, it, expect, vi, afterEach } from "vitest";
import { parseFresherFlow, parseInternScan, parseSpeedyApply, parseTivrin } from "../server/services/collectors/early-lists";
import { himalayasCollector } from "../server/services/collectors/himalayas";
import { findAiRoles, postingData } from "../server/services/ai-role-search";
import { extraBoards } from "../early-boards";
import { planFromProfile } from "../career-plan";
import { designer, student } from "./people-personas";

const NOW = new Date("2026-12-25T10:00:00Z");
afterEach(() => vi.unstubAllGlobals());

describe("open lists for people starting out", () => {
  it("reads each list, keeps what is recent, and drops links to sites that forbid it", () => {
    const t = (j: object, at = "2026-12-24") => parseTivrin(JSON.stringify({ updated_at: at, categories: [{ id: "internships", jobs: [{ employer: "Acme", title: "Dev <b>Intern</b>", location: "Bengaluru", work_mode: "On-site", job_type: "Internship", posted_on: "2026-12-23", url: "https://tivrin.com/jobs/1", ...j }] }] }), NOW);
    expect(t({})[0]).toMatchObject({ title: "Dev Intern", location: "Bengaluru, India", kindHint: "Internship internship", source: "open-list" });
    expect(t({ work_mode: "Remote" })[0]).toMatchObject({ remote: true, location: "Remote, India (Bengaluru)" }); expect(t({ posted_on: "2026-09-01" })).toEqual([]); expect(() => t({}, "2026-12-01")).toThrow(/not updated/);
    const s = (last_seen: string) => parseInternScan(JSON.stringify({ updated_at: "2026-12-25", jobs: [{ company: "C", title: "Intern", url: "https://x.y/1", locations: ["Pune, India"], country: "in", posted: "2026-12-20", last_seen }] }), NOW).length; expect(s("2026-12-24")).toBe(1); expect(s("2026-11-15")).toBe(0);
    const f = (x: object) => parseFresherFlow(JSON.stringify({ jobs: [{ title: "Ops Intern", company: "P", type: "INTERNSHIP", status: "PUBLISHED", locations: ["Mumbai", "India"], workMode: "REMOTE", applyLink: "https://p.co/1", addedAt: "2026-12-24T00:00:00Z", ...x }] }), NOW);
    expect(f({})[0]).toMatchObject({ remote: true, location: "Remote, Mumbai, India", kindHint: "internship" }); for (const bad of ["https://www.linkedin.com/jobs/1", "https://in.indeed.com/x", "javascript:alert(1)", "http://p.co"]) expect(f({ applyLink: bad }), bad).toEqual([]); expect(f({ status: "EXPIRED" })).toEqual([]);
  });
  it("reads tables by their headings", () => {
    const md = `### FAANG+\n| Company | Position | Location | Posting | Age |\n|---|---|---|---|---|\n| <a href="https://k.com"><strong>KLA</strong></a> | ML Intern | Chennai, India | <a href="https://k.jobs/1"><img src="x"/></a> | 3d |\n| <a href="https://o.com"><strong>Old</strong></a> | ML Intern | X | <a href="https://o.jobs/1"></a> | 90d |\n### Quant\n| Company | Position | Location | Salary | Posting | Age |\n|---|---|---|---|---|---|\n| <strong>Q</strong> | Quant Intern | Remote | $1 | <a href="https://q.jobs/1"></a> | 0d |`;
    expect(parseSpeedyApply(md, NOW, "internship").map(j => [j.company, j.title, j.location, j.url])).toEqual([["KLA", "ML Intern", "Chennai, India", "https://k.jobs/1"], ["Q", "Quant Intern", "Remote", "https://q.jobs/1"]]);
  });
  it("one is read for a student and not for a senior person, and a broken one is reported", async () => {
    const lists = [{ name: "Test list", url: "https://raw.x/1", parse: () => [{ title: "Software Engineer Intern", company: "Z", location: "Bengaluru, India", url: "https://z.co/1", source: "open-list" as const, kindHint: "internship" }] }, { name: "Broken list", url: "https://raw.x/2", parse: () => { throw new Error("not updated lately"); } }];
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x")));
    const run = (p: ReturnType<typeof student>) => findAiRoles({ targets: [], profile: p, plan: { ...planFromProfile(p), places: ["Bangalore"] } }, {}, null, [], [], lists, []);
    const a = (await run(student())).search; expect(a.roles[0]).toMatchObject({ reach: "here", inPlace: true, kinds: ["internship"] }); expect(a.boards.find(b => b.company === "Broken list")!.error).toMatch(/not updated/); expect((await run(designer())).search.boards).toEqual([]);
  });
});

describe("remote work and boards", () => {
  it("Himalayas is asked for the country and for work open to all", async () => {
    const urls: string[] = []; vi.stubGlobal("fetch", vi.fn(async (u: string) => { urls.push(u); return new Response(JSON.stringify({ jobs: [{ title: "Intern", companyName: "A", guid: "https://himalayas.app/1", employmentType: "Intern", locationRestrictions: ["India"] }] })); }));
    const r = await himalayasCollector.collect({ kinds: ["Intern", "Part Time"], country: "India" }); expect(r.jobs).toHaveLength(1); expect(r.jobs[0]).toMatchObject({ location: "India", remote: true, kindHint: "Intern" }); expect(urls).toHaveLength(2); expect(urls[0]).toMatch(/country=India.*employment_type=Intern%2CPart\+Time/); expect(urls[1]).toContain("worldwide=true");
  });
  it("adds boards by stage and country, never one the person already has or switched off", () => {
    const own = [{ id: "p", name: "Paytm", ats: "lever", atsTenant: "PayTM", enabled: false }] as never; const all = extraBoards(own, { young: true, india: true }); expect(all.some(t => t.name === "Paytm")).toBe(false); expect(new Set(all.map(t => t.id)).size).toBe(all.length); expect(extraBoards([], { young: false, india: false })).toEqual([]);
  });
});

describe("reading a posting a list only links to", () => {
  it("knows where the large hiring systems publish it", () => {
    const at = (u: string) => postingData(u)?.url;
    expect(at("https://kla.wd1.myworkdayjobs.com/en-US/ur/job/Chennai-India/AI-ML---Intern_2639579/apply")).toBe("https://kla.wd1.myworkdayjobs.com/wday/cxs/kla/ur/job/Chennai-India/AI-ML---Intern_2639579");
    expect(at("https://jobs.smartrecruiters.com/Acme/744000001-dev-intern")).toBe("https://api.smartrecruiters.com/v1/companies/Acme/postings/744000001"); expect(at("https://job-boards.greenhouse.io/cloudsek/jobs/6251277004")).toBe("https://boards-api.greenhouse.io/v1/boards/cloudsek/jobs/6251277004");
    expect(at("https://jobs.lever.co/paytm/0b1c2d3e-0000-4000-8000-000000000000/apply")).toBe("https://api.lever.co/v0/postings/paytm/0b1c2d3e-0000-4000-8000-000000000000?mode=json"); for (const no of ["https://tivrin.com/jobs/1", "https://evil.com/x.wd1.myworkdayjobs.com/a/job/b", "nonsense"]) expect(at(no)).toBeUndefined();
  });
});
