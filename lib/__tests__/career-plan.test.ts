import { describe, it, expect } from "vitest";
import { bucketsFromPlan, inferRoleType, inferStage, levelFits, matchPlanTitle, planFromProfile, planFromProposal, careerPlanPrompt } from "../career-plan";
import { applyAnswers, startQuestions } from "../start-questions";
import { resolveYearsClaim, detectResumeArchetype } from "../resume-archetype";
import { assembleResume, buildResumePlan, headingOrderFor, layoutFor } from "../resume-structure";
import { evidenceFor } from "../resume-skills";
import { runFormatGate } from "../resume-format-gate";
import { student, designer } from "./people-personas";
import type { Application } from "../store";

const NOW = new Date("2026-12-24");
const bare = <T extends { stage?: unknown }>(p: T) => ({ ...p, stage: undefined });

describe("where someone is in their career", () => {
  it("reads it from their history", () => {
    expect(inferStage(bare(student()), NOW)).toBe("student");
    expect(inferStage(bare(designer()), NOW)).toBe("lead");
    expect(inferStage({ ...bare(designer()), headline: "Designer", yearsOfExperience: "", experience: [{ ...designer().experience[1], tenure: "2024 - 2026" }] }, NOW)).toBe("early");
    // An old degree does not make a student, and an internship is not a career.
    expect(inferStage({ ...bare(student()), headline: "", education: [{ ...student().education[0], years: "2020 - 2024" }], experience: [{ ...student().experience[0], role: "Software Intern", tenure: "2019 - 2024" }] }, NOW)).toBe("early");
  });
  it("knows the field", () => { expect(inferRoleType({ ...student(), roleType: undefined })).toBe("engineering"); expect(inferRoleType({ ...designer(), roleType: undefined })).toBe("creative"); });
});

describe("matching a job title to a plan", () => {
  const s = planFromProfile(student(), NOW), d = planFromProfile(designer(), NOW);
  it("gives a student internships and first jobs only", () => {
    for (const t of ["Software Engineering Internship, Summer 2027", "Backend Developer Intern", "Software Engineer, New Grad", "SDE Intern", "Graduate Software Engineer"]) expect(matchPlanTitle(t, s), t).not.toBeNull();
    for (const t of ["Software Engineer", "Senior Software Engineer", "Marketing Intern", "Internal Tools Software Engineer", "Head of Engineering"]) expect(matchPlanTitle(t, s), t).toBeNull();
  });
  it("gives a head of design leadership in design and brand", () => {
    for (const t of ["Head of Design", "Head of Brand Design", "Creative Director, Campaigns", "Art Director", "Design Director"]) expect(matchPlanTitle(t, d), t).not.toBeNull();
    for (const t of ["Design Intern", "Head of Chip Design", "Head of Sales", "Junior Art Director", "Software Engineer"]) expect(matchPlanTitle(t, d), t).toBeNull();
  });
  it("neither is offered the owner's roles", () => {
    for (const t of ["AI Deployment Strategist", "Applied AI Architect", "Engagement Manager"]) { expect(matchPlanTitle(t, s)).toBeNull(); expect(matchPlanTitle(t, d)).toBeNull(); }
  });
  it("levels", () => { expect(levelFits("Senior Designer", "early")).toBe(false); expect(levelFits("Designer", "early")).toBe(true); expect(levelFits("Principal Designer", "mid")).toBe(false); });
  it("a proposal is cleaned, and an empty one keeps the profile's own plan", () => {
    expect(planFromProposal({ field: "", paths: [], companies: [{ name: "X", website: "javascript:alert(1)", why: "" }] }, d)).toMatchObject({ paths: d.paths, companies: [] });
    const p = planFromProposal({ field: "Brand", paths: [{ label: "Brand lead", titles: ["Head of Brand", " Head of Brand "], exclude: ["sales"], keywords: [], why: "Led Papaya Labs." }], companies: [{ name: "Acme", website: "https://acme.com", why: "w" }] }, d);
    expect(p.paths[0].titles).toEqual(["Head of Brand"]);
    expect(bucketsFromPlan(p)[0]).toMatchObject({ name: "Brand lead", titlesMatch: ["head of brand"], targetCompanies: ["Acme"] });
    expect(careerPlanPrompt("x", "lead", { wants: "", avoids: "", places: [], remote: true })).not.toContain("\u2014");
  });
});

