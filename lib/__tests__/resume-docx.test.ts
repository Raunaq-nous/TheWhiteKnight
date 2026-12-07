import { describe, it, expect } from "vitest";
import {
  buildDocxPlan, generateResumeDocxBuffer, selectDocxFormat,
  TWO_PAGE_SENIOR_CONSULTING_FORMAT, ONE_PAGE_DENSE_FORMAT,
  resolveExperienceBulletLabel, CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL,
} from "../resume-docx";
import type { ResumeContent } from "../resume-schema";
import { readDocxParagraphs } from "../resume-structure-check";

function baseContent(overrides: Partial<ResumeContent> = {}): ResumeContent {
  return {
    name: "Jordan Lee",
    contactLine: "jordan@example.com | 555-0100",
    summary: "Five years shipping AI products.",
    experience: [{
      company: "Acme AI", role: "Senior PM", tenure: "2021 - Present", location: "Remote",
      bullets: [
        { sourceBulletId: "e_1", text: "Led a 0-to-1 launch, increasing engagement by 32%.", priority: 1 },
        { sourceBulletId: "e_2", text: "Reduced churn by 18% through onboarding improvements.", priority: 2 },
      ],
    }],
    education: [{ institution: "MIT", degree: "B.S.", field: "Computer Science", years: "2014 - 2018" }],
    skills: [{ category: "Product", items: ["Roadmapping", "PRD writing"] }],
    projects: [],
    ...overrides,
  } as ResumeContent;
}

