/**
 * E1 + E2 golden test: the ONE resume structure on the real DOCX, for every
 * mode, for modes detected from job text, and for a saved draft carrying an
 * old stamped sectionSequence. The model is mocked with plausible rankings;
 * the profile fixture has all Part B data; the DOCX is rendered for real,
 * unzipped, and its paragraphs read back (lib/resume-structure-check.ts).
 *
 * E3 (selection) and E4 (pages) are at the bottom.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

import { chatJSON } from "../ai-client";
import { generateResumeContent } from "../server/services/resume-generation-service";
import { generateResumeDocxBuffer } from "../resume-docx";
import { readDocxParagraphs, checkResumeStructure } from "../resume-structure-check";
import {
  RESUME_HEADING_ORDER, assembleResume, restructureContent, estimateResumeLines, estimatePagesFromLines, fitToTwoPages,
  reduceOneStep, floorFor, BUILDS_FLOOR, LINES_PER_PAGE, FIT_LINES,
} from "../resume-structure";
import { ResumeContentSchema, type ResumeContent } from "../resume-schema";
import { detectResumeArchetypeDetailed, type ResumeArchetype } from "../resume-archetype";
import { listProfileBullets } from "../profile-bullets";
import { jdRelevanceTerms } from "../resume-jd";
import { fullStructureProfile } from "./fixtures/full-structure-profile";
import { getSeedProfile, type Profile } from "../profile";
import type { Application } from "../store";

const MODES: ResumeArchetype[] = ["consulting", "vc_investing", "finance_ib", "product", "ai_ml_engineering", "general"];
const CONSULTANCY = "Global Strategy Consultancy and Company";

function app(role: string, requirements: string[], extra = ""): Application {
  return {
    id: "a", slug: "a", company: "Acme", role, location: "Mumbai", remote: false, status: "sourced", score: 0,
    bucket: "", sector: "", seniority: "senior", sourceUrl: "", capturedAt: "2026-01-01",
    jdRaw: `${role}. ${requirements.join(". ")}. ${extra}`,
    jdParsed: { keyRequirements: requirements, technicalSkills: [], softSkills: [], yearsExperienceRequired: 8, redFlags: [], keywords: [] },
    nextAction: "", contacts: [], interviews: [], reminders: [], resumeVersions: [], notes: "", emailEvents: [],
    createdAt: "2026-01-01", updatedAt: "2026-01-01",
  } as Application;
}

/** The profile paragraph, stating the years figure the prompt gives (the Part 3 table's choice for the job). */
const summaryFor = (years: string) => `Strategy consultant with ${years} years of experience, currently a Project Leader at Global Strategy Consultancy and Company. ` +
  "Leads capital program, market entry and diligence work for energy, infrastructure and technology clients across India, the Middle East and the Americas. " +
  "Builds and deploys AI tools for clients and co-founded a creator economy platform.";
const SUMMARY = summaryFor("10+");
/** The figure each mode's job gets from the Part 3 table: consulting and venture 10+, AI and product 8; no row: the profile's 10+. */
const YEARS_BY_MODE: Record<string, string> = { consulting: "10+", vc_investing: "10+", finance_ib: "10+", product: "8", ai_ml_engineering: "8", general: "10+" };
const yearsInPrompt = (prompt: string) => prompt.match(/"([^"]+)" years of experience \(use exactly this figure\)/)?.[1] ?? "10+";

/** A plausible model: relevance from JD term overlap, every list in its natural order. */
function mockModel(p: Profile, reqs: string[]) {
  vi.mocked(chatJSON).mockImplementation((async (messages: { content: string }[]) => {
    if (!Array.isArray(messages)) return null;
    const prompt = messages[0].content;
    if (prompt.includes("Extract the TOP 5 requirements")) return { requirements: reqs };
    if (prompt.includes("Rewrite this resume profile summary")) return { summary: SUMMARY };
    if (prompt.includes("DEFAULT IS FAIL")) return { criteria: [] };
    // A model that follows the prompt states the figure it is given.
    const summary = summaryFor(yearsInPrompt(prompt));
    const terms = jdRelevanceTerms({ role: "", jdParsed: { keyRequirements: reqs } } as unknown as Application, reqs);
    const rel = (t: string) => Math.min(100, 30 + 15 * new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter(w => terms.has(w))).size);
    const refs = listProfileBullets(p);
    return {
      summary, subFocus: "x",
      bulletRanking: refs.filter(r => r.sourceType === "experience").map(r => ({ sourceBulletId: r.id, relevance: rel(r.text) })).sort((a, b) => b.relevance - a.relevance),
      requirementCoverage: reqs.map(r => ({ requirement: r, sourceBulletId: null })),
      buildOrder: refs.filter(r => r.sourceType === "project").map(r => r.id).reverse(),
      sectorOrder: (p.sectorExperience ?? []).map(s => s.sector).reverse(),
      skillOrder: Object.entries(p.skills).map(([category, items]) => ({ category, items: items.split(",").map(s => s.trim()).reverse() })),
    };
  }) as never);
}

