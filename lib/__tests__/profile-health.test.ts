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
      { id: "dup", company: "Global Strategy Consultancy", role: "Consultant", tenure: "2024 - 2025", location: "Gurugram", current: false, bullets: "" },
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
      "Global Strategy Consultancy | Consultant | 2024 - 2025",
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
    const dash = issues.find(i => i.message.includes("em dash"))!;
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
