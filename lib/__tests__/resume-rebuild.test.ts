/**
 * The resume generation pipeline with the model mocked (one stand-in answers
 * step 0's requirement extraction, the ranking call and the summary retry),
 * plus the pure rules it relies on:
 *   1 confidentiality (PX Pulse, Haus Nous): a check, never a rewrite of profile text
 *   3 JD alignment                 6 skills evidence
 *   4 the profile paragraph        9 bolding
 * The structure itself (headings, role lines, sub-labels, builds, pages) is
 * covered by resume-structure.golden.test.ts on the real DOCX.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

import { chatJSON } from "../ai-client";
import { generateResumeContent } from "../server/services/resume-generation-service";
import { extractTopRequirements, JD_TOO_THIN_WARNING } from "../server/services/jd-requirements";
import {
  applyConfidentialitySubstitutions, applyConfidentialitySubstitutionsToResumeContent, runConfidentialityGate, renderedResumeText,
} from "../resume-confidentiality";
import { hasOutcomeClause } from "../resume-outcome";
import { summaryViolations, repairSummary, splitSentences } from "../resume-summary";
import { evidenceFor, keepEvidencedSkills } from "../resume-skills";
import { computeBoldSpans, splitTextByBoldSpans } from "../resume-bolding";
import { roleSubLabelGroups, AI_BUILDS_LABEL } from "../resume-sublabels";
import { buildResumePlan, assembleResume } from "../resume-structure";
import { listProfileBullets } from "../profile-bullets";
import { jdRelevanceTerms, isAiRelatedJd } from "../resume-jd";
import { liveShapedProfile } from "./fixtures/live-shaped-profile";
import { getSeedProfile, type Profile } from "../profile";
import type { Application } from "../store";
import type { ResumeContent } from "../resume-schema";

// ─── Fixtures ───────────────────────────────────────────────────────────

function app(role: string, requirements: string[], keywords: string[], jdRaw = ""): Application {
  return {
    id: "app", slug: "app", company: "Acme Advisory", role, location: "Mumbai", remote: false, status: "sourced", score: 0,
    bucket: "strategy", bucketName: "Strategy", sector: "consulting", seniority: "senior", sourceUrl: "https://example.com/job",
    capturedAt: "2026-01-01T00:00:00.000Z", jdRaw: jdRaw || `${role}. ${requirements.join(". ")}.`,
    jdParsed: { keyRequirements: requirements, technicalSkills: [], softSkills: [], yearsExperienceRequired: 8, redFlags: [], keywords },
    nextAction: "", contacts: [], interviews: [], reminders: [], resumeVersions: [], notes: "", emailEvents: [],
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
  } as Application;
}

const CAPITAL_REQS = [
  "capital project delivery for energy and infrastructure clients",
  "investment cases and C-suite decision documents",
  "cost and schedule risk diagnostics",
  "performance improvement on capital assets",
  "market entry and growth strategy",
];
const AI_REQS = [
  "AI transformation strategy for enterprise clients",
  "building AI products and deploying them into production",
  "process reinvention with agentic AI",
  "executive stakeholder management",
  "AI governance and adoption",
];
const CAPITAL_APP = app("Consulting Manager, Capital Excellence", CAPITAL_REQS, ["capital", "energy", "infrastructure", "investment", "schedule", "risk"]);
const AI_APP = app("Manager, AI Transformation", AI_REQS, ["AI", "agentic", "transformation", "automation", "platform"]);

/** Live-shaped profile with a build, education, publications and skills. */
function profile(): Profile {
  const p = liveShapedProfile();
  p.projects = [{ id: "p1", name: "Zephyr Ledger", description: "Reconciles invoices against purchase orders and flags exceptions.", stack: "Python", outcomes: "", repoUrl: "" } as Profile["projects"][number]];
  p.skills = { Strategy: "market entry, due diligence, pricing strategy, M&A advisory, financial modelling, market sizing" };
  p.education = [{ id: "ed1", institution: "Manipal Institute of Technology", degree: "B.Tech", field: "Mechanical Engineering", years: "2012 - 2016", gpa: "8.0", achievements: "" } as Profile["education"][number]];
  p.publications = [
    { id: "pub1", title: "AI's impact on green manufacturing", publication: "Economic Times", year: "2024" },
    { id: "pub2", title: "Digital governance", publication: "Dataquest", year: "2025" },
    { id: "pub3", title: "Dynamics and Control System Design of a Polar Low-Earth Orbit Nano-Satellite", publication: "IEEE", year: "2015" },
  ];
  return p;
}