const REQS = ["capital project delivery", "market entry strategy", "AI tools deployed for clients", "due diligence", "executive stakeholder management"];

async function renderAndCheck(content: ResumeContent, p: Profile) {
  const paragraphs = await readDocxParagraphs(await generateResumeDocxBuffer(content));
  return { paragraphs, check: checkResumeStructure(paragraphs, p, { subLabelCompanies: [CONSULTANCY], rolesNotRendered: content.rolesNotRendered ?? undefined }) };
}

const EMPLOYER_TOOLS = ["Capital Projects Intelligence Toolkit", "Document Intelligence (RAG)", "Aranca Research Copilot"];

function expectGolden(check: ReturnType<typeof checkResumeStructure>, label: string) {
  expect(check.errors, label).toEqual([]);
  expect(check.headings, label).toEqual(RESUME_HEADING_ORDER);
  expect(check.builds, label).toBeGreaterThanOrEqual(3);
  // Item 6: employer tools never render as builds, and no engagement appears in two sections.
  for (const tool of EMPLOYER_TOOLS) expect(check.buildNames, label).not.toContain(tool);
  expect(check.duplicates, label).toEqual([]);
}

describe("E1/E2 golden: the real DOCX in every mode", () => {
  beforeEach(() => vi.mocked(chatJSON).mockReset());

  for (const mode of MODES) {
    it(`${mode}: Part B headings in order, every role line, Global Strategy Consultancy-only sub-labels, 3+ builds, Certifications, PROFILE; exact bullet text`, async () => {
      const p = fullStructureProfile();
      mockModel(p, REQS);
      const r = await generateResumeContent(p, app("Senior Manager", REQS), undefined, mode);
      const { paragraphs, check } = await renderAndCheck(r.data, p);
      expectGolden(check, mode);
      const texts = paragraphs.map(x => x.text);
      // The Part 3 table's figure for this job: consulting "10+ years", AI and product "8 years".
      expect(r.yearsClaim.years, mode).toBe(YEARS_BY_MODE[mode]);
      expect(texts).toContain(summaryFor(YEARS_BY_MODE[mode]));
      expect(texts.some(t => t.startsWith("Certifications:"))).toBe(true);
      // Header: name, then location | phone | email, then the bold portfolio first with LinkedIn and GitHub.
      expect(texts[1]).toBe("Mumbai, India | +91 00000 00000 | candidate@example.com");
      expect(texts[2]).toMatch(/^Portfolio: example\.github\.io\/candidate-portfolio {2}\| {2}LinkedIn {2}\| {2}GitHub$/);
      expect(paragraphs[2].boldText).toBe("Portfolio: example.github.io/candidate-portfolio");
      // Never more than two pages by the estimate.
      expect(estimatePagesFromLines(estimateResumeLines(r.data)).pages).toBeLessThanOrEqual(2);
    });
  }

  const DETECTED: [string, string][] = [
    ["portfolio management", "Vice President, Portfolio Management"],
    ["M&A", "Associate, M&A"],
    ["corporate finance", "Manager, Corporate Finance"],
    ["venture capital", "Principal, Venture Capital"],
    ["machine learning", "Lead, Machine Learning Products"],
    ["strategy consulting", "Manager, Strategy Consulting"],
  ];
  for (const [phrase, role] of DETECTED) {
    it(`a job mentioning "${phrase}" detects its mode and renders the same structure`, async () => {
      const p = fullStructureProfile();
      const reqs = [`${phrase} experience`, ...REQS.slice(0, 4)];
      const a = app(role, reqs, `This role requires ${phrase}.`);
      const detected = detectResumeArchetypeDetailed(p, a);
      expect(MODES).toContain(detected.archetype);
      mockModel(p, reqs);
      const r = await generateResumeContent(p, a, undefined);
      expect(r.archetype).toBe(detected.archetype);
      expectGolden((await renderAndCheck(r.data, p)).check, `${phrase} -> ${detected.archetype}`);
    });
  }

  it("a saved draft with an old stamped sectionSequence re-renders in the new structure (no migration)", async () => {
    const p = fullStructureProfile();
    const consultancy = listProfileBullets(p).filter(b => b.sourceId === CONSULTANCY).slice(0, 3);
    const old = ResumeContentSchema.parse({
      name: "Old Name", contactLine: "old@example.com", summary: SUMMARY,
      sectionOrder: "education-first",
      sectionSequence: ["education", "keyWins", "skills", "experience", "leadership"],
      keyWins: ["A key win that used to sit in a band."], keyWinIds: [consultancy[0].id],
      leadership: ["Led a club."],
      experience: [{ company: CONSULTANCY, role: "Project Leader", tenure: "2025", scope: "An old scope line.", bullets: consultancy.map((b, i) => ({ sourceBulletId: b.id, text: `${b.text.slice(0, 40)}...`, priority: i + 1 })) }],
      education: [], skills: [{ category: "Old", items: ["Something"] }],
    }) as ResumeContent;
    const fresh = restructureContent(old, { profile: p });
    const { paragraphs, check } = await renderAndCheck(fresh, p);
    expectGolden(check, "old draft");
    const texts = paragraphs.map(x => x.text).join("\n");
    expect(texts).not.toMatch(/A key win that used to sit|Led a club|An old scope line/);
    // The draft's own bullets lead Global Strategy Consultancy, in full profile text (the truncated saved text is not used).
    const firstBain = paragraphs.find(x => x.isBullet && consultancy.some(b => b.text === x.text));
    expect(firstBain?.text).toBe(consultancy[0].text);
  });

  it("E2: changing a bullet's text in the content is caught (the check reads the DOCX, not the content)", async () => {
    const p = fullStructureProfile();
    mockModel(p, REQS);
    const r = await generateResumeContent(p, app("Senior Manager", REQS), undefined, "consulting");
    const tampered = { ...r.data, experience: r.data.experience.map((e, i) => (i === 0 ? { ...e, bullets: e.bullets.map((b, j) => (j === 0 ? { ...b, text: `${b.text.slice(0, 60)}…` } : b)) } : e)) };
    const { check } = await renderAndCheck(tampered, p);
    expect(check.errors.join("\n")).toMatch(/not exact profile text/);
    expect(check.errors.join("\n")).toMatch(/ellipsis/);
  });
});

