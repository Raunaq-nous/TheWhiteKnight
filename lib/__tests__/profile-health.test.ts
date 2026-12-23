// Item 7: the profile health check lists what would make a resume wrong;
// nothing changes until a fix is applied.
import { describe, it, expect } from "vitest";
import { profileHealth, applyHealthFix } from "../profile-health";
import { fullStructureProfile } from "./fixtures/full-structure-profile";
import type { Profile } from "../profile";

const SAT = "Worked on the control system of a satellite during a student project, co-authoring published research papers.";

function messy(): Profile {
  const p = fullStructureProfile();
  return {
    ...p,
    headline: "Strategy consultant guiding high-stakes investment decisions for capital programs.",
    experience: [
      ...p.experience.map((e, i) => (i === 1 ? { ...e, bullets: `${e.bullets}\nShaped high-stakes investment decisions for a port operator board.\nAdvised a nuclear utility on capital readiness.` } : e)),
      // An unexpected sixth role: a second entry for an employer already in the profile.
      { id: "dup", company: "Global Strategy Consultancy & Company", role: "Consultant", tenure: "2024 - 2025", location: "Gurugram", current: false, bullets: "" },
    ],
    education: [{ ...p.education[0], achievements: `${SAT}\n${SAT.replace("co-authoring", "and co-authored")}\nLed the debate team — national finalist.` }],
    sectorExperience: [],
    github: "",
  };
}

describe("item 7: profile health check", () => {
  it("lists every role with company, title and dates, so an unexpected role is visible", () => {
    const r = profileHealth(messy());
    expect(r.roles.map(x => `${x.company} | ${x.title} | ${x.dates}`)).toEqual([
      "Global Strategy Consultancy and Company | Project Leader | Jun 2025 - Present",
      "Global Strategy Consultancy & Company | Consultant | 2024 - 2025",
      "Aranca | Engagement Lead, Growth Advisory | Mar 2022 - Jun 2025",
      "Evalueserve | Business Analyst, Insights and Intelligence | Oct 2020 - Nov 2021",
      "Tecnova India | Strategy Analyst | Jul 2019 - Oct 2020",
      "Madcue | Co-founder | Jun 2015 - Jan 2018",
    ]);
    expect(r.issues.filter(i => /^Two roles at Global Strategy Consultancy/.test(i.message))).toHaveLength(2);
  });

  it("reports unconfirmed project kinds with the proposal, and confirming one is a fix", () => {
    const p = messy();
    const issue = profileHealth(p).issues.find(i => i.kind === "project_kind" && i.message.includes("Capital Projects Intelligence Toolkit"))!;
    expect(issue.message).toContain("proposed employer tool (Global Strategy Consultancy and Company)");
    const fixed = applyHealthFix(p, issue.fix!);
    expect(fixed.projects.find(x => x.name === "Capital Projects Intelligence Toolkit")).toMatchObject({ kind: "employer_tool", employer: "Global Strategy Consultancy and Company", kindConfirmed: true });
    expect(profileHealth(fixed).issues.some(i => i.message.includes('Project "Capital Projects Intelligence Toolkit"'))).toBe(false);
  });

  it("reports duplicate or near-duplicate education lines, with a fix that removes the second", () => {
    const p = messy();
    const dup = profileHealth(p).issues.find(i => i.kind === "duplicate_line")!;
    expect(dup.message).toMatch(/satellite/);
    const fixed = applyHealthFix(p, dup.fix!);
    expect(fixed.education[0].achievements!.split("\n").filter(l => /satellite/.test(l))).toHaveLength(1);
  });

  it("reports a phrase repeated across bullets and the profile headline", () => {
    const r = profileHealth(messy());
    expect(r.issues.find(i => i.kind === "repeated_phrase" && i.message.includes("high-stakes investment decisions"))?.message)
      .toMatch(/Aranca bullet; profile headline|profile headline.*Aranca bullet/);
  });

  it("reports missing sector data and missing links", () => {
    const msgs = profileHealth(messy()).issues.filter(i => i.kind === "missing_data").map(i => i.message);
    expect(msgs).toEqual(expect.arrayContaining([expect.stringMatching(/^No sector experience/), "No GitHub link: the resume header leaves it out."]));
  });

  it("reports forbidden terms with the proposed substitute; applying it changes only that line", () => {
    const p = messy();
    const issues = profileHealth(p).issues.filter(i => i.kind === "forbidden_term");
    const nuclear = issues.find(i => i.message.includes('"nuclear utility"'))!;
    expect(nuclear.message).toContain('proposed: "Advised a green energy entity on capital readiness."');
    // Round 3, item 9: em dashes are listed on their own (punctuation, not a forbidden term).
    expect(issues.some(i => i.message.includes("em dash"))).toBe(false);
    const dash = profileHealth(p).issues.find(i => i.kind === "em_dash" && i.message.includes("debate team"))!;
    expect(dash.message).toContain('proposed: "Led the debate team, national finalist."');
    const fixed = applyHealthFix(applyHealthFix(p, nuclear.fix!), dash.fix!);
    expect(fixed.experience[1].bullets).toContain("Advised a green energy entity on capital readiness.");
    expect(fixed.education[0].achievements).toContain("Led the debate team, national finalist.");
    expect(fixed.experience[0]).toEqual(p.experience[0]);
  });

  it("is read-only: computing the report never changes the profile", () => {
    const p = messy();
    const before = JSON.stringify(p);
    profileHealth(p);
    expect(JSON.stringify(p)).toBe(before);
  });

  it("a clean profile has no duplicate, forbidden-term or missing-data issues", () => {
    const r = profileHealth(fullStructureProfile());
    expect(r.issues.filter(i => ["duplicate_engagement", "duplicate_line", "forbidden_term", "missing_data"].includes(i.kind))).toEqual([]);
  });
});