describe("buildDocxPlan", () => {
  it("starts with a header node carrying name/contact/links", () => {
    const plan = buildDocxPlan(baseContent({ links: [{ label: "LinkedIn", url: "linkedin.com/in/jordan" }] }));
    expect(plan[0]).toEqual({
      kind: "header",
      name: "Jordan Lee",
      contactLine: "jordan@example.com | 555-0100",
      links: [{ label: "LinkedIn", url: "linkedin.com/in/jordan" }],
    });
  });

  it("emits the Part B headings in the one order, for the sections with data", () => {
    const plan = buildDocxPlan(baseContent({
      projects: [{ sourceBulletId: "p_1", name: "Cost Tracker", description: "Built a capital spend dashboard." }],
      sectors: [{ sector: "Energy", items: ["Solar", "Nuclear"] }],
      certifications: [{ name: "PMP" }],
    }));
    const headings = plan.filter(n => n.kind === "heading").map(n => (n as { text: string }).text);
    expect(headings).toEqual(["PROFILE", "EXPERIENCE", "INDEPENDENT BUILDS", "SECTOR EXPERIENCE", "SKILLS AND CERTIFICATIONS", "EDUCATION AND PUBLICATIONS"]);
  });

  it("renders certifications as a Certifications line under SKILLS AND CERTIFICATIONS", () => {
    const plan = buildDocxPlan(baseContent({ certifications: [{ name: "PMP", issuer: "PMI" }] }));
    expect(plan).toContainEqual({ kind: "line", label: "Certifications", text: "PMP (PMI)" });
  });

  it("renders each role as 'Company | Title' left and 'Dates | Location' right, then bullets in priority order, with no scope line", () => {
    const plan = buildDocxPlan(baseContent());
    const i = plan.findIndex(n => n.kind === "roleLine");
    expect(plan[i]).toEqual({ kind: "roleLine", left: "Acme AI | Senior PM", right: "2021 - Present | Remote" });
    expect(plan[i + 1]).toMatchObject({ kind: "bullet", text: "Led a 0-to-1 launch, increasing engagement by 32%." });
    expect(plan[i + 2]).toMatchObject({ kind: "bullet", text: "Reduced churn by 18% through onboarding improvements." });
  });

  it("sorts bullets by priority even if the source array is out of order", () => {
    const content = baseContent({
      experience: [{
        company: "Acme AI", role: "PM", tenure: "2021", location: "",
        bullets: [
          { sourceBulletId: "e_2", text: "Second priority bullet.", priority: 2 },
          { sourceBulletId: "e_1", text: "First priority bullet.", priority: 1 },
        ],
      }],
    });
    const bullets = buildDocxPlan(content).filter(n => n.kind === "bullet").map(n => (n as { text: string }).text);
    expect(bullets).toEqual(["First priority bullet.", "Second priority bullet."]);
  });

  it("renders skills and sectors as one 'Label: items' line each", () => {
    const plan = buildDocxPlan(baseContent({ sectors: [{ sector: "Energy", items: ["Solar", "Nuclear"] }] }));
    expect(plan).toContainEqual({ kind: "line", label: "Product", text: "Roadmapping, PRD writing" });
    expect(plan).toContainEqual({ kind: "line", label: "Energy", text: "Solar, Nuclear" });
  });

  it("renders builds as bullets with the name bold, in order", () => {
    const plan = buildDocxPlan(baseContent({ projects: [{ sourceBulletId: "p_1", name: "Cost Tracker", description: "Built a capital spend dashboard." }] }));
    expect(plan).toContainEqual({ kind: "bullet", text: "Cost Tracker: Built a capital spend dashboard.", sourceBulletId: "p_1", boldPrefix: "Cost Tracker:" });
  });

  it("renders education as the degree line, then achievements, then publications", () => {
    const plan = buildDocxPlan(baseContent({
      education: [{ institution: "MIT", degree: "B.S.", field: "Computer Science", years: "2014 - 2018", achievements: ["Dean's list."] }],
      publications: [{ title: "A paper", publication: "A journal", year: "2020" }],
    }));
    const i = plan.findIndex(n => n.kind === "heading" && n.text === "EDUCATION AND PUBLICATIONS");
    expect(plan.slice(i + 1)).toEqual([
      { kind: "roleLine", left: "MIT | B.S. in Computer Science", right: "2014 - 2018" },
      { kind: "line", text: "Dean's list." },
      { kind: "line", text: "A paper, A journal, 2020" },
    ]);
  });

  it("omits a section entirely when its content is empty (no heading emitted for nothing)", () => {
    const plan = buildDocxPlan(baseContent({ summary: "" }));
    expect(plan.some(n => n.kind === "heading" && n.text === "PROFILE")).toBe(false);
  });

  it("an old draft's keyWins and sectionSequence are ignored: no Key Projects band", () => {
    const old = { ...baseContent(), keyWins: ["Closed a $10M deal."], sectionSequence: ["selectedImpact", "education"] } as unknown as ResumeContent;
    const plan = buildDocxPlan(old);
    expect(plan.some(n => "text" in n && /KEY PROJECTS|Closed a \$10M deal/.test(n.text))).toBe(false);
    expect(plan.filter(n => n.kind === "heading").map(n => (n as { text: string }).text)[0]).toBe("PROFILE");
  });
});

describe("generateResumeDocxBuffer", () => {
  it("produces a real .docx on A4 whose paragraphs read back in the structure", async () => {
    const buffer = await generateResumeDocxBuffer(baseContent({ links: [{ label: "Portfolio: example.com", url: "https://example.com", emphasis: true }, { label: "LinkedIn", url: "https://linkedin.com/in/x" }] }));
    expect(buffer.subarray(0, 2).toString("ascii")).toBe("PK");
    const JSZip = (await import("jszip")).default;
    const xml = await (await JSZip.loadAsync(buffer)).file("word/document.xml")!.async("string");
    expect(xml).toMatch(/<w:pgSz w:w="11906" w:h="16838"/);
    const paras = await readDocxParagraphs(buffer);
    expect(paras[2].text).toBe("Portfolio: example.com  |  LinkedIn");
    expect(paras[2].boldText).toBe("Portfolio: example.com");
    const role = paras.find(p => p.text.startsWith("Acme AI | Senior PM"))!;
    expect(role.text).toBe("Acme AI | Senior PM\t2021 - Present | Remote");
    expect(role.boldText).toBe("Acme AI");
  });
});