// ─── E3: selection ──────────────────────────────────────────────────────

describe("E3 selection: a bullet without a number is a candidate like any other", () => {
  const PORT = "Redesigned berth allocation and yard planning for a container port operator, aligning terminal and shipping line schedules.";
  function e3Profile(): Profile {
    const numbered = [
      "Cut procurement spend by 12% for a cement producer across 14 categories.",
      "Lifted on-time delivery from 78% to 93% for a logistics network of 40 depots.",
      "Sized a $2 billion market entry case for a chemicals business.",
      "Raised conversion by 18% across 1,200 retail accounts through a pricing redesign.",
    ];
    const plain = [
      PORT,
      "Advised a beverage company on route-to-market design for its modern trade channel.",
      "Shaped an electronics maker's channel partner programme for its Asian distributors.",
      "Built the governance model for a national grid operator's capital program office.",
    ];
    return {
      ...getSeedProfile(), name: "E3",
      experience: [{ id: "x", company: "Acme Advisory", role: "Manager", tenure: "2020 - Present", location: "", current: true, bullets: [...numbered, ...plain].join("\n") }],
    };
  }

  it("half the bullets have no number and every one remains a candidate", () => {
    const p = e3Profile();
    const r = assembleResume({ profile: p, summary: "x" });
    expect(r.stats.candidates).toBe(8);
    const shown = new Set([...r.content.experience[0].bullets.map(b => b.text), ...(r.content.reserve ?? []).map(b => b.text)]);
    expect(shown.size).toBe(8);
  });

  it("a port-operator bullet without a figure is selected first when it is the most relevant", () => {
    const p = e3Profile();
    const reqs = ["port operations and terminal planning", "shipping line scheduling", "container yard planning"];
    const a = app("Ports Strategy Manager", reqs);
    const r = assembleResume({ profile: p, summary: "x", jdTerms: jdRelevanceTerms(a, reqs) });
    const ordered = [...r.content.experience[0].bullets].sort((x, y) => x.priority - y.priority);
    expect(ordered[0].text).toBe(PORT);
  });
});

// ─── E4: pages ──────────────────────────────────────────────────────────