describe("questions", () => {
  it("asks a student when they can start, and a designer about thin roles; answers keep their words", () => {
    expect(startQuestions(student(), "student").map(q => q.id)).toEqual(expect.arrayContaining(["available", "permit", "role-x1"]));
    const q = startQuestions(designer(), "lead");
    expect(q.map(x => x.id)).toEqual(["role-x2", "permit"]);
    const p = applyAnswers(designer(), q, { "role-x2": "- Ran 12 brand launches\nHired two designers", permit: "India" });
    expect(p.experience[1].bullets.split("\n").slice(1)).toEqual(["Ran 12 brand launches", "Hired two designers"]);
    expect(p.voiceNotes).toContain("India");
  });
  it("builds roles from a list when there is no resume", () => {
    const blank = { ...designer(), experience: [], yearsOfExperience: "" };
    const q = startQuestions(blank, "lead");
    const p = applyAnswers(blank, q, { roles: "Head of Design, Papaya Labs, 2022 to now, Mumbai\nArt Director, Studio Kite, 2016 to 2022", years: "10" });
    expect(p.experience.map(e => [e.role, e.company, e.current])).toEqual([["Head of Design", "Papaya Labs", true], ["Art Director", "Studio Kite", false]]);
    expect(p.yearsOfExperience).toBe("10");
  });
});

describe("resumes follow the person, not the owner's rules", () => {
  const app = (role: string) => ({ role, company: "Acme", jdRaw: "6-8 years of experience", location: "" }) as unknown as Application;
  it("years: a student claims none, a designer their own, never the owner's table", () => {
    expect(resolveYearsClaim(student(), app("AI Engineer Intern"), "ai_ml_engineering").years).toBe("");
    expect(resolveYearsClaim(designer(), app("Head of Design"), "design").years).toBe("10");
    expect(resolveYearsClaim({ yearsOfExperience: "" }, { ...app("x"), jdRaw: "" }, "consulting").years).toBe("10+");
  });
  it("a short skill such as Go is kept when the work shows it, and dropped when it does not", () => {
    expect(evidenceFor("Go", [{ sourceBulletId: "b", text: "Built in React and Go." }])).toBe("b");
    expect(evidenceFor("Go", [{ sourceBulletId: "b", text: "Ready to go live" }])).toBeNull();
    expect(assembleResume({ profile: student(), summary: "x" }).content.skills[0].items).toEqual(expect.arrayContaining(["Go", "Rust", "React"]));
  });
  it("a design job is written for design", () => { expect(detectResumeArchetype(designer(), app("Head of Brand Design"))).toBe("design"); });
  it("a student's education and projects come first; a designer has selected work; nobody gets the owner's labels", () => {
    const heads = (p: ReturnType<typeof student>) => { const { content } = assembleResume({ profile: p, summary: "One. Two. Three." }); expect(runFormatGate(content).hardFailures.filter(f => f.location === "structure")).toEqual([]); return buildResumePlan(content).filter(n => n.kind === "heading").map(n => (n as { text: string }).text); };
    expect(heads(student()).slice(0, 4)).toEqual(["PROFILE", "EDUCATION", "PROJECTS", "EXPERIENCE"]);
    expect(heads(designer())).toEqual(expect.arrayContaining(["SELECTED WORK"]));
    expect(JSON.stringify([heads(student()), heads(designer())])).not.toMatch(/INDEPENDENT BUILDS|CONSULTING/);
    expect(layoutFor({})).toBe("standard");
    expect(headingOrderFor()).toEqual(["PROFILE", "EXPERIENCE", "INDEPENDENT BUILDS", "SECTOR EXPERIENCE", "SKILLS AND CERTIFICATIONS", "EDUCATION AND PUBLICATIONS"]);
  });
});
