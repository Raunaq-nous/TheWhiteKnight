import { describe, it, expect } from "vitest";
// Measure-and-fill on the real PDF uses the same two-page steps as the
// generator (lib/resume-structure.ts reduceOneStep / addNextFromReserve).
import { measureAndFill, MAX_FILL_ITERATIONS, UNDERFILL_WARNING, type MeasureFn } from "../resume-measure-fill";
import { addNextFromReserve, reduceOneStep } from "../resume-structure";
import { roleSubLabelGroups, anyRoleUsesSubLabels, CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL } from "../resume-sublabels";
import { buildDocxPlan } from "../resume-docx";
import { runPdfExtractionGate } from "../resume-pdf-extract-gate";
import { resolveResumeSelections } from "../resume-selection";
import { bulletId } from "../profile-bullets";
import { getSeedProfile, type Profile } from "../profile";
import type { ResumeContent, ReserveBullet } from "../resume-schema";

// Every token unique per bullet, so the same-engagement dedupe never merges fixtures.
const LONG = (n: number) => Array.from({ length: 14 }, (_, k) => `tok${n}x${k}`).join(" ") + ".";

function content(bulletsPerRole: number, reserve: number): ResumeContent {
  const companies = ["Alpha", "Beta", "Gamma"];
  let p = 0;
  return {
    name: "Jordan Lee", contactLine: "j@example.com | 555-0100", summary: "Consulting manager.",
    experience: companies.map((c, ci) => ({
      company: c, role: "Manager", tenure: "2020 - 2024",
      bullets: Array.from({ length: bulletsPerRole }, (_, i) => ({ sourceBulletId: `e_${c}${i}`, text: `${c} ${LONG(ci * 10 + i)}`, priority: ++p })),
    })),
    education: [], skills: [],
    reserve: Array.from({ length: reserve }, (_, i): ReserveBullet => ({
      sourceBulletId: `e_r${i}`, company: companies[i % 3], text: LONG(i + 30), score: 1 - i / 100,
    })),
  } as ResumeContent;
}

const bullets = (c: ResumeContent) => c.experience.reduce((n, e) => n + e.bullets.length, 0);

/** A fake PDF: 4 lines of page per bullet, 62 lines a page. */
const fakeMeasure = (linesPerBullet = 4, fixed = 30): MeasureFn => async (c, pages) => {
  const lines = fixed + bullets(c) * linesPerBullet;
  if (pages === 1) return { pageCount: Math.max(1, Math.ceil(lines / 62)), pageTwoFillPercent: null };
  const pageCount = Math.max(1, Math.ceil(lines / 62));
  return { pageCount, pageTwoFillPercent: pageCount === 2 ? Math.round(((lines - 62) / 62) * 100) : null };
};