describe("E4 pages: never over two in any mode; the reduction order and floors hold", () => {
  beforeEach(() => vi.mocked(chatJSON).mockReset());

  /** A profile far longer than two pages: every role doubled, many builds, sectors and skill items. */
  function hugeProfile(): Profile {
    const p = fullStructureProfile();
    const many = <T,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
    return {
      ...p,
      experience: p.experience.map(e => ({ ...e, bullets: `${e.bullets}\n${many(8, i => `Delivered workstream ${i + 1} for ${e.company}, covering a long description of the scope, the stakeholders involved and the results reported to the steering committee in each review.`).join("\n")}` })),
      projects: [...p.projects, ...many(6, i => ({ id: `px${i}`, name: `Extra Tool ${i + 1}`, description: `An additional build number ${i + 1} with a description long enough to take a full line or more on the page.`, stack: "", outcomes: "", repoUrl: "" }))] as Profile["projects"],
      sectorExperience: [...(p.sectorExperience ?? []), ...many(5, i => ({ id: `sx${i}`, sector: `Sector ${i + 1}`, items: "One, two, three, four, five" }))],
      skills: { ...p.skills, Strategy: `${p.skills.Strategy}, ${many(10, i => `capital programs ${i + 1}`).join(", ")}` },
    };
  }

  for (const mode of MODES) {
    it(`${mode}: the estimate never exceeds two pages`, async () => {
      const p = hugeProfile();
      mockModel(p, REQS);
      const r = await generateResumeContent(p, app("Senior Manager", REQS), undefined, mode);
      expect(estimateResumeLines(r.data) / LINES_PER_PAGE).toBeLessThanOrEqual(2);
      expect(r.fill.overflow).toBe(false);
    });
  }

  it("reduces builds to 3, then sectors to 3, then skill items to 8, then the lowest bullets above each floor; never a section", () => {
    const p = hugeProfile();
    const full = assembleResume({ profile: p, summary: SUMMARY }, ).content;
    // Re-add every reserve bullet so the content is far over two pages, then fit by the estimate.
    let over: ResumeContent = { ...full, projects: assembleResume({ profile: p, summary: SUMMARY }).content.projects };
    over = { ...over, projects: [...(over.projects ?? [])], sectors: [...(over.sectors ?? [])] };
    const allBuilds = (p.projects ?? []).length;
    const start: ResumeContent = {
      ...over,
      projects: listProfileBullets(p).filter(b => b.sourceType === "project").map(b => ({ sourceBulletId: b.id, name: b.sourceId, description: b.text })),
      sectors: (p.sectorExperience ?? []).map(s => ({ sector: s.sector, items: s.items.split(",").map(x => x.trim()) })),
      experience: over.experience.map(e => ({ ...e, bullets: [...e.bullets, ...(over.reserve ?? []).filter(x => x.company === e.company).map((x, i) => ({ sourceBulletId: x.sourceBulletId, text: x.text, priority: e.bullets.length + i + 1, category: x.category ?? null, floor: false, score: x.score }))] })),
      reserve: [],
    };
    expect(start.projects!.length).toBe(allBuilds);
    const steps: string[] = [];
    let c = start;
    for (;;) {
      if (estimateResumeLines(c) <= FIT_LINES) break;
      const r = reduceOneStep(c);
      if (!r) break;
      steps.push(r.step.step);
      c = r.content;
    }
    // The order: every builds step before any sectors step, before skills, before bullets.
    const rank = { builds: 0, sectors: 1, skills: 2, bullet: 3, add: 4 } as const;
    expect(steps.map(s => rank[s as keyof typeof rank])).toEqual([...steps.map(s => rank[s as keyof typeof rank])].sort((a, b) => a - b));
    expect(steps).toContain("bullet");
    expect(c.projects!.length).toBe(BUILDS_FLOOR);
    expect(c.sectors!.length).toBe(3);
    for (const g of c.skills) expect(g.items.length).toBeLessThanOrEqual(8);
    // Floors respected: every role keeps its floor bullets.
    for (const e of c.experience) {
      const rule = floorFor(e.company);
      const min = (rule.total ?? 0) + (rule.consulting_engagement ?? 0) + (rule.ai_build ?? 0);
      expect(e.bullets.length, e.company).toBeGreaterThanOrEqual(Math.min(min, start.experience.find(x => x.company === e.company)!.bullets.length));
    }
    // No section dropped.
    expect(c.experience.length).toBe(start.experience.length);
    expect(c.sectors!.length).toBeGreaterThan(0);
    expect(c.skills.length).toBe(start.skills.length);
  });

  it("floors for the current profile: Global Strategy Consultancy 4 consulting + 3 AI builds, others 2, Madcue 1, builds 3", () => {
    expect(floorFor(CONSULTANCY)).toEqual({ consulting_engagement: 4, ai_build: 3 });
    expect(floorFor("Madcue")).toEqual({ total: 1 });
    expect(floorFor("Aranca")).toEqual({ total: 2 });
    expect(BUILDS_FLOOR).toBe(3);
    const r = assembleResume({ profile: fullStructureProfile(), summary: SUMMARY });
    const consultancy = r.content.experience.find(e => e.company === CONSULTANCY)!;
    expect(consultancy.bullets.filter(b => b.category === "ai_build").length).toBeGreaterThanOrEqual(3);
    expect(consultancy.bullets.filter(b => b.category !== "ai_build").length).toBeGreaterThanOrEqual(4);
  });

  it("page two under half full gets the next most relevant whole bullets", () => {
    const p = fullStructureProfile();
    const base = assembleResume({ profile: p, summary: SUMMARY }).content;
    // Strip back to the floors, then fit: the fill adds whole reserve bullets while they fit.
    const floorsOnly: ResumeContent = {
      ...base,
      experience: base.experience.map(e => ({ ...e, bullets: e.bullets.filter(b => b.floor) })),
      reserve: [...(base.reserve ?? []), ...base.experience.flatMap(e => e.bullets.filter(b => !b.floor).map(b => ({ sourceBulletId: b.sourceBulletId, company: e.company, text: b.text, category: b.category ?? null, score: b.score ?? 0 })))].sort((a, b) => b.score - a.score),
    };
    const before = estimateResumeLines(floorsOnly);
    const fitted = fitToTwoPages(floorsOnly, estimateResumeLines);
    expect(estimateResumeLines(fitted.content)).toBeGreaterThan(before);
    expect(fitted.steps.some(s => s.step === "add")).toBe(true);
    const fill = estimatePagesFromLines(estimateResumeLines(fitted.content));
    if (fill.pages === 2 && (fitted.content.reserve ?? []).length > 0) {
      // Whatever is left in reserve did not fit whole.
      expect(estimateResumeLines(fitted.content)).toBeLessThanOrEqual(FIT_LINES);
    }
  });
});

