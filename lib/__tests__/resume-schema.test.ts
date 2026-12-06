/**
 * Regression tests: ResumeContentSchema's optional fields must tolerate an
 * explicit null (not just a missing key) — same "expected string, received
 * null" bug class as AFScoreResultSchema.archetype.secondary. Also confirms
 * normalizeResumeContent/resumeContentToMarkdown don't crash on null values.
 */
import { describe, it, expect } from "vitest";
import { ResumeContentSchema, normalizeResumeContent, resolveSectionSequence, ResumeContent, formatDegreeLine } from "../resume-schema";
import { resumeContentToMarkdown, RESUME_HEADINGS } from "../resume-structure";

function baseResumeContent(): unknown {
  return {
    name: "Jordan Lee",
    contactLine: "jordan@example.com | 555-0100 | Remote",
    summary: "Five years shipping products.",
    sectionOrder: "experience-first",
    experience: [
      {
        company: "Acme",
        role: "PM",
        tenure: "2022 - Present",
        location: null,
        bullets: [{ sourceBulletId: "e_base1", text: "Shipped a thing", priority: 1 }],
      },
    ],
    education: [
      {
        institution: "State University",
        degree: "B.S.",
        field: null,
        years: "2014 - 2018",
        gpa: null,
        achievements: null,
      },
    ],
    skills: [{ category: "Core", items: ["SQL", "Python"] }],
    projects: null,
    certifications: null,
    leadership: null,
    links: null,
    keyWins: null,
    targetPriorities: null,
    sectionSequence: null,
  };
}