/** A graded JD relevance like a careful model's: adjacent strategy work ~30, each requirement term it evidences +18, 0-100. */
function relevanceFor(text: string, reqs: string[]): number {
  const terms = jdRelevanceTerms({ role: "", jdParsed: { keyRequirements: reqs } } as unknown as Application, reqs);
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
  const hits = new Set(words.filter(w => terms.has(w))).size;
  return Math.min(100, 30 + hits * 18);
}

type ModelOpts = { reqs: string[]; summary: string; rewrittenSummary?: string; skills?: ResumeContent["skills"]; prompts?: string[]; evaluator?: () => unknown };

function mockModel(p: Profile, o: ModelOpts) {
  vi.mocked(chatJSON).mockImplementation((async (messages: { content: string }[]) => {
    // vitest can re-invoke a mock implementation without arguments; ignore those.
    if (!Array.isArray(messages)) return null;
    const prompt = messages[0].content;
    o.prompts?.push(prompt);
    if (prompt.includes("Extract the TOP 5 requirements")) return { requirements: o.reqs };
    if (prompt.includes("Rewrite this resume profile summary")) return { summary: o.rewrittenSummary ?? o.summary };
    if (prompt.includes("DEFAULT IS FAIL")) return o.evaluator ? o.evaluator() : { criteria: [] };
    const ids = new Set([...prompt.matchAll(/\[(e_\w+)\]/g)].map(m => m[1]));
    const refs = listProfileBullets(p).filter(r => ids.has(r.id));
    return {
      summary: o.summary, subFocus: "x",
      bulletRanking: refs.map(r => ({ sourceBulletId: r.id, relevance: relevanceFor(r.text, o.reqs) })).sort((a, b) => b.relevance - a.relevance),
      requirementCoverage: o.reqs.map(r => ({ requirement: r, sourceBulletId: null })),
      skillOrder: o.skills ?? null,
    };
  }) as never);
}

const GOOD_SUMMARY = "Strategy consultant with 10+ years of experience, positioned for capital excellence leadership and currently a Project Leader at Global Strategy Consultancy and Company. Leads concept selection, capital program readiness and asset performance work for energy and infrastructure clients across South America and North America. Builds AI-enabled diagnostics that put schedule and cost risk in front of executives.";

const allBullets = (c: ResumeContent) => c.experience.flatMap(e => e.bullets);

// ─── 1. Confidentiality ─────────────────────────────────────────────────