// ─── Real export (opt-in: needs LibreOffice) ───────────────────────────
// RESUME_LIVE_EXPORT=1 npx vitest run lib/__tests__/resume-structure.golden.test.ts
// The full export pipeline in every mode: DOCX -> PDF -> pdf-parse, the
// confidentiality gate on both texts, the PDF heading gate, and the E1
// structure check on the final DOCX. RESUME_LIVE_EXPORT_DIR saves the PDFs.
describe.runIf(process.env.RESUME_LIVE_EXPORT === "1")("real export in every mode (LibreOffice)", () => {
  for (const mode of MODES) {
    it(`${mode}: at most two A4 pages, headings in order, gates pass`, { timeout: 300_000 }, async () => {
      const { runResumeExport } = await import("../server/resume-export-pipeline");
      const p = fullStructureProfile();
      mockModel(p, REQS);
      const r = await generateResumeContent(p, app("Senior Manager", REQS), undefined, mode);
      const ex = await runResumeExport({ resumeContent: r.data, archetype: r.archetype, profile: p });
      if (!ex.ok) throw new Error(`export rejected: ${JSON.stringify(ex.body)}`);
      const check = checkResumeStructure(await readDocxParagraphs(ex.docxBuffer), p, { subLabelCompanies: [CONSULTANCY] });
      console.log(`LIVE ${mode}: pages=${ex.pageCount} pageTwo=${ex.pageTwoFillPercent}% steps=${ex.fill.steps.map(s => s.action).join(",")} structure=${check.ok ? "PASS" : check.errors.join("; ")}`);
      if (process.env.RESUME_LIVE_EXPORT_DIR) {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(`${process.env.RESUME_LIVE_EXPORT_DIR}/golden-${mode}.pdf`, ex.pdfBuffer);
      }
      expect(ex.pageCount).toBeLessThanOrEqual(2);
      expectGolden(check, mode);
      // The exported PDF states this job's Part 3 figure: consulting "10+ years", AI "8 years".
      const { extractPdfText } = await import("../server/resume-pdf-pipeline");
      const pdfText = (await extractPdfText(ex.pdfBuffer)).text.replace(/\s+/g, " ");
      expect(pdfText, mode).toContain(`with ${YEARS_BY_MODE[mode]} years of experience`);
    });
  }
});

// ─── Item 6: side builds versus employer tools ─────────────────────────

describe("item 6: INDEPENDENT BUILDS renders side builds only", () => {
  it("proposes employer_tool for a project that matches an experience bullet or names an employer, else side_build", async () => {
    const { proposeProjectKind } = await import("../project-kind");
    const p = fullStructureProfile();
    const byName = Object.fromEntries(p.projects.map(x => [x.name, proposeProjectKind(x, p)]));
    expect(byName["Capital Projects Intelligence Toolkit"]).toMatchObject({ kind: "employer_tool", employer: CONSULTANCY });
    expect(byName["Document Intelligence (RAG)"]).toMatchObject({ kind: "employer_tool", employer: "Aranca" });
    expect(byName["Aranca Research Copilot"]).toMatchObject({ kind: "employer_tool", employer: "Aranca" });
    for (const side of ["Ledger Lens", "Grid Planner", "Deal Room Notes", "Tariff Watch", "Pitch Parser"]) expect(byName[side].kind, side).toBe("side_build");
  });

  it("the person's choice wins over the proposal", () => {
    const p = fullStructureProfile();
    p.projects = p.projects.map(x => (x.name === "Pitch Parser" ? { ...x, kind: "employer_tool" as const, employer: CONSULTANCY, kindConfirmed: true } : x));
    const builds = assembleResume({ profile: p, summary: SUMMARY }).content.projects!.map(x => x.name);
    expect(builds).not.toContain("Pitch Parser");
    expect(builds).toEqual(expect.arrayContaining(["Ledger Lens", "Grid Planner", "Deal Room Notes", "Tariff Watch"]));
  });

  it("the duplicate check catches an employer tool forced into INDEPENDENT BUILDS (the check is real)", async () => {
    const p = fullStructureProfile();
    const c = assembleResume({ profile: p, summary: SUMMARY }).content;
    const forced = { ...c, projects: [...(c.projects ?? []), { sourceBulletId: "t1", name: "Capital Projects Intelligence Toolkit", description: "Knowledge system with AI agents for benchmarking and risk analysis." }] };
    const paragraphs = await readDocxParagraphs(await generateResumeDocxBuffer(forced));
    const check = checkResumeStructure(paragraphs, p, { subLabelCompanies: [CONSULTANCY] });
    expect(check.duplicates.join("\n")).toMatch(/same engagement in EXPERIENCE and INDEPENDENT BUILDS: .*Capital Projects Intelligence Toolkit/);
  });

  it("the duplicate check also covers education lines", async () => {
    const { crossSectionDuplicates } = await import("../resume-structure-check");
    const sat = "Worked on the control system of a satellite during a student project, co-authoring published research papers.";
    expect(crossSectionDuplicates([{ section: "EXPERIENCE", text: sat }, { section: "EDUCATION AND PUBLICATIONS", text: sat }])).toHaveLength(1);
  });
});