describe("ResumeContentSchema nullable optional fields", () => {
  it("accepts null for experience[].location", () => {
    const result = ResumeContentSchema.safeParse(baseResumeContent());
    expect(result.success).toBe(true);
  });

  it("accepts null for education[].field/gpa/achievements", () => {
    const result = ResumeContentSchema.safeParse(baseResumeContent());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.education[0].field).toBeNull();
      expect(result.data.education[0].gpa).toBeNull();
      expect(result.data.education[0].achievements).toBeNull();
    }
  });

  it("accepts null for top-level projects/certifications, and strips the removed leadership field", () => {
    const result = ResumeContentSchema.safeParse(baseResumeContent());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.projects).toBeNull();
      expect(result.data.certifications).toBeNull();
      expect((result.data as Record<string, unknown>).leadership).toBeUndefined();
    }
  });

  it("still accepts these fields omitted entirely", () => {
    const input = baseResumeContent() as any;
    delete input.projects;
    delete input.certifications;
    delete input.leadership;
    delete input.education[0].field;
    delete input.education[0].gpa;
    delete input.education[0].achievements;
    delete input.experience[0].location;
    const result = ResumeContentSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("still accepts real values for these fields", () => {
    const input = baseResumeContent() as any;
    input.experience[0].location = "Remote";
    input.education[0].field = "Computer Science";
    input.education[0].gpa = "3.8";
    input.education[0].achievements = ["Dean's list"];
    input.projects = [{ sourceBulletId: "p_side", name: "Side Project", description: "A thing I built" }];
    input.certifications = [{ name: "AWS Certified" }];
    input.leadership = ["Led the campus coding club"];
    const result = ResumeContentSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("normalizeResumeContent and resumeContentToMarkdown don't crash on an all-null-optionals resume", () => {
    const parsed = ResumeContentSchema.parse(baseResumeContent()) as ResumeContent;
    expect(() => normalizeResumeContent(parsed)).not.toThrow();
    expect(() => resumeContentToMarkdown(parsed)).not.toThrow();
    const md = resumeContentToMarkdown(parsed);
    expect(md).toContain("Jordan Lee");
    expect(md).not.toContain("Leadership");
    expect(md).not.toContain("Key Wins");
    expect(md).not.toContain("Key Projects");
  });

  it("accepts real values for links/keyWins/targetPriorities/sectionSequence", () => {
    const input = baseResumeContent() as any;
    input.links = [{ label: "LinkedIn", url: "linkedin.com/in/jordan" }];
    input.keyWins = ["Closed a $10M deal"];
    input.targetPriorities = ["capital projects", "cost optimization"];
    input.sectionSequence = ["summary", "keyWins", "experience", "education", "skills"];
    const result = ResumeContentSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("an old draft's stamped sectionSequence, sectionOrder and keyWins still parse and are dropped (no migration)", () => {
    const input = baseResumeContent() as any;
    input.sectionSequence = ["summary", "not-a-section"];
    input.keyWins = ["Closed a $10M deal"];
    input.keyWinIds = ["e_x"];
    const result = ResumeContentSchema.safeParse(input);
    expect(result.success).toBe(true);
    if (result.success) {
      const d = result.data as Record<string, unknown>;
      expect(d.sectionSequence).toBeUndefined();
      expect(d.sectionOrder).toBeUndefined();
      expect(d.keyWins).toBeUndefined();
      expect(d.keyWinIds).toBeUndefined();
    }
  });
});

// PROBLEM 5: "B.Tech in Mechanical Engineering in Mechanical Engineering" —
// field was appended even when already embedded in degree.
describe("formatDegreeLine", () => {
  it("does not duplicate the field when it is already embedded in degree (the exact reported bug)", () => {
    expect(formatDegreeLine("B.Tech in Mechanical Engineering", "Mechanical Engineering")).toBe("B.Tech in Mechanical Engineering");
  });

  it("appends field when degree does not already contain it", () => {
    expect(formatDegreeLine("B.S.", "Computer Science")).toBe("B.S. in Computer Science");
  });

  it("is case-insensitive when checking for an existing embed", () => {
    expect(formatDegreeLine("B.Tech in mechanical engineering", "Mechanical Engineering")).toBe("B.Tech in mechanical engineering");
  });

  it("returns degree unchanged when field is null, undefined, or blank", () => {
    expect(formatDegreeLine("B.S.", null)).toBe("B.S.");
    expect(formatDegreeLine("B.S.", undefined)).toBe("B.S.");
    expect(formatDegreeLine("B.S.", "   ")).toBe("B.S.");
  });
});

describe("resolveSectionSequence: one fixed structure", () => {
  it("always returns the Part B order, whatever an old draft stamped", () => {
    const parsed = ResumeContentSchema.parse(baseResumeContent()) as ResumeContent;
    const legacy = { ...parsed, sectionSequence: ["education", "skills", "experience"], sectionOrder: "education-first" } as unknown as ResumeContent;
    expect(resolveSectionSequence(legacy)).toEqual(["summary", "experience", "builds", "sectors", "skills", "education"]);
  });
});

describe("resumeContentToMarkdown follows the one structure", () => {
  it("renders the Part B headings in order, the role line company first, and no removed sections", () => {
    const parsed = ResumeContentSchema.parse({
      ...(baseResumeContent() as object),
      projects: [{ sourceBulletId: "p1", name: "Tool", description: "Built a tool." }],
      sectors: [{ sector: "Energy", items: ["Utilities", "nuclear"] }],
      certifications: [{ name: "CFA Level I" }],
      sectionSequence: ["education", "experience"],
    }) as ResumeContent;
    const md = resumeContentToMarkdown(parsed);
    const order = ["PROFILE", "EXPERIENCE", "INDEPENDENT BUILDS", "SECTOR EXPERIENCE", "SKILLS AND CERTIFICATIONS", "EDUCATION AND PUBLICATIONS"];
    expect(Object.values(RESUME_HEADINGS)).toEqual(order);
    const positions = order.map(h => md.indexOf(`## ${h}`));
    expect(positions.every(p => p >= 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
    expect(md).toMatch(/### Acme \| PM/);
    expect(md).toContain("Certifications:");
    expect(md).not.toMatch(/Key Projects|Key Wins|Leadership/);
  });

  it("no heading renders twice", () => {
    const parsed = ResumeContentSchema.parse(baseResumeContent()) as ResumeContent;
    const headings = resumeContentToMarkdown(parsed).split("\n").filter(l => l.startsWith("## "));
    expect(new Set(headings).size).toBe(headings.length);
  });
});