describe("measureAndFill (export, against a measured PDF)", () => {
  it("adds eligible reserve bullets until page two is at least 50% full", async () => {
    const start = content(3, 12); // 9 bullets: 66 lines, page two ~6%
    const r = await measureAndFill(start, "consulting", 2, fakeMeasure());
    expect(r.steps[0].action).toBe("added");
    expect(r.steps.at(-1)!.action).toBe("ok");
    expect(r.measurement.pageCount).toBe(2);
    expect(r.measurement.pageTwoFillPercent!).toBeGreaterThanOrEqual(50);
    expect(bullets(r.content)).toBe(9 + r.addedIds.length);
    expect(r.warning).toBeNull();
  });

  it("reduces the lowest-ranked bullet above its floor when the PDF reaches 3 pages", async () => {
    const start = content(8, 0); // 24 bullets: 126 lines, 3 pages
    const r = await measureAndFill(start, "consulting", 2, fakeMeasure());
    expect(r.steps[0].action).toBe("reduced");
    expect(r.measurement.pageCount).toBe(2);
    expect(r.droppedIds[0]).toBe("e_Gamma7"); // highest priority number = lowest ranked
  });

  it("never drops a floor bullet: when only floors remain over two pages it stops (cannot-reduce)", async () => {
    const start = content(8, 0);
    start.experience = start.experience.map(e => ({ ...e, bullets: e.bullets.map(b => ({ ...b, floor: true })) }));
    const r = await measureAndFill(start, "consulting", 2, fakeMeasure());
    expect(r.steps.map(x => x.action)).toEqual(["cannot-reduce"]);
    expect(bullets(r.content)).toBe(24);
  });

  it("an addition that spills onto page three is taken straight back out", async () => {
    const m: MeasureFn = async c => (bullets(c) > 9 ? { pageCount: 3, pageTwoFillPercent: null } : { pageCount: 2, pageTwoFillPercent: 20 });
    const r = await measureAndFill(content(3, 4), "consulting", 2, m);
    expect(r.steps.slice(0, 2).map(x => x.action)).toEqual(["added", "removed-last-addition"]);
    expect(bullets(r.content)).toBeLessThanOrEqual(9);
  });

  it("when eligible content runs out it stops and exports WITH A WARNING: no padding, no block, no one-page fallback", async () => {
    const start = content(3, 0);
    const r = await measureAndFill(start, "consulting", 2, fakeMeasure());
    expect(r.steps.map(s => s.action)).toEqual(["content-exhausted"]);
    expect(r.maxPages).toBe(2);
    expect(bullets(r.content)).toBe(9); // nothing padded in
    expect(r.underfilledWithReserve).toBe(true);
    expect(r.warning).toBe(UNDERFILL_WARNING);
  });

  it(`caps at ${MAX_FILL_ITERATIONS} iterations`, async () => {
    // A PDF that flips between overflowing and under-filled on every render.
    let calls = 0;
    const flaky: MeasureFn = async () => (++calls % 2 ? { pageCount: 3, pageTwoFillPercent: null } : { pageCount: 2, pageTwoFillPercent: 10 });
    const r = await measureAndFill(content(6, 300), "consulting", 2, flaky);
    expect(r.steps).toHaveLength(MAX_FILL_ITERATIONS);
    expect(r.steps.at(-1)!.action).toBe("iterations-exhausted");
  });

  it("never re-adds a bullet it dropped for overflow", async () => {
    const m: MeasureFn = async c => {
      const n = bullets(c);
      return n > 15 ? { pageCount: 3, pageTwoFillPercent: null } : { pageCount: 2, pageTwoFillPercent: n >= 13 ? 60 : 20 };
    };
    const r = await measureAndFill(content(3, 20), "consulting", 2, m);
    for (const id of r.droppedIds) expect(r.content.experience.flatMap(e => e.bullets.map(b => b.sourceBulletId))).not.toContain(id);
    expect(r.steps.at(-1)!.action).toBe("ok");
  });

  it("addNextFromReserve skips a reserve bullet describing an engagement already shown, and any the person unchecked", () => {
    const c = content(2, 0);
    const dup = c.experience[0].bullets[0];
    expect(addNextFromReserve({ ...c, reserve: [{ sourceBulletId: "e_dup", company: "Alpha", text: dup.text, score: 1 }] })).toBeNull();
    expect(addNextFromReserve({ ...c, reserve: [{ sourceBulletId: "e_new", company: "Alpha", text: LONG(900), score: 1 }], excludedBulletIds: ["e_new"] })).toBeNull();
    expect(addNextFromReserve({ ...c, reserve: [{ sourceBulletId: "e_new", company: "Alpha", text: LONG(900), score: 1 }] })!.id).toBe("e_new");
  });
});

describe("the reduction ladder (C4)", () => {
  it("builds down to 3, then sectors down to 3, then skill items to 8, then bullets; a section is never removed", () => {
    const c: ResumeContent = {
      ...content(3, 0),
      projects: Array.from({ length: 5 }, (_, i) => ({ sourceBulletId: `p${i}`, name: `B${i}`, description: "d" })),
      sectors: Array.from({ length: 5 }, (_, i) => ({ sector: `S${i}`, items: ["a"] })),
      skills: [{ category: "K", items: Array.from({ length: 12 }, (_, i) => `k${i}`) }],
    };
    const steps: string[] = [];
    let x: ResumeContent = c;
    for (let i = 0; i < 20; i++) { const r = reduceOneStep(x); if (!r) break; steps.push(r.step.step); x = r.content; }
    expect(steps.slice(0, 6)).toEqual(["builds", "builds", "sectors", "sectors", "skills", "bullet"]);
    expect(x.projects).toHaveLength(3);
    expect(x.sectors).toHaveLength(3);
    expect(x.skills[0].items).toHaveLength(8);
    expect(x.experience).toHaveLength(3);
  });
});