// ─── Item 1: per-role maximums (the taper) ─────────────────────────────

describe("item 1: per-role maximums restore the taper", () => {
  beforeEach(() => vi.mocked(chatJSON).mockReset());

  function longProfile() {
    const p = fullStructureProfile();
    const extra = (company: string, n: number, cat?: "ai_build") => Array.from({ length: n }, (_, i) =>
      `Delivered ${company.split(" ")[0]} workstream ${i + 1} covering scope item ${i + 1}, stakeholders ${i + 1} and review ${i + 1}${cat ? " with an AI agent" : ""}.`);
    return {
      ...p,
      experience: p.experience.map((e, k) => {
        const add = k === 0 ? [...extra(e.company, 6), ...extra(`${e.company} AI`, 4, "ai_build")] : extra(e.company, 10);
        const tags = k === 0 ? { ...(e.bulletTags ?? {}), ...Object.fromEntries(extra(`${e.company} AI`, 4, "ai_build").map(t => [t, "ai_build" as const])) } : e.bulletTags;
        return { ...e, bullets: `${e.bullets}\n${add.join("\n")}`, bulletTags: tags };
      }),
    };
  }

  it("config: current 12 (7 consulting, 5 AI builds), previous 9, next two 4, older 3, builds at most 5", async () => {
    const { maximumFor, BUILDS_MAX } = await import("../resume-structure");
    expect(maximumFor(0)).toEqual({ total: 12, consulting_engagement: 7, ai_build: 5 });
    expect([maximumFor(1), maximumFor(2), maximumFor(3), maximumFor(4), maximumFor(9)].map(m => m.total)).toEqual([9, 4, 4, 3, 3]);
    expect(BUILDS_MAX).toBe(5);
  });

  for (const mode of MODES) {
    it(`${mode}: no role exceeds its maximum and no older role has more bullets than the current role`, async () => {
      const { maximumFor } = await import("../resume-structure");
      const p = longProfile();
      mockModel(p, REQS);
      const r = await generateResumeContent(p, app("Senior Manager", REQS), undefined, mode);
      const counts = r.data.experience.map(e => e.bullets.length);
      r.data.experience.forEach((e, k) => {
        expect(e.bullets.length, e.company).toBeLessThanOrEqual(maximumFor(k).total!);
        if (k > 0) expect(e.bullets.length, e.company).toBeLessThanOrEqual(counts[0]);
      });
      const cur = r.data.experience[0];
      expect(cur.bullets.filter(b => b.category === "ai_build").length).toBeLessThanOrEqual(5);
      expect(cur.bullets.filter(b => b.category !== "ai_build").length).toBeLessThanOrEqual(7);
      expect(r.data.projects!.length).toBeLessThanOrEqual(5);
      // The same holds on the rendered DOCX.
      const check = checkResumeStructure(await readDocxParagraphs(await generateResumeDocxBuffer(r.data)), p, { subLabelCompanies: [CONSULTANCY] });
      expect(check.errors.filter(e => /maximum|more than the current role|at most/.test(e)), mode).toEqual([]);
    });
  }

  it("once the maximums are reached it fills with builds up to 5, then every sector and skills line; it never pads", async () => {
    const p = longProfile();
    const r = assembleResume({ profile: p, summary: SUMMARY });
    expect(r.content.projects!.length).toBe(5);
    expect(r.content.sectors!.length).toBe(p.sectorExperience!.length);
    expect(r.content.skills.length).toBe(Object.keys(p.skills).length);
    // Reserve bullets that would break a maximum are never added, however much room page two has.
    const { addNextFromReserve, maximumFor } = await import("../resume-structure");
    expect((r.content.reserve ?? []).length).toBeGreaterThan(0);
    let c = r.content;
    for (let i = 0; i < 80; i++) { const n = addNextFromReserve(c); if (!n) break; c = n.content; }
    c.experience.forEach((e, k) => {
      expect(e.bullets.length, e.company).toBeLessThanOrEqual(maximumFor(k).total!);
      if (k > 0) expect(e.bullets.length, e.company).toBeLessThanOrEqual(c.experience[0].bullets.length);
    });
    expect((c.reserve ?? []).length).toBeGreaterThan(0); // left in reserve, not padded in
  });

  it("page two under half full with only capped bullets left: export proceeds with the warning, never pads", async () => {
    const { measureAndFill, UNDERFILL_WARNING } = await import("../resume-measure-fill");
    const p = longProfile();
    const c = assembleResume({ profile: p, summary: SUMMARY }).content;
    const capped = { ...c, experience: c.experience.map((e, k) => ({ ...e, bullets: e.bullets.slice(0, k === 0 ? 12 : k === 1 ? 9 : k < 4 ? 4 : 3) })) };
    const r = await measureAndFill(capped, "consulting", 2, async () => ({ pageCount: 2, pageTwoFillPercent: 20 }));
    expect(r.addedIds.every(id => !capped.experience.some(e => e.bullets.some(b => b.sourceBulletId === id)))).toBe(true);
    for (const [k, e] of r.content.experience.entries()) expect(e.bullets.length).toBeLessThanOrEqual([12, 9, 4, 4][k] ?? 3);
    expect(r.warning === null || r.warning === UNDERFILL_WARNING).toBe(true);
  });
});