describe("1. confidentiality: PX Pulse and Haus Nous are blocked, with every spelling", () => {
  const VARIANTS: [string, string][] = [
    ["PX Pulse", "the risk-analysis module"], ["px pulse", "the risk-analysis module"], ["PX-Pulse", "the risk-analysis module"],
    ["PXPulse", "the risk-analysis module"], ["PX  Pulse", "the risk-analysis module"],
    ["Haus Nous", "AI-first strategy consulting platform"], ["Haus-Nous", "AI-first strategy consulting platform"],
    ["haus nous", "AI-first strategy consulting platform"], ["HAUS-NOUS", "AI-first strategy consulting platform"], ["HausNous", "AI-first strategy consulting platform"],
  ];
  for (const [term, replacement] of VARIANTS) {
    it(`"${term}" is substituted and the gate blocks it raw`, () => {
      const text = `Built ${term} for portfolio reviews.`;
      expect(runConfidentialityGate(text).ok).toBe(false);
      const clean = applyConfidentialitySubstitutions(text);
      expect(clean).toBe(`Built ${replacement} for portfolio reviews.`);
      expect(runConfidentialityGate(clean).ok).toBe(true);
    });
  }

  it("every rendered field is gated; only the model-written summary is substituted, profile text never is", () => {
    const c = {
      name: "T", contactLine: "t@example.com", summary: "Built PX Pulse and Haus-Nous.",
      links: [{ label: "Haus Nous demo", url: "https://example.com" }],
      experience: [{ company: "Global Strategy Consultancy and Company", role: "Project Leader", tenure: "2025",
        bullets: [{ sourceBulletId: "e_1", text: "Shipped Haus Nous to clients.", priority: 1 }] }],
      education: [{ institution: "Manipal", degree: "B.Tech", years: "2016", achievements: ["Mentored on PX Pulse."] }],
      skills: [{ category: "AI", items: ["Haus-Nous platform"] }],
    } as unknown as ResumeContent;
    expect(runConfidentialityGate(renderedResumeText(c)).blockedTerms).toEqual(expect.arrayContaining(["PX Pulse", "Haus Nous"]));
    const clean = applyConfidentialitySubstitutionsToResumeContent(c);
    expect(clean.summary).toBe("Built the risk-analysis module and AI-first strategy consulting platform.");
    // Profile text is never rewritten: the bullet is unchanged, so the gate still blocks it.
    expect(clean.experience[0].bullets[0].text).toBe("Shipped Haus Nous to clients.");
    expect(runConfidentialityGate(renderedResumeText(clean)).ok).toBe(false);
  });

  it("assembly leaves out a profile bullet that fails the check instead of rewriting it", () => {
    const p: Profile = { ...getSeedProfile(), experience: [{ id: "a", company: "Global Strategy Consultancy and Company", role: "Project Leader", tenure: "2025 - Present", location: "", current: true,
      bullets: "Built PX Pulse for portfolio reviews across 16 projects.\nLed a capital program review for a utility." }] };
    const r = assembleResume({ profile: p, summary: "x", isTextAllowed: t => runConfidentialityGate(t).ok });
    expect(r.content.experience[0].bullets.map(b => b.text)).toEqual(["Led a capital program review for a utility."]);
  });
});

// ─── Pipeline (2, 3, 4, 5, 6, 7, 8) ─────────────────────────────────────

