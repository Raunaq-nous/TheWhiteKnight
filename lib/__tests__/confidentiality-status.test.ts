// Item 8: a BLOCKED confidentiality status always names the term and the
// item; otherwise it is "ok". Item 3 (generation half): every profile item
// left out for a term is listed with that term, never silently.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

import { chatJSON } from "../ai-client";
import {
  termLabel, describeConfidentialityStatus, resumeConfidentialityHits, confidentialityExclusions, textHits, runConfidentialityGate, emDashItems,
} from "../resume-confidentiality";
import { generateResumeContent } from "../server/services/resume-generation-service";
import { fullStructureProfile } from "./fixtures/full-structure-profile";
import type { ResumeContent } from "../resume-schema";
import type { Application } from "../store";

const content = (over: Partial<ResumeContent> = {}): ResumeContent => ({
  name: "T", contactLine: "t@example.com", summary: "A consultant.",
  experience: [{ company: "Acme", role: "Manager", tenure: "2020 - Present", bullets: [{ sourceBulletId: "e1", text: "Led a study.", priority: 1 }] }],
  education: [{ institution: "MIT", degree: "B.S.", years: "2016", achievements: ["Led the satellite team — control systems."] }],
  skills: [{ category: "Strategy", items: ["Pricing"] }],
  ...over,
} as ResumeContent);

describe("the status names the term and the item, or says ok", () => {
  it("the em dash rule prints in words, never as a bare mark that looks empty", () => {
    expect(termLabel("—")).toBe("em dash (—)");
    expect(termLabel("nuclear utility")).toBe('"nuclear utility"');
  });

  it("ok when nothing blocks; BLOCKED lists every term with its item", () => {
    expect(describeConfidentialityStatus([])).toBe("ok");
    const hits = textHits("Delivered for a nuclear utility.", "bullet e9 (Acme)");
    expect(describeConfidentialityStatus(hits)).toBe('BLOCKED: "nuclear utility" in bullet e9 (Acme)');
  });

  it("an em dash is a repair the export makes, not a block; it is still reported with its item", () => {
    const r = resumeConfidentialityHits(content());
    expect(r.blocking).toEqual([]);
    expect(r.emDashRepairs).toEqual([expect.objectContaining({ label: "em dash (—)", where: "education or publication line", substitute: ", " })]);
    // The raw gate on unrepaired text is what used to print "BLOCKED —": the term was the em dash itself.
    expect(runConfidentialityGate("Led the satellite team — control systems.").blockedTerms).toEqual(["—"]);
  });

  it("a real forbidden term in a rendered item blocks and is named with that item", () => {
    const r = resumeConfidentialityHits(content({ education: [{ institution: "MIT", degree: "B.S.", years: "2016", achievements: ["Worked with a nuclear utility."] }] }));
    expect(describeConfidentialityStatus(r.blocking)).toBe('BLOCKED: "nuclear utility" in education or publication line');
  });
});

describe("exclusions are listed with their term", () => {
  it("every profile bullet, build, sector, skill and certification that breaks a rule is listed with the substitute", () => {
    const p = fullStructureProfile();
    p.experience[1] = { ...p.experience[1], bullets: `${p.experience[1].bullets}\nAdvised a nuclear utility on capital readiness.` };
    p.projects = [...p.projects, { id: "px", name: "PX Pulse", description: "A risk module.", stack: "", outcomes: "", repoUrl: "" }];
    p.sectorExperience = [...(p.sectorExperience ?? []), { id: "sx", sector: "Power", items: "Grid — storage" }];
    const ex = confidentialityExclusions(p);
    expect(ex).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "bullet", label: '"nuclear utility"', substitute: "green energy entity" }),
      expect.objectContaining({ kind: "build", where: 'build "PX Pulse"' }),
    ]));
    // Round 3, item 2: punctuation never excludes. The em-dash sector is not an exclusion; it is listed as a repair.
    expect(ex.some(x => x.kind === "sector")).toBe(false);
    expect(emDashItems(p)).toEqual(expect.arrayContaining([expect.objectContaining({ where: 'sector "Power"', substitute: ", " })]));
  });
});