// ─── Round 3, item 3: only confirmed side builds render ─────────────────

describe("round 3, item 3: INDEPENDENT BUILDS renders only projects confirmed as side builds", () => {
  it("Global Strategy Consultancy tools proposed as side builds but unconfirmed never render; confirmed side builds do", async () => {
    const p = fullStructureProfile();
    // As in the live run: Global Strategy Consultancy tools whose wording matched no bullet, so the proposal said "side build".
    p.projects = [
      ...p.projects,
      { id: "b1", name: "Multi-agent Workplan Generator", description: "Generates workplans with multiple agents.", stack: "", outcomes: "", repoUrl: "" },
      { id: "b2", name: "Portfolio Tracker", description: "Tracks a portfolio of capital projects.", stack: "", outcomes: "", repoUrl: "" },
    ] as typeof p.projects;
    const { proposeProjectKind } = await import("../project-kind");
    expect(proposeProjectKind(p.projects.find(x => x.id === "b2")!, p).kind).toBe("side_build");
    const names = assembleResume({ profile: p, summary: SUMMARY }).content.projects!.map(x => x.name);
    expect(names).not.toContain("Multi-agent Workplan Generator");
    expect(names).not.toContain("Portfolio Tracker");
    expect(names.every(n => ["Ledger Lens", "Grid Planner", "Deal Room Notes", "Tariff Watch", "Pitch Parser"].includes(n))).toBe(true);
  });

  it("fewer than 3 confirmed: the confirmed ones render, the check reports a data warning (not a structure failure), and the health check warns", async () => {
    const p = fullStructureProfile();
    p.projects = p.projects.map(x => (["p1", "p2"].includes(x.id) ? x : { ...x, kindConfirmed: false }));
    const c = assembleResume({ profile: p, summary: SUMMARY }).content;
    expect(c.projects!.map(x => x.name)).toEqual(expect.arrayContaining(["Ledger Lens", "Grid Planner"]));
    expect(c.projects).toHaveLength(2);
    const check = checkResumeStructure(await readDocxParagraphs(await generateResumeDocxBuffer(c)), p, { subLabelCompanies: [CONSULTANCY] });
    expect(check.errors.filter(e => /builds/.test(e))).toEqual([]);
    expect(check.warnings).toEqual([expect.stringMatching(/^only 2 project\(s\) confirmed as side builds/)]);
    const { profileHealth } = await import("../profile-health");
    expect(profileHealth(p).issues.some(i => /^Only 2 project\(s\) confirmed as side builds/.test(i.message))).toBe(true);
  });
});

// ─── Round 3, item 4: duplicates within a section ───────────────────────