describe("generation pipeline (model mocked)", () => {
  beforeEach(() => vi.mocked(chatJSON).mockReset());

  it("3. extracts the top requirements first, offers every allowed bullet, and orders each employer by JD relevance", async () => {
    const p = profile();
    const prompts: string[] = [];
    mockModel(p, { reqs: CAPITAL_REQS, summary: GOOD_SUMMARY, prompts });
    const r = await generateResumeContent(p, CAPITAL_APP, undefined, "consulting");
    expect(prompts[0]).toContain("Extract the TOP 5 requirements");
    expect(r.jdRequirements).toEqual(CAPITAL_REQS);
    expect(r.jdWarning).toBeUndefined();
    expect(r.coverage).toHaveLength(5);
    // No eligibility exclusion: every experience bullet is offered to the model.
    const rankingPrompt = prompts.find(x => x.includes("AVAILABLE BULLETS"))!;
    const offered = new Set([...rankingPrompt.split("AVAILABLE BULLETS")[1].matchAll(/\[(e_\w+)\]/g)].map(m => m[1]));
    for (const ref of listProfileBullets(p).filter(x => x.sourceType === "experience")) expect(offered.has(ref.id), ref.text).toBe(true);
    // The prompt carries no layout instructions.
    expect(rankingPrompt).not.toMatch(/sectionOrder|sectionSequence|keyWinIds|Key Projects|one-page|one page/);
    // Within each employer (outside sub-label groups), bullets run in relevance order.
    for (const e of r.data.experience.filter(x => !roleSubLabelGroups(x))) {
      const order = [...e.bullets].sort((a, b) => a.priority - b.priority).map(b => b.score ?? 0);
      expect(order, e.company).toEqual([...order].sort((a, b) => b - a));
    }
  });

  it("3. different JDs produce different resumes: relevance decides, not impact", async () => {
    const p = profile();
    mockModel(p, { reqs: CAPITAL_REQS, summary: GOOD_SUMMARY });
    const capital = await generateResumeContent(p, CAPITAL_APP, undefined, "consulting");
    mockModel(p, { reqs: AI_REQS, summary: GOOD_SUMMARY.replace("capital excellence leadership", "AI transformation leadership") });
    const ai = await generateResumeContent(p, AI_APP, undefined, "consulting");
    const order = (c: ResumeContent) => c.experience.flatMap(e => [...e.bullets].sort((a, b) => a.priority - b.priority).map(b => b.sourceBulletId)).join(",");
    expect(order(capital.data)).not.toBe(order(ai.data));
  });

  it("3. a thin JD (fewer than 3 requirements) is flagged", async () => {
    const p = profile();
    mockModel(p, { reqs: ["consulting"], summary: GOOD_SUMMARY });
    const r = await generateResumeContent(p, app("Consultant", ["consulting"], []), undefined, "consulting");
    expect(r.jdWarning).toBe(JD_TOO_THIN_WARNING);
  });

  it("4. a fluffy summary gets ONE corrective retry; the stored summary meets every rule", async () => {
    const p = profile();
    const FLUFF = "Strategy consultant who approaches every engagement from first principles. Cut manual review effort by 80% with an AI cockpit. Passionate about results. Delivers synergy. Builds trust.";
    mockModel(p, { reqs: CAPITAL_REQS, summary: FLUFF, rewrittenSummary: GOOD_SUMMARY });
    const r = await generateResumeContent(p, CAPITAL_APP, undefined, "consulting");
    expect(r.summaryReport.violations.length).toBeGreaterThan(0);
    expect(r.summaryReport.retried).toBe(true);
    expect(r.summaryReport.violationsAfterRetry).toEqual([]);
    expect(r.data.summary).toBe(GOOD_SUMMARY);
    const bulletTexts = [...allBullets(r.data).map(b => b.text), ...(r.data.reserve ?? []).map(x => x.text)];
    expect(summaryViolations(r.data.summary, { bulletTexts })).toEqual([]);
  });

  it("5. sub-labels only where a role has 2+ selected bullets of each kind, never on a founder role", async () => {
    const p = profile();
    mockModel(p, { reqs: AI_REQS, summary: GOOD_SUMMARY });
    const r = await generateResumeContent(p, AI_APP, undefined, "consulting");
    for (const e of r.data.experience) {
      const ai = e.bullets.filter(b => b.category === "ai_build").length;
      const other = e.bullets.length - ai;
      const expected = ai >= 2 && other >= 2 && !/founder/i.test(e.role);
      expect(!!roleSubLabelGroups(e), e.company).toBe(expected);
    }
    expect(!!roleSubLabelGroups(r.data.experience[0])).toBe(true);
    expect(r.data.experience.every(e => !("scope" in e) || !(e as { scope?: string }).scope)).toBe(true);
  });

  it("5. for an AI-related JD, 'Led the internal AI strategy team' leads its role's AI BUILDS", async () => {
    const p = profile();
    mockModel(p, { reqs: AI_REQS, summary: GOOD_SUMMARY });
    const r = await generateResumeContent(p, AI_APP, undefined, "consulting");
    const aranca = r.data.experience.find(e => e.company === "Aranca")!;
    const groups = roleSubLabelGroups(aranca);
    const aiBullets = groups ? groups.find(g => g.label === AI_BUILDS_LABEL)!.bullets : [...aranca.bullets].filter(b => b.category === "ai_build").sort((a, b) => a.priority - b.priority);
    expect(aiBullets[0].text).toMatch(/^Led the internal AI strategy team/);
  });

  it("6. every listed skill is evidenced in the profile and the evidence is stored; no 2x6 cap", async () => {
    const p = profile();
    mockModel(p, { reqs: CAPITAL_REQS, summary: GOOD_SUMMARY });
    const r = await generateResumeContent(p, CAPITAL_APP, undefined, "consulting");
    const listed = r.data.skills.flatMap(g => g.items);
    expect(listed.length).toBeGreaterThan(0);
    const all = listProfileBullets(p).map(b => ({ sourceBulletId: b.id, text: b.text }));
    for (const s of listed) expect(evidenceFor(s, all), s).not.toBeNull();
  });

  it("8. education and publications come from the profile, as written", async () => {
    const p = profile();
    mockModel(p, { reqs: CAPITAL_REQS, summary: GOOD_SUMMARY });
    const r = await generateResumeContent(p, CAPITAL_APP, undefined, "consulting");
    expect(r.data.education).toHaveLength(1);
    expect(r.data.education[0].institution).toBe("Manipal Institute of Technology");
    expect((r.data.publications ?? []).map(x => x.title)).toEqual(p.publications.map(x => x.title));
  });

  it("P0-2: the resume goes behind the evaluator gate: a FAIL regenerates once with the findings in the ranking prompt", async () => {
    const p = profile();
    const prompts: string[] = [];
    let evalCalls = 0;
    mockModel(p, {
      reqs: CAPITAL_REQS, summary: GOOD_SUMMARY, prompts,
      evaluator: () => (++evalCalls === 1
        ? { criteria: [{ id: "covers_requirements", pass: false, evidence: [], finding: "Requirement 3 has no supporting line." }] }
        : { criteria: [] }),
    });
    const { generateEvaluatedResume } = await import("../server/services/resume-generation-service");
    const r = await generateEvaluatedResume(p, CAPITAL_APP, undefined, "consulting");
    const ranking = prompts.filter(x => x.includes("AVAILABLE BULLETS"));
    expect(ranking).toHaveLength(2);
    expect(ranking[0]).not.toContain("INDEPENDENT REVIEWER FAILED");
    expect(ranking[1]).toContain("Requirement 3 has no supporting line.");
    expect(r.evaluation.attempts).toBe(2);
    expect(r.evaluation.regenerated).toBe(true);
    expect(r.evaluation.kind).toBe("resume");
    expect(r.evaluation.criteria.map(c => c.id)).toContain("skills_evidenced");
    // The evaluator never saw the generation prompt.
    const evalPrompt = prompts.find(x => x.includes("DEFAULT IS FAIL"))!;
    expect(evalPrompt).not.toContain("AVAILABLE BULLETS");
    expect(evalPrompt).not.toContain("RANKING RULES");
  });

  it("the generation-time confidentiality gate covers every field and passes on clean content", async () => {
    const p = profile();
    mockModel(p, { reqs: CAPITAL_REQS, summary: GOOD_SUMMARY.replace("AI-enabled diagnostics", "PX Pulse diagnostics") });
    const r = await generateResumeContent(p, CAPITAL_APP, undefined, "consulting");
    expect(r.data.summary).toContain("the risk-analysis module diagnostics");
    expect(r.confidentialityGate.ok).toBe(true);
  });
});

