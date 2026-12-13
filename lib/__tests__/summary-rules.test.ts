/**
 * Which summary rule broke is named in the generation log and in
 * verify-resume, and the generator is told the same rules the checker uses
 * (the exact banned phrases, the figures the bullets already carry), so it
 * cannot break one only because it was never shown it.
 */
import { describe, it, expect } from "vitest";
import {
  summaryViolations, summaryRuleOf, describeSummaryReport, bannedSummaryPhrases, figuresInBullets, SUMMARY_MAX_WORDS, repairSummary,
} from "../resume-summary";
import { resumePrompt } from "../prompts";
import { getSeedProfile } from "../profile";
import type { Application } from "../store";

const BULLETS = ["Lifted project IRR from 6% to the 10% hurdle rate on a utility-scale solar asset.", "Cut manual review effort by 80% across a $10 billion portfolio of 16 projects."];

describe("naming the rule", () => {
  it("every violation maps to its rule", () => {
    const long = Array.from({ length: SUMMARY_MAX_WORDS + 5 }, (_, i) => `word${i}`).join(" ") + ".";
    const cases: [string, string, string][] = [
      ["One. Two. Three. Four.", "max_sentences", "4 sentences"],
      [long, "max_words", "words (at most 95)"],
      ["He approaches every engagement from first principles.", "filler_phrase", 'uses "'],
      ["A passionate about growth operator.", "banned_phrase", "banned phrase"],
      ["Delivered an 80% gain.", "repeated_figure", "repeats figure"],
    ];
    for (const [text, rule, frag] of cases) {
      const v = summaryViolations(text, { bulletTexts: BULLETS });
      const hit = v.find(x => summaryRuleOf(x) === rule);
      expect(hit, `${rule} in ${v.join(" | ")}`).toBeDefined();
      expect(hit).toContain(frag.split(" ")[0] === "4" ? "4 sentences" : frag.replace('uses "', 'uses "'));
    }
    const jd = "We need someone who can build stakeholder alignment across senior executive teams quickly";
    const copied = summaryViolations("Skilled at build stakeholder alignment across senior executive teams quickly today.", { bulletTexts: [], jdText: jd });
    expect(summaryRuleOf(copied[0])).toBe("jd_copy");
  });

  it("the report line names the rule, what the retry did, and whether code had to repair it", () => {
    expect(describeSummaryReport({ violations: [], retried: false, violationsAfterRetry: [], repaired: false })).toBe("first draft passed every summary rule");
    const v = ["repeats figure(s) already in a bullet: 10"];
    expect(describeSummaryReport({ violations: v, retried: true, violationsAfterRetry: [], repaired: false }))
      .toBe("first draft broke repeated_figure (repeats figure(s) already in a bullet: 10); model retry passed");
    expect(describeSummaryReport({ violations: v, retried: true, violationsAfterRetry: v, repaired: true }))
      .toBe("first draft broke repeated_figure (repeats figure(s) already in a bullet: 10); model retry still broke repeated_figure (repeats figure(s) already in a bullet: 10); repaired in code (sentences dropped)");
    expect(describeSummaryReport({ violations: v, retried: false, violationsAfterRetry: v, repaired: true })).toMatch(/still broke repeated_figure.*repaired in code/);
  });
});

describe("the generator is told what the checker enforces", () => {
  const app = { id: "a", slug: "s", company: "Acme", role: "Consultant", jdRaw: "Strategy role.", jdParsed: { keyRequirements: [] } } as unknown as Application;

  it("lists the exact banned phrases (every one the checker rejects)", () => {
    const prompt = resumePrompt(getSeedProfile(), app, "consulting");
    for (const p of bannedSummaryPhrases()) expect(prompt, p).toContain(`"${p}"`);
    expect(bannedSummaryPhrases()).toEqual(expect.arrayContaining(["passionate about", "leveraged", "spearheaded"]));
  });

  it("lists the numbers the bullets already carry, and exempts only the years claim", () => {
    expect(figuresInBullets(BULLETS)).toEqual(["6", "10", "16", "80"]);
    expect(figuresInBullets(["10+ years of work", "Led 4 teams"], 1)).toEqual(["4"]); // years are never a figure to avoid
    // A summary using a listed number is flagged; one using only the years claim is not.
    expect(summaryViolations("Consultant with 10+ years of experience at Global Strategy Consultancy.", { bulletTexts: BULLETS })).toEqual([]);
    expect(summaryViolations("Consultant who cut review effort by 80%.", { bulletTexts: BULLETS })[0]).toMatch(/repeats figure.*80/);
  });
});

describe("round 3, item 6: years of experience come from the profile, verbatim", () => {
  const bulletTexts = ["Cut review effort by 80% across 16 projects."];
  const S = (y: string) => `Strategy consultant with ${y} of experience, currently a Project Leader at Global Strategy Consultancy and Company. Leads capital programs across India. Builds AI tools.`;

  it("fails any other number of years; passes the profile's own figure", () => {
    const v = summaryViolations(S("8 years"), { bulletTexts, years: "10+" });
    expect(v).toEqual(['states years of experience as "8 years" but the profile says "10+"']);
    expect(summaryRuleOf(v[0])).toBe("years_claim");
    expect(summaryViolations(S("10+ years"), { bulletTexts, years: "10+" })).toEqual([]);
    expect(summaryViolations(S("10 plus years"), { bulletTexts, years: "10+" })).toEqual([]);
    expect(summaryViolations(S("12-year"), { bulletTexts, years: "10+" })).toHaveLength(1);
  });

  it("the repair puts the profile's figure in place of a wrong one", () => {
    const fixed = repairSummary(S("8 years"), { bulletTexts, years: "10+" });
    expect(fixed).toContain("10+ years of experience");
    expect(summaryViolations(fixed, { bulletTexts, years: "10+" })).toEqual([]);
  });

  it("generation: a paragraph that says 8 years comes out with the profile's 10+", async () => {
    const { vi } = await import("vitest");
    const ai = await import("../ai-client");
    const spy = vi.spyOn(ai, "chatJSON").mockImplementation((async (messages: { content: string }[]) => {
      if (!Array.isArray(messages)) return null;
      const prompt = messages[0].content;
      if (prompt.includes("Extract the TOP 5 requirements")) return { requirements: ["capital programs", "market entry", "AI tools"] };
      return { summary: S("8 years"), bulletRanking: [] };
    }) as never);
    const { generateResumeContent } = await import("../server/services/resume-generation-service");
    const { fullStructureProfile } = await import("./fixtures/full-structure-profile");
    const app = { id: "a", slug: "a", company: "Acme", role: "AI Product Manager", jdRaw: "AI product role.", jdParsed: { keyRequirements: ["AI products"] }, contacts: [], interviews: [], reminders: [], resumeVersions: [], emailEvents: [] } as never;
    const r = await generateResumeContent(fullStructureProfile(), app, undefined, "product");
    spy.mockRestore();
    expect(r.data.summary).toContain("10+ years");
    expect(r.data.summary).not.toMatch(/\b8 years/);
    expect(r.summaryReport.violations.join(" ")).toMatch(/"8 years" but the profile says "10\+"/);
  });
});
