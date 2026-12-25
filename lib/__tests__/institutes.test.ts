import { describe, it, expect, vi, afterEach } from "vitest";
import { indianDate, needsOf, parseIisc, parseIiserKolkata, parseIiserMohali, parseIiserPune, parseNitTrichy, readInstitute, parseDelhi, parseGuwahati, parseHyderabad, parseIiserTvm, parseKanpur, parseKharagpur, parseMadras } from "../server/services/collectors/institutes";
import { findAiRoles } from "../server/services/ai-role-search";
import { matchPlanJob, planFromProfile } from "../career-plan";
import { designer, student } from "./people-personas";

const NOW = new Date("2026-12-25T10:00:00Z"); afterEach(() => vi.unstubAllGlobals());
describe("what the institutes' lists say", () => {
  it.each([["31-12-2026", "2026-12-31"], ["15.12.2026", "2026-12-15"], ["04/01/2027", "2027-01-04"], ["01-Jan-2027", "2027-01-01"], ["06 January, 2027", "2027-01-06"], ["2026-12-31T00:00:00.000Z", "2026-12-31"], ["31-02-2027", null], ["Jan 05, 2027", "2027-01-05"], ["December 31 2026", "2026-12-31"], ["Rolling", null], [null, null]])("%s", (a, b) => expect(indianDate(a)).toBe(b));
  it("the degree each kind of post needs", () => { expect(needsOf("Junior Research Fellow")).toBe("degree"); expect(needsOf("Senior Research Fellow (SRF)")).toBe("postgrad"); expect(needsOf("Research Associate-I")).toBe("phd"); expect(needsOf("Project Scientist II")).toBe("phd"); expect(needsOf("Summer Research Intern")).toBeUndefined(); });
  it("reads each shape, drops closed ones, office posts and staff phone numbers", () => {
    const d = parseDelhi(JSON.stringify([{ AdvtNo: "A1", ProjectTitle: "AI for <b>rivers</b>", DeptCentre: "Computer Science", LastDate: "2027-01-04T00:00:00.000Z", WalkIn: "Yes", FilePath: "uploadsProjectPositions/f.pdf" }, { ProjectTitle: "Old", LastDate: "2025-03-26", FilePath: "x.pdf" }, { ProjectTitle: "Bad", LastDate: "2027-01-04", FilePath: "https://evil.com/x.pdf" }]), NOW);
    expect(d).toHaveLength(1); expect(d[0]).toMatchObject({ title: "Project position: AI for rivers, Computer Science", company: "IIT Delhi", closes: "2027-01-04", needs: "degree", url: "https://ird.iitd.ac.in/api/uploadsProjectPositions/f.pdf" }); expect(d[0].descriptionHtml).toMatch(/walk-in/);
    const g = parseGuwahati(JSON.stringify([{ designation: "JRF", projectTitle: "Quantum", deptIdProjectHODExceptOther: "Physics", applicationDeadline: "2026-12-30 17:30:00", advertisementPath: "uploads/a.pdf", piContactNumberContractual: "9999999999", empId: "someone" }]), NOW); expect(g).toHaveLength(1); expect(JSON.stringify(g)).not.toMatch(/9999999999|someone/);
    const k = parseKharagpur(JSON.stringify([{ designation: "Project Associate", project_title: "P", dept: "CSE", ref_no: "IIT/SRIC/R/A/1", desg_code: "D/1", last_date: "28-12-2026", essential_qualification: "B.Tech" }]), NOW); expect(k[0].url).toBe("https://erp.iitkgp.ac.in/SricWeb/tempJobExternalDetails.htm?ref_no=IIT%2FSRIC%2FR%2FA%2F1#D%2F1"); expect(k[0].descriptionHtml).toContain("B.Tech");
    const m = (title: string) => parseMadras(JSON.stringify({ data: { data: [{ positions: title, DepartmentName: "CS", announce_enddate: "01-Jan-2027", exp_required: "2", announce_file_url: "https://icandsr.iitm.ac.in/careers_api/x?a=1" }] } }), NOW); expect(m("Junior Research Fellow")[0].descriptionHtml).toMatch(/2 years of experience/); expect(m("Office Superintendent")).toEqual([]);
    expect(parseKanpur(`<tr><th>Post</th></tr><tr><td>JRF</td><td>Physics</td><td>Dr. X</td><td>24 December, 2026</td><td>06 January, 2027</td><td><a href="/dord/p.html">Details</a></td></tr>`, NOW)[0]).toMatchObject({ title: "JRF: Physics", url: "https://www.iitk.ac.in/dord/p.html", closes: "2027-01-06" });
    expect(parseHyderabad(`<tr><td>01-12-2026</td><td><a href="/a.pdf">Applications are invited for the position of Junior Research Fellow in AI</a></td><td>31-12-2026</td></tr>`, NOW)[0].title).toBe("Junior Research Fellow in AI");
    const t = (x: string) => parseIiserTvm(`<tr><td><a href="https://www.iisertvm.ac.in/openings/read/a">${x}</a></td><td>Project</td><td>2026-12-22</td><td>2026-12-31</td></tr>`, NOW); expect(t("Recruitment for the post of JRF on search")[0].title).toBe("JRF on search"); expect(t("List of shortlisted candidates for JRF")).toEqual([]);
  });
});
describe("the second set", () => {
  it("IISc, IISER Kolkata, IISER Pune and NIT Trichy, open posts only", () => {
    expect(parseIisc(`<tr><td>Project Associate</td><td>CSA</td><td><a href="/a.pdf">Click here</a></td><td>15.01.2027</td><td>Open</td></tr><tr><td>Research Associate</td><td>EE</td><td><a href="/b.pdf">x</a></td><td>15.01.2027</td><td>Closed</td></tr>`, NOW).map(j => [j.title, j.url])).toEqual([["Project Associate: CSA", "https://www.iisc.ac.in/a.pdf"]]);
    expect(parseIiserKolkata(`<tr><td>Walk-in interview for the position of Project Associate in Dept. of Biological Sciences</td><td>Prof. X</td><td>Biology</td><td>Walk-in-interview on 04.01.2027</td><td><a href="https://www.iiserkol.ac.in/a.pdf">x</a></td></tr>`, NOW)[0]).toMatchObject({ title: "Project Associate: Biology", closes: "2027-01-04" });
    const pune = (c: string) => `<div class="reference-id">1</div><a href="/opportunities/opening?id=1"> &quot;&#x92A;&#x930; / Project Associate-II&quot; </a>${c}<strong>Last Date</strong> Jan 05, 2027 </div>`; expect(parseIiserPune(pune(""), NOW)[0]).toMatchObject({ title: "Project Associate-II", closes: "2027-01-05" }); expect(parseIiserPune(pune('<div class="applications-closed">'), NOW)).toEqual([]);
    expect(parseNitTrichy(`<div data-due-date="01.01.2027"><h3 class="t"><a href="/home/other/jobs/A.pdf">Advertisement for the post of Junior Research Fellow (JRF) in the Department of Electrical Engineering, January 01, 2027</a></h3>`, NOW)[0]).toMatchObject({ title: "Junior Research Fellow (JRF): Electrical Engineering", closes: "2027-01-01" });
  });
  it("IISER Mohali: the date comes from each advert, and one without a date is left out", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(u.endsWith("list") ? `<tr><th><a href="/noticeportal/iiserm-project-openings/a">Walk-in interview for a JRF position in physics</a></th></tr><tr><th><a href="/noticeportal/iiserm-project-openings/b">Application for the position of Project Associate</a></th></tr>` : u.endsWith("/a") ? `<p>${"words ".repeat(90)} The last date for receiving applications is 5 January 2027.</p>` : `<p>${"words ".repeat(90)}</p>`)));
    const r = await readInstitute({ name: "Mohali test", url: "https://web.iisermohali.ac.in/list", parse: parseIiserMohali, pages: true, dates: true }, NOW); expect(r.jobs.map(j => [j.title, j.closes])).toEqual([["JRF position in physics", "2027-01-05"]]); expect(r.jobs[0].descriptionHtml).not.toContain("2999");
  });
});
describe("who sees them", () => {
  const p = planFromProfile(student()), m = (title: string, needs?: "degree" | "postgrad" | "phd", plan = p) => matchPlanJob({ title, hint: "research role", needs }, plan);
  it("a student sees the ones for later as later, and never one that needs a PhD or is another field", () => {
    expect(m("Research Intern: Machine learning, CS")).toMatchObject({ label: "Research", fit: 84 }); expect(m("JRF: Machine learning, CS", "degree")).toMatchObject({ label: "Research, after your degree", stretch: true }); expect(m("SRF: Machine learning", "postgrad")).toBeNull(); expect(m("Research Associate: Machine learning", "phd")).toBeNull(); expect(m("JRF: Cellulase enzymes, Biochemistry", "degree")).toBeNull();
    expect(m("JRF: Machine learning, CS", "degree", { ...p, stage: "early", kinds: undefined })!.stretch).toBeUndefined(); expect(m("JRF: Contract law and policy", "degree", { ...p, stage: "early", kinds: undefined, field: "Law" })).toBeTruthy(); expect(m("JRF: Polymer synthesis", "degree", { ...p, stage: "early", kinds: undefined, field: "Law" })).toBeNull();
  });
  it("only people who want research in India are shown them, and one failing is reported", async () => {
    const inst = [{ name: "IIT Test", url: "https://t.ac.in/x", parse: () => parseDelhi(JSON.stringify([{ ProjectTitle: "Machine learning systems", LastDate: "2099-01-04", FilePath: "f.pdf" }]), NOW) }, { name: "IIT Down", url: "https://t.ac.in/y", parse: () => { throw new Error("odd page"); } }]; vi.stubGlobal("fetch", vi.fn(async () => new Response("x")));
    const run = (who: ReturnType<typeof student>, places: string[]) => findAiRoles({ targets: [], profile: who, plan: { ...planFromProfile(who), places } }, {}, null, [], [], [], inst).then(r => r.search);
    const a = await run(student(), ["Bangalore"]); expect(a.roles[0]).toMatchObject({ company: "IIT Delhi", reach: "country", closes: "2099-01-04", needs: "degree" }); expect(a.boards.find(b => b.company === "IIT Down")!.error).toMatch(/odd page/); expect((await run(student(), ["Berlin, Germany"])).boards).toEqual([]); expect((await run(designer(), ["Mumbai"])).boards).toEqual([]);
  });
});