// ─── Pure rules ─────────────────────────────────────────────────────────

describe("3. relevance-first selection (pure)", () => {
  it("an outcome clause is one ranking signal, never a gate", () => {
    expect(hasOutcomeClause("Led a concept selection study, authoring the C-suite decision document that unlocked investment.")).toBe(true);
    const ACTIVITY = "Led go-to-market and product launch strategy for a major Indian telecom operator entering CPaaS/CCaaS.";
    const p: Profile = { ...getSeedProfile(), experience: [{ id: "a", company: "Acme", role: "Manager", tenure: "2025", location: "", current: true, bullets: ACTIVITY }] };
    expect(assembleResume({ profile: p, summary: "x" }).content.experience[0].bullets.map(b => b.text)).toEqual([ACTIVITY]);
  });

  it("a relevant bullet beats a more quantified but irrelevant one", () => {
    const RELEVANT = "Led capital program readiness for a green energy entity, covering the governance model that secured board approval.";
    const QUANTIFIED = "Scaled a creator platform to 150+ creators and 70,000 monthly viewers, tripling audience in 8 months.";
    const p: Profile = { ...getSeedProfile(), experience: [{ id: "a", company: "Global Strategy Consultancy and Company", role: "Project Leader", tenure: "2025", location: "", current: true, bullets: [QUANTIFIED, RELEVANT].join("\n") }] };
    const ids = listProfileBullets(p);
    const ranking = new Map([[ids.find(r => r.text === RELEVANT)!.id, 90], [ids.find(r => r.text === QUANTIFIED)!.id, 20]]);
    const out = assembleResume({ profile: p, summary: "x", ranking }).content;
    const bullets = [...out.experience[0].bullets].sort((a, b) => a.priority - b.priority);
    expect(bullets[0].text).toBe(RELEVANT);
  });

  it("isAiRelatedJd reads the role and requirements", () => {
    expect(isAiRelatedJd(AI_APP, AI_REQS)).toBe(true);
    expect(isAiRelatedJd(CAPITAL_APP, CAPITAL_REQS)).toBe(false);
  });

  it("extractTopRequirements falls back to the parsed JD and flags fewer than 3", async () => {
    vi.mocked(chatJSON).mockImplementation((async () => null) as never);
    const r = await extractTopRequirements(app("Analyst", ["SQL"], []));
    expect(r.requirements).toEqual(["SQL"]);
    expect(r.tooThin).toBe(true);
    expect(r.warning).toBe(JD_TOO_THIN_WARNING);
  });
});