describe("pdf extraction gate: under-fill never blocks while the fill could still add", () => {
  const c = content(2, 0);
  const text = c.experience.flatMap(e => [e.company, ...e.bullets.map(b => b.text)]).join("\n") + "\nJordan Lee";
  const extracted = { text, numpages: 2, pageTexts: [text + "x".repeat(4000), "short tail"] };
  it("blocks a nearly empty page two by default", () => {
    expect(runPdfExtractionGate(extracted, c, "consulting", 2).errors.join(" ")).toMatch(/Page two is only/);
  });
  it("reports but does not block when allowUnderfilledPageTwo is set", () => {
    const r = runPdfExtractionGate(extracted, c, "consulting", 2, { allowUnderfilledPageTwo: true });
    expect(r.errors.join(" ")).not.toMatch(/Page two is only/);
    expect(r.pageTwoFillPercent).not.toBeNull();
  });
});

describe("sub-labels render from bullet category tags", () => {
  const tagged = (): ResumeContent => {
    const c = content(0, 0);
    c.experience = [{
      company: "Global Strategy Consultancy and Company", role: "Project Leader", tenure: "2025 - Present", subLabels: true,
      bullets: [
        { sourceBulletId: "e_a", text: "Built a workflow studio.", priority: 2, category: "ai_build" },
        { sourceBulletId: "e_b", text: "Led a concept selection study.", priority: 1, category: "consulting_engagement" },
        { sourceBulletId: "e_c", text: "Built a scheduling agent.", priority: 4, category: "ai_build" },
        { sourceBulletId: "e_d", text: "Led a market entry study.", priority: 3, category: "consulting_engagement" },
      ],
    }];
    return c;
  };

  it("labels a role only when its switch is on (preview helper), consulting first; no count rule", () => {
    const groups = roleSubLabelGroups(tagged().experience[0])!;
    expect(groups.map(g => g.label)).toEqual([CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL]);
    expect(groups[0].bullets[0].sourceBulletId).toBe("e_b");
    expect(roleSubLabelGroups({ subLabels: false, bullets: tagged().experience[0].bullets })).toBeNull();
    // Switch on with one AI build and one engagement: split anyway (the 2-and-2 rule is gone).
    expect(roleSubLabelGroups({ subLabels: true, bullets: tagged().experience[0].bullets.slice(0, 2) })!.map(g => g.label)).toEqual([CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL]);
    expect(anyRoleUsesSubLabels(content(2, 0).experience)).toBe(false);
    expect(anyRoleUsesSubLabels(tagged().experience)).toBe(true);
  });

  it("the DOCX plan emits both sub-labels for tagged bullets, whatever the mode", () => {
    const plan = buildDocxPlan(tagged());
    const labels = plan.filter(n => n.kind === "subLabel").map(n => (n as { text: string }).text);
    expect(labels).toEqual([CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL]);
  });
});

describe("resolveResumeSelections never cuts a bullet (Part B text integrity)", () => {
  const text = "Led a concept selection study for a national oil and gas company, " + "structuring the options, the economics and the decision record for the board, ".repeat(3) + "saving 12% of capex.";
  const profile: Profile = { ...getSeedProfile(), experience: [{ id: "a", company: "Global Strategy Consultancy and Company", role: "PL", tenure: "2025", location: "", current: true, bullets: text }] };
  const raw = { ...content(0, 0), experience: [{ company: "Global Strategy Consultancy and Company", role: "PL", tenure: "2025", bullets: [{ sourceBulletId: bulletId("experience", "Global Strategy Consultancy and Company", text), text: "", priority: 1 }] }] } as ResumeContent;
  it("keeps a 300+ char bullet whole, as the profile text", () => {
    expect(text.length).toBeGreaterThan(300);
    expect(resolveResumeSelections(raw, profile).experience[0].bullets[0].text).toBe(text);
  });
});