describe("docs/MASTER-PROFILE-SPEC.md Part 9 — exact two-format typography spec", () => {
  it("two-page senior consulting format matches the spec exactly", () => {
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.bodySize).toBe(18); // 9pt
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.smallSize).toBe(17);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.companyHeaderSize).toBe(21);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.sectionHeaderSize).toBe(22);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.subLabelSize).toBe(16);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.subLabelColor).toBe("666666");
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.nameSize).toBe(34);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.marginTwips).toEqual({ top: 620, right: 800, bottom: 620, left: 800 });
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.sectionSpacingBefore).toBe(70);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.sectionSpacingAfter).toBe(16);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.companySpacingBefore).toBe(44);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.companySpacingAfter).toBe(8);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.subLabelSpacingBefore).toBe(12);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.subLabelSpacingAfter).toBe(6);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.bulletSpacingAfter).toBe(12);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.bulletLineSpacing).toBe(250);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.bulletIndentLeft).toBe(220);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.bulletIndentHanging).toBe(140);
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.sectionBorder).toMatchObject({ size: 6, color: "111111", space: 2 });
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.companyBorder).toMatchObject({ size: 4, color: "999999", space: 6 });
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.linkColor).toBe("1155CC");
    expect(TWO_PAGE_SENIOR_CONSULTING_FORMAT.dateColor).toBe("555555");
  });

  it("one-page dense format matches the spec's explicit deltas exactly", () => {
    expect(ONE_PAGE_DENSE_FORMAT.bodySize).toBe(16); // 8pt
    expect(ONE_PAGE_DENSE_FORMAT.companyHeaderSize).toBe(19);
    expect(ONE_PAGE_DENSE_FORMAT.sectionHeaderSize).toBe(18);
    expect(ONE_PAGE_DENSE_FORMAT.marginTwips).toEqual({ top: 340, right: 580, bottom: 340, left: 580 });
    expect(ONE_PAGE_DENSE_FORMAT.bulletSpacingAfter).toBe(8);
    expect(ONE_PAGE_DENSE_FORMAT.bulletLineSpacing).toBe(200);
  });

  it("one-page dense format inherits everything the spec doesn't explicitly override from the two-page reference", () => {
    expect(ONE_PAGE_DENSE_FORMAT.nameSize).toBe(TWO_PAGE_SENIOR_CONSULTING_FORMAT.nameSize);
    expect(ONE_PAGE_DENSE_FORMAT.subLabelSize).toBe(TWO_PAGE_SENIOR_CONSULTING_FORMAT.subLabelSize);
    expect(ONE_PAGE_DENSE_FORMAT.linkColor).toBe(TWO_PAGE_SENIOR_CONSULTING_FORMAT.linkColor);
    expect(ONE_PAGE_DENSE_FORMAT.dateColor).toBe(TWO_PAGE_SENIOR_CONSULTING_FORMAT.dateColor);
  });

  it("selectDocxFormat always picks the two-page format: every mode is two pages", () => {
    expect(selectDocxFormat(2)).toBe(TWO_PAGE_SENIOR_CONSULTING_FORMAT);
    expect(selectDocxFormat(1)).toBe(TWO_PAGE_SENIOR_CONSULTING_FORMAT);
    expect(selectDocxFormat()).toBe(TWO_PAGE_SENIOR_CONSULTING_FORMAT);
  });
});