describe("4. summary rules (pure)", () => {
  const bulletTexts = ["Cut manual review effort by 80% across 16 projects.", "Lifted IRR from 6% to the 10% hurdle rate."];
  it("flags more than 3 sentences, more than 95 words, filler, banned phrases, repeated figures and copied JD wording", () => {
    const v = summaryViolations(
      "One. Two. Three. Four approaches every engagement from first principles and is passionate about synergy. Cut review effort by 80%. Delivers capital project delivery for energy and infrastructure clients.",
      { bulletTexts, jdText: "We need capital project delivery for energy and infrastructure clients." },
    );
    const joined = v.join(" | ");
    expect(joined).toMatch(/sentences/);
    expect(joined).toMatch(/first principles/);
    expect(joined).toMatch(/approaches every engagement/);
    expect(joined).toMatch(/passionate about/);
    expect(joined).toMatch(/repeats figure.*80/);
    expect(joined).toMatch(/copies JD wording/);
    expect(summaryViolations("word ".repeat(100).trim() + ".", { bulletTexts }).join(" ")).toMatch(/100 words/);
    expect(summaryViolations("word ".repeat(90).trim() + ".", { bulletTexts }).join(" ")).not.toMatch(/words/);
  });

  it("years are not proof-point figures; a clean 3-sentence summary passes", () => {
    expect(summaryViolations(GOOD_SUMMARY, { bulletTexts })).toEqual([]);
  });

  it("repairSummary drops later sentences that repeat a bullet figure and keeps at most 3", () => {
    const fixed = repairSummary("Consultant with 10+ years. Cut review effort by 80%. Leads capital programs. Builds AI tools. Advises boards.", { bulletTexts });
    expect(splitSentences(fixed)).toEqual(["Consultant with 10+ years.", "Leads capital programs.", "Builds AI tools."]);
  });
});

