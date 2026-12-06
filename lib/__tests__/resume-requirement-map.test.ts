// E5: the requirement map matches evidence by bullet id and gives one of
// three distinct messages: removed by the user, left out by the system (with
// "add it back"), or not in the profile (the only one asking for an engagement).
import { describe, it, expect } from "vitest";
import {
  recomputeCoverage,
  defaultCheckedState,
  applyCheckedState,
  draftIds,
  coverageMessage,
  buildReactiveProbeQuestion,
  findNewlyUncovered,
  addBulletBack,
  RequirementCoverage,
} from "../resume-requirement-map";
import type { ResumeContent } from "../resume-schema";

const B1 = "Delivered board-level recommendation for a multi-billion-dollar nuclear capital program.";
const B2 = "Identified CapEx/OpEx optimization levers delivering an IRR improvement roadmap.";
const B3 = "Redesigned berth scheduling for a port operator across three terminals.";

function content(): ResumeContent {
  return {
    name: "Jordan Lee",
    contactLine: "jordan@example.com | 555-0100",
    summary: "A consultant.",
    projects: [{ sourceBulletId: "p1", name: "Cost Tracker", description: "Built a capital spend dashboard." }],
    experience: [{
      company: "Global Strategy Consultancy", role: "Consultant", tenure: "2020 - Present", location: "",
      bullets: [
        { sourceBulletId: "e1", text: `**Delivered** ${B1.slice("Delivered ".length)}`, priority: 1 },
        { sourceBulletId: "e2", text: B2, priority: 2 },
      ],
    }],
    education: [{ institution: "MIT", degree: "B.S.", years: "2014 - 2018" }],
    skills: [{ category: "Strategy", items: ["Financial modeling"] }],
  } as ResumeContent;
}

const requirements: RequirementCoverage[] = [
  { requirement: "capital project delivery", rating: "strong", reasoning: "r",
    evidence: { sourceType: "experience", sourceId: "Global Strategy Consultancy", bulletText: B1, sourceBulletId: "e1" } },
  { requirement: "cost and schedule optimization", rating: "strong", reasoning: "r",
    evidence: { sourceType: "experience", sourceId: "Global Strategy Consultancy", bulletText: B2, sourceBulletId: "e2" } },
  { requirement: "port operations", rating: "weak", reasoning: "r",
    evidence: { sourceType: "experience", sourceId: "Global Strategy Consultancy", bulletText: B3, sourceBulletId: "e3" } },
  { requirement: "M&A due diligence", rating: "none", evidence: null, reasoning: "Nothing in the profile." },
];

function live(checkedEdit?: (c: ReturnType<typeof defaultCheckedState>) => void) {
  const draft = content();
  const checked = defaultCheckedState(draft);
  checkedEdit?.(checked);
  const applied = applyCheckedState(draft, checked);
  return { applied, coverage: recomputeCoverage(requirements, draftIds(draft, applied)) };
}

describe("checked state: bullets and builds only, the structure is fixed", () => {
  it("everything checked reproduces the original bullets", () => {
    const { applied } = live();
    expect(applied.experience[0].bullets.map(b => b.sourceBulletId)).toEqual(["e1", "e2"]);
    expect(applied.excludedBulletIds).toEqual([]);
  });

  it("a role with every bullet unchecked still renders its role line, and the ids are excluded", () => {
    const { applied } = live(c => { c.experience[0] = [false, false]; });
    expect(applied.experience).toHaveLength(1);
    expect(applied.experience[0].bullets).toEqual([]);
    expect(applied.excludedBulletIds).toEqual(["e1", "e2"]);
  });
});

describe("recomputeCoverage by id: three distinct outcomes", () => {
  it("covered, left out by the system, and not in the profile, with nothing unchecked", () => {
    const { coverage } = live();
    expect(coverage.map(r => r.status)).toEqual(["covered", "covered", "left_out_by_system", "not_in_profile"]);
    expect(coverage[2].addBackId).toBe("e3");
  });

  it("unchecking a bullet gives 'removed', never 'left out' or the engagement question", () => {
    const { coverage } = live(c => { c.experience[0][1] = false; });
    expect(coverage[1].status).toBe("removed_by_user");
    expect(coverage[1].lostEvidence).toBe(true);
    expect(findNewlyUncovered(coverage).map(r => r.requirement)).toEqual(["cost and schedule optimization"]);
    const msg = coverageMessage(coverage[1])!;
    expect(msg).toMatch(/You unchecked/);
    expect(msg).not.toMatch(/engagement/);
  });

  it("a bullet the system left out gives 'add it back'", () => {
    const { coverage } = live();
    const msg = coverageMessage(coverage[2])!;
    expect(msg).toMatch(/left out/);
    expect(msg).toMatch(/Add it back/);
    expect(msg).not.toMatch(/engagement/);
  });

  it("a requirement with no coverage gives the question for a new engagement", () => {
    const { coverage } = live();
    const msg = coverageMessage(coverage[3])!;
    expect(msg).toMatch(/Your profile has nothing/);
    expect(msg).toMatch(/engagement/);
    expect(coverageMessage(coverage[0])).toBeNull();
  });

  it("matching is by id: changing bold markup on the draft or in the evidence does not change the result", () => {
    const draft = content();
    draft.experience[0].bullets[0].text = B1; // bold removed
    const reqs = requirements.map(r => (r.evidence ? { ...r, evidence: { ...r.evidence, bulletText: `**${r.evidence.bulletText}**` } } : r));
    const checked = defaultCheckedState(draft);
    const applied = applyCheckedState(draft, checked);
    expect(recomputeCoverage(reqs, draftIds(draft, applied)).map(r => r.status))
      .toEqual(["covered", "covered", "left_out_by_system", "not_in_profile"]);
  });

  it("an evidence bullet with no id falls back to bold-insensitive text, never to 'removed' by accident", () => {
    const draft = content();
    const applied = applyCheckedState(draft, defaultCheckedState(draft));
    const noId: RequirementCoverage = { ...requirements[0], evidence: { ...requirements[0].evidence!, sourceBulletId: null } };
    expect(recomputeCoverage([noId], draftIds(draft, applied))[0].status).toBe("covered");
  });
});

describe("add it back", () => {
  it("puts the exact profile text back on its role and clears it from excluded and reserve", () => {
    const draft = { ...content(), excludedBulletIds: ["e3"], reserve: [{ sourceBulletId: "e3", company: "Global Strategy Consultancy", text: B3, score: 9 }] } as ResumeContent;
    const next = addBulletBack(draft, { id: "e3", company: "Global Strategy Consultancy", text: B3 });
    expect(next.experience[0].bullets.at(-1)).toMatchObject({ sourceBulletId: "e3", text: B3 });
    expect(next.excludedBulletIds).toEqual([]);
    expect(next.reserve).toEqual([]);
    const applied = applyCheckedState(next, defaultCheckedState(next));
    expect(recomputeCoverage(requirements, draftIds(next, applied))[2].status).toBe("covered");
  });
});

describe("buildReactiveProbeQuestion: specific, never generic", () => {
  it("names the requirement and the JD emphasis count", () => {
    expect(buildReactiveProbeQuestion({ requirement: "M&A due diligence" })).toContain("M&A due diligence");
    const jd = "M&A due diligence matters. Lead M&A due diligence on deals.";
    expect(buildReactiveProbeQuestion({ requirement: "M&A due diligence" }, jd)).toContain("mentions 2 times");
    expect(buildReactiveProbeQuestion({ requirement: "something else" }, jd)).not.toContain("mentions");
  });
});