describe("generation reports it, never silently", () => {
  beforeEach(() => vi.mocked(chatJSON).mockReset());

  it("the generation report lists the excluded bullet with its term, and the status is ok when the rendered resume is clean", async () => {
    const p = fullStructureProfile();
    p.experience[1] = { ...p.experience[1], bullets: `${p.experience[1].bullets}\nAdvised a nuclear utility on capital readiness.` };
    p.education = [{ ...p.education[0], achievements: "Led the satellite team — control systems." }];
    vi.mocked(chatJSON).mockImplementation((async (messages: { content: string }[]) => {
      if (!Array.isArray(messages)) return null;
      const prompt = messages[0].content;
      if (prompt.includes("Extract the TOP 5 requirements")) return { requirements: ["capital programs", "market entry", "AI tools"] };
      if (prompt.includes("Rewrite this resume profile summary")) return { summary: "Consultant with 10+ years of experience. Leads capital work in India. Builds AI tools." };
      return { summary: "Consultant with 10+ years of experience. Leads capital work in India. Builds AI tools.", bulletRanking: [] };
    }) as never);
    const app = { id: "a", slug: "a", company: "Acme", role: "Manager", jdRaw: "capital programs", jdParsed: { keyRequirements: ["capital programs"] }, contacts: [], interviews: [], reminders: [], resumeVersions: [], emailEvents: [] } as unknown as Application;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const r = await generateResumeContent(p, app, undefined, "consulting");
    const logged = log.mock.calls.map(c => String(c[0])).join("\n");
    log.mockRestore();
    expect(r.confidentiality.status).toBe("ok");
    expect(r.confidentiality.excluded).toEqual(expect.arrayContaining([expect.objectContaining({ label: '"nuclear utility"', kind: "bullet" })]));
    expect(r.confidentiality.emDashRepairs.length).toBeGreaterThan(0);
    expect(logged).toMatch(/confidentiality=ok excludedForTerms=1 emDashRepairs=1/);
    expect(logged).toMatch(/resume left out bullet e_\w+ \(Aranca\): "nuclear utility" \(substitute "green energy entity"\)/);
    expect(logged).not.toMatch(/BLOCKED\s*(—|$)/m);
  });
});

describe("round 3, item 2: punctuation never excludes content", () => {
  beforeEach(() => vi.mocked(chatJSON).mockReset());

  it("a build, a bullet and an education line with em dashes all render, repaired to \", \"; the reviewer sees the repaired text", async () => {
    const { resumeContentToMarkdown, assembleResume } = await import("../resume-structure");
    const { resumeTextAllowed } = await import("../resume-confidentiality");
    const p = fullStructureProfile();
    p.projects = [
      { id: "s1", name: "Solar Project Benchmarking Tool", description: "Benchmarks solar projects — capex, yield and schedule.", stack: "", outcomes: "", repoUrl: "", kind: "side_build", kindConfirmed: true },
      { id: "s2", name: "AI Proposal Builder", description: "Drafts proposals — scope, plan and price.", stack: "", outcomes: "", repoUrl: "", kind: "side_build", kindConfirmed: true },
      ...p.projects.map(x => ({ ...x, kindConfirmed: true })),
    ];
    p.experience[0] = { ...p.experience[0], bullets: `Led a grid study for a utility — covering 14 substations.\n${p.experience[0].bullets}` };
    p.education = [{ ...p.education[0], achievements: "Led the satellite team — control systems." }];
    expect(resumeTextAllowed("Benchmarks solar projects — capex, yield and schedule.")).toBe(true);
    expect(resumeTextAllowed("Advised a nuclear utility — on capital.")).toBe(false);

    const c = assembleResume({ profile: p, summary: "x", isTextAllowed: t => resumeTextAllowed(t) }).content;
    const names = c.projects!.map(x => x.name);
    expect(names).toEqual(expect.arrayContaining(["Solar Project Benchmarking Tool", "AI Proposal Builder"]));
    expect(c.projects!.find(x => x.name === "Solar Project Benchmarking Tool")!.description).toBe("Benchmarks solar projects, capex, yield and schedule.");
    const all = [...c.experience.flatMap(e => e.bullets.map(b => b.text)), ...(c.reserve ?? []).map(r => r.text)];
    expect(all).toContain("Led a grid study for a utility, covering 14 substations.");
    expect(c.education[0].achievements).toEqual(["Led the satellite team, control systems."]);
    const md = resumeContentToMarkdown(c);
    expect(md).not.toContain("—");
    expect(confidentialityExclusions(p).filter(x => x.label.includes("em dash"))).toEqual([]);
  });
});