describe("6. skills (pure)", () => {
  it("drops a skill that no bullet evidences", () => {
    const bullets = [{ sourceBulletId: "e_1", text: "Led a market entry strategy for a French conglomerate in India." }];
    expect(evidenceFor("market entry", bullets)).toBe("e_1");
    expect(evidenceFor("pricing strategy", bullets)).toBeNull();
    expect(keepEvidencedSkills([{ category: "S", items: ["market entry", "pricing strategy"] }], bullets)).toEqual([{ category: "S", items: ["market entry"] }]);
    expect(keepEvidencedSkills([{ category: "S", items: ["pricing strategy"] }], bullets)).toEqual([]);
  });
});

describe("9. bolding: thousands separators and headline figures", () => {
  const bold = (t: string) => splitTextByBoldSpans(t, computeBoldSpans(t)).filter(s => s.bold).map(s => s.text);
  it("bolds 16,000 projects whole, never 16,**000 projects**", () => {
    const b = bold("Built a knowledge management system spanning 17 capital-project industries and 16,000 projects.");
    expect(b).toContain("16,000 projects");
    expect(b).not.toContain("000 projects");
  });
  it("bolds Madcue's 150+ creators and 70,000 monthly viewers", () => {
    const b = bold("Co-founded and scaled a creator economy platform to 150+ independent creators and 70,000 monthly viewers, tripling audience in 8 months.");
    expect(b).toContain("150+ independent creators");
    expect(b).toContain("70,000 monthly viewers");
  });
});

// ─── Real export (opt-in: needs LibreOffice) ───────────────────────────
// RESUME_LIVE_EXPORT=1 npx vitest run lib/__tests__/resume-rebuild.test.ts
// Renders DOCX -> LibreOffice PDF -> pdf-parse with measure-and-fill and the
// confidentiality gate on both texts. RESUME_LIVE_EXPORT_DIR saves the PDFs.
describe.runIf(process.env.RESUME_LIVE_EXPORT === "1")("real export (LibreOffice)", () => {
  for (const [name, a, reqs] of [["capital", CAPITAL_APP, CAPITAL_REQS], ["ai", AI_APP, AI_REQS]] as const) {
    it(`${name} JD exports without padding or blocking`, { timeout: 300_000 }, async () => {
      const { runResumeExport } = await import("../server/resume-export-pipeline");
      const p = profile();
      mockModel(p, { reqs: [...reqs], summary: GOOD_SUMMARY });
      const r = await generateResumeContent(p, a, undefined, "consulting");
      const ex = await runResumeExport({ resumeContent: r.data, archetype: r.archetype, maxPages: r.maxPages, profile: p });
      if (!ex.ok) throw new Error(`export rejected: ${JSON.stringify(ex.body)}`);
      console.log(`LIVE ${name}: pages=${ex.pageCount} pageTwo=${ex.pageTwoFillPercent}% steps=${ex.fill.steps.map(s => s.action).join(",")} ` +
        `warning=${ex.fillWarning ? "yes" : "no"} perEmployer=${ex.resumeContent.experience.map(e => `${e.company}=${e.bullets.length}`).join(",")} subLabels=${ex.subLabelsRendered}`);
      if (process.env.RESUME_LIVE_EXPORT_DIR) {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(`${process.env.RESUME_LIVE_EXPORT_DIR}/rebuild-${name}.pdf`, ex.pdfBuffer);
      }
      expect(ex.pageCount).toBeLessThanOrEqual(2);
      expect(ex.subLabelsRendered).toBe(true);
      expect(buildResumePlan(ex.resumeContent).some(n => n.kind === "heading" && n.text === "PROFILE")).toBe(true);
      if (ex.pageCount === 2 && (ex.pageTwoFillPercent ?? 100) < 50) expect(ex.fillWarning).toBeTruthy();
    });
  }
});