describe("round 3, item 4: no engagement twice, within a section or across sections", () => {
  const SCHED_A = { id: "k1", name: "Knowledge Graph-linked Schedule Optimization Platform", description: "Optimises construction schedules with a knowledge graph of past projects.", stack: "", outcomes: "", repoUrl: "", kind: "side_build" as const, kindConfirmed: true };
  const SCHED_B = { id: "k2", name: "Scheduling Platform", description: "Builds project schedules from activity lists.", stack: "", outcomes: "", repoUrl: "", kind: "side_build" as const, kindConfirmed: true };

  it("two builds for one tool under different names: only the more relevant one renders", async () => {
    const { sameBuildName } = await import("../project-kind");
    expect(sameBuildName(SCHED_A.name, SCHED_B.name)).toBe(true);
    expect(sameBuildName("Ledger Lens", "Grid Planner")).toBe(false);
    const p = fullStructureProfile();
    p.projects = [...p.projects, SCHED_A, SCHED_B] as typeof p.projects;
    const c = assembleResume({ profile: p, summary: SUMMARY, orders: { builds: [SCHED_B.name, SCHED_A.name] } }).content;
    const names = c.projects!.map(x => x.name);
    expect(names.filter(n => /Schedul/.test(n))).toEqual(["Scheduling Platform"]);
    const check = checkResumeStructure(await readDocxParagraphs(await generateResumeDocxBuffer(c)), p, { subLabelCompanies: [CONSULTANCY] });
    expect(check.duplicates).toEqual([]);
  });

  it("the check catches both builds when forced onto the page (within-section case)", async () => {
    const p = fullStructureProfile();
    p.projects = [...p.projects, SCHED_A, SCHED_B] as typeof p.projects;
    const c = assembleResume({ profile: p, summary: SUMMARY }).content;
    const forced = { ...c, projects: [...c.projects!.filter(x => !/Schedul/.test(x.name)), { sourceBulletId: "k1", name: SCHED_A.name, description: SCHED_A.description }, { sourceBulletId: "k2", name: SCHED_B.name, description: SCHED_B.description }] };
    const check = checkResumeStructure(await readDocxParagraphs(await generateResumeDocxBuffer(forced)), p, { subLabelCompanies: [CONSULTANCY] });
    expect(check.duplicates.join("\n")).toMatch(/same engagement twice in INDEPENDENT BUILDS: .*Schedul/);
  });

  it("a duplicate education line within an entry is dropped, and the check catches it when forced", async () => {
    const p = fullStructureProfile();
    const SAT = "Worked on the control system of a satellite during a student project, co-authoring published research papers.";
    p.education = [{ ...p.education[0], achievements: `${SAT}\n${SAT.replace("co-authoring", "and co-authored")}` }];
    const c = assembleResume({ profile: p, summary: SUMMARY }).content;
    expect(c.education[0].achievements).toHaveLength(1);
    const forced = { ...c, education: [{ ...c.education[0], achievements: [SAT, SAT.replace("co-authoring", "and co-authored")] }] };
    const check = checkResumeStructure(await readDocxParagraphs(await generateResumeDocxBuffer(forced)), p, { subLabelCompanies: [CONSULTANCY] });
    expect(check.duplicates.join("\n")).toMatch(/twice in EDUCATION AND PUBLICATIONS/);
  });
});

// ─── Round 3, item 5: roles with no bullets ─────────────────────────────

describe("round 3, item 5: a shown role renders at least one bullet; a role with none is not rendered and is reported", () => {
  function withEmptyRole() {
    const p = fullStructureProfile();
    p.experience = [...p.experience, { id: "del", company: "Delbomblr Inc", role: "Business Consultant", tenure: "Feb 2018 - Jun 2019", location: "Delhi", current: false, bullets: "" }];
    return p;
  }

  it("a role with no bullets is not rendered, reported with the reason, and the check passes", async () => {
    const p = withEmptyRole();
    const c = assembleResume({ profile: p, summary: SUMMARY }).content;
    expect(c.experience.map(e => e.company)).not.toContain("Delbomblr Inc");
    expect(c.rolesNotRendered).toEqual([{ company: "Delbomblr Inc", role: "Business Consultant", reason: "no bullets in the profile" }]);
    const { paragraphs, check } = await renderAndCheck(c, p);
    expect(paragraphs.some(x => x.text.startsWith("Delbomblr Inc"))).toBe(false);
    expect(check.errors).toEqual([]);
    expect(check.warnings).toContain("Delbomblr Inc | Business Consultant not rendered: no bullets in the profile");
    // Every rendered role has at least one bullet.
    expect(check.bulletsPerRole.every(r => r.bullets > 0)).toBe(true);
  });

  it("even if content carries an empty role, no render path draws its role line", async () => {
    const c = assembleResume({ profile: fullStructureProfile(), summary: SUMMARY }).content;
    const withEmpty = { ...c, experience: [...c.experience, { company: "Delbomblr Inc", role: "Business Consultant", tenure: "Feb 2018 - Jun 2019", location: "Delhi", bullets: [] }] };
    const { resumeContentToMarkdown, buildResumePlan } = await import("../resume-structure");
    expect(buildResumePlan(withEmpty).some(n => n.kind === "roleLine" && n.left.startsWith("Delbomblr"))).toBe(false);
    expect(resumeContentToMarkdown(withEmpty)).not.toContain("Delbomblr");
  });

  it("verify:structure's check fails on any rendered role with no bullets", () => {
    const p = withEmptyRole();
    const paras = [
      { text: "TEST CANDIDATE", isBullet: false, boldText: "" },
      { text: "EXPERIENCE", isBullet: false, boldText: "" },
      { text: "Delbomblr Inc | Business Consultant\tFeb 2018 - Jun 2019 | Delhi", isBullet: false, boldText: "Delbomblr Inc" },
    ];
    const check = checkResumeStructure(paras, { ...p, experience: [p.experience.at(-1)!] }, {});
    expect(check.errors).toContain("Delbomblr Inc | Business Consultant renders with no bullets");
  });

  it("\"Show on resume\" off leaves the role out by choice (not reported as a problem)", () => {
    const p = withEmptyRole();
    p.experience = p.experience.map(e => (e.company === "Madcue" ? { ...e, excludeFromResume: true } : e));
    const c = assembleResume({ profile: p, summary: SUMMARY }).content;
    expect(c.experience.map(e => e.company)).not.toContain("Madcue");
    expect((c.rolesNotRendered ?? []).map(r => r.company)).toEqual(["Delbomblr Inc"]);
  });
});