describe("round 3, item 5: the health check flags a shown role with no bullets", () => {
  it("flags it, with a one-click switch-off", () => {
    const p = fullStructureProfile();
    p.experience = [...p.experience, { id: "del", company: "Delbomblr Inc", role: "Business Consultant", tenure: "Feb 2018 - Jun 2019", location: "Delhi", current: false, bullets: "" }];
    const issue = profileHealth(p).issues.find(i => i.message.startsWith("Delbomblr Inc | Business Consultant"))!;
    expect(issue.message).toContain("has no bullets, so resumes leave it out");
    const fixed = applyHealthFix(p, issue.fix!);
    expect(fixed.experience.find(e => e.id === "del")!.excludeFromResume).toBe(true);
    expect(profileHealth(fixed).issues.some(i => i.message.startsWith("Delbomblr Inc | Business Consultant"))).toBe(false);
  });
});

describe("round 3, item 9: health check additions", () => {
  it("flags a missing years-of-experience field", () => {
    const p = { ...fullStructureProfile(), yearsOfExperience: "" };
    expect(profileHealth(p).issues.some(i => i.kind === "missing_data" && /^No years of experience/.test(i.message))).toBe(true);
    expect(profileHealth(fullStructureProfile()).issues.some(i => /^No years of experience/.test(i.message))).toBe(false);
  });

  it("lists every profile item containing an em dash, with the repaired text as a one-click fix", () => {
    const p = fullStructureProfile();
    p.projects = [...p.projects, { id: "sb", name: "Solar Project Benchmarking Tool", description: "Benchmarks solar projects \u2014 capex and yield.", stack: "", outcomes: "", repoUrl: "", kind: "side_build", kindConfirmed: true }];
    p.experience[0] = { ...p.experience[0], role: "Project Leader \u2014 Capital Projects" };
    const dashes = profileHealth(p).issues.filter(i => i.kind === "em_dash");
    expect(dashes.map(i => i.message.split(" contains")[0])).toEqual(expect.arrayContaining(['project "Solar Project Benchmarking Tool"', "title (Global Strategy Consultancy and Company)"]));
    const fix = dashes.find(i => i.message.startsWith('project "Solar'))!;
    expect(applyHealthFix(p, fix.fix!).projects.find(x => x.id === "sb")!.description).toBe("Benchmarks solar projects, capex and yield.");
  });

  it("lists every unconfirmed project kind with the evidence behind its proposal", () => {
    const p = fullStructureProfile();
    const issues = profileHealth(p).issues.filter(i => i.kind === "project_kind");
    const tool = issues.find(i => i.message.includes('"Capital Projects Intelligence Toolkit"'))!;
    expect(tool.message).toMatch(/Evidence: Global Strategy Consultancy and Company bullet: "Built the Capital Projects Intelligence Toolkit/);
    // A side-build proposal shows the closest bullet, so a tool described in other words can be corrected.
    const small = { ...fullStructureProfile(), experience: [{ id: "x", company: "Global Strategy Consultancy and Company", role: "Project Leader", tenure: "2025 - Present", location: "", current: true, bullets: "Built a capital spend dashboard for a regional utility board." }],
      projects: [{ id: "st", name: "Spend Tracker", description: "Tracks household spend each month with simple charts.", stack: "", outcomes: "", repoUrl: "" }] };
    const st = profileHealth(small).issues.find(i => i.kind === "project_kind")!;
    expect(st.message).toMatch(/proposed side build.*Evidence: closest bullet \(\d+% word overlap, below the match threshold\): Global Strategy Consultancy and Company, "Built a capital spend dashboard/);
  });
});