describe("experience sub-labels: stored categories, only on roles with both: spec Part 8/9", () => {
  function consultingContent(bullets: { text: string; priority: number; category?: "consulting_engagement" | "ai_build" }[]): ResumeContent {
    return baseContent({
      experience: [{
        company: "Global Strategy Consultancy", role: "Project Leader", tenure: "2025 - Present", location: "", subLabels: true,
        bullets: bullets.map((b, i) => ({ sourceBulletId: `b_${i}`, ...b })),
      }],
    });
  }

  const labels = (content: ResumeContent) => buildDocxPlan(content).filter(n => n.kind === "subLabel").map(n => (n as { text: string }).text);
  const GTM = "Led a go-to-market strategy for IT infrastructure and software solutions across India, covering AI-based product platform strategy and partner architecture.";

  it("the stored category decides; an untagged bullet is a consulting engagement, never a keyword guess", () => {
    expect(resolveExperienceBulletLabel({ sourceBulletId: "x", text: "Led a client workshop series.", priority: 1, category: "ai_build" })).toBe(AI_BUILDS_LABEL);
    expect(resolveExperienceBulletLabel({ sourceBulletId: "y", text: "Advised on a platform migration roadmap.", priority: 1, category: "consulting_engagement" })).toBe(CONSULTING_ENGAGEMENTS_LABEL);
    // e_1i7pney's shape: an engagement that mentions "AI-based" stays an engagement.
    expect(resolveExperienceBulletLabel({ sourceBulletId: "z", text: GTM, priority: 1 })).toBe(CONSULTING_ENGAGEMENTS_LABEL);
    expect(resolveExperienceBulletLabel({ sourceBulletId: "w", text: "Built an AI-first platform for document intelligence.", priority: 1, category: null })).toBe(CONSULTING_ENGAGEMENTS_LABEL);
  });

  const BOTH = [
    { text: "Built an AI-first platform for document intelligence.", priority: 1, category: "ai_build" as const },
    { text: "Built a scheduling agent for planners.", priority: 2, category: "ai_build" as const },
    { text: GTM, priority: 3 },
    { text: "Led a concept selection study for a national oil and gas company.", priority: 4 },
  ];

  it("labels a role whose switch is on, CONSULTING ENGAGEMENTS then AI BUILDS", () => {
    const content = consultingContent(BOTH);
    expect(labels(content)).toEqual([CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL]);
    expect(AI_BUILDS_LABEL).toBe("AI BUILDS");
    const bullets = buildDocxPlan(content).filter(n => n.kind === "bullet").map(n => (n as { text: string }).text);
    expect(bullets[0]).toBe(GTM); // the untagged GTM engagement sits under CONSULTING ENGAGEMENTS
  });

  it("no count rule: a switched-on role splits with one of each; a switched-off role is flat whatever its tags", () => {
    expect(labels(consultingContent(BOTH.slice(1)))).toEqual([CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL]); // 1 AI build, 2 consulting
    const off = consultingContent(BOTH);
    off.experience[0] = { ...off.experience[0], subLabels: false };
    expect(labels(off)).toEqual([]);
  });

  it("renders a single-category role flat, with no sub-label at all", () => {
    expect(labels(consultingContent([
      { text: "Led a concept selection study for a national oil and gas company.", priority: 1 },
      { text: GTM, priority: 2 },
    ]))).toEqual([]);
    expect(labels(consultingContent([
      { text: "Built an AI-first platform for document intelligence.", priority: 1, category: "ai_build" },
    ]))).toEqual([]);
  });

  it("a founder role follows its switch like any other role (off unless chosen)", () => {
    const content = consultingContent(BOTH);
    content.experience[0] = { ...content.experience[0], company: "Madcue", role: "Co-founder", subLabels: false };
    expect(labels(content)).toEqual([]);
  });

  it("applies per role, never per archetype (the plan takes no archetype)", () => {
    expect(buildDocxPlan(consultingContent(BOTH)).filter(n => n.kind === "subLabel")).toHaveLength(2);
  });
});

describe("selective bolding integration — generateResumeDocxBuffer", () => {
  it("still produces a valid .docx when bullet text has real bold matches", async () => {
    const content = baseContent({
      experience: [{
        company: "Global Strategy Consultancy and Company", role: "Project Leader", tenure: "2025 - Present", location: "",
        bullets: [{
          sourceBulletId: "b1",
          text: "Led a concept selection study for a national oil and gas company, building the evaluation framework that unlocked a $10 million investment.",
          priority: 1,
        }],
      }],
    });
    const buffer = await generateResumeDocxBuffer(content, "consulting", 2);
    expect(buffer.subarray(0, 2).toString("ascii")).toBe("PK");
  });
});
