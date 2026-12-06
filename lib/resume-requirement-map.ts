// The interactive resume builder's data model: a JD requirement -> profile
// evidence coverage map, and the pure logic behind the checkbox draft.
//
// Evidence is matched by SOURCE BULLET ID, never by text, so bold markers or
// whitespace can never make a bullet look "removed". For each requirement
// the builder says exactly one of:
//   - covered:            its evidence bullet is on the draft;
//   - removed_by_user:    the person unchecked that bullet;
//   - left_out_by_system: the system left it out (relevance or space), with a
//                         one-click "add it back";
//   - not_in_profile:     the profile has nothing for it: the only case that
//                         asks the person for a new engagement.
//
// Generating the map itself needs LLM judgment (requirementMapPrompt,
// app/api/resume/requirement-map/route.ts); everything here is deterministic
// and client-side.

import type { ResumeContent } from "./resume-schema";
import type { RequirementCoverage } from "./schemas";

export type { RequirementCoverage, ResumeRequirementMap } from "./schemas";
export type CoverageRating = "strong" | "weak" | "none";
export type CoverageStatus = "covered" | "removed_by_user" | "left_out_by_system" | "not_in_profile";

export type LiveCoverage = RequirementCoverage & {
  liveRating: CoverageRating;
  status: CoverageStatus;
  /** True the moment the person's own uncheck drops a covered requirement. */
  lostEvidence: boolean;
  /** For left_out_by_system: the bullet id to add back. */
  addBackId?: string | null;
};

/** Text normalised for a last-resort match when an evidence id could not be resolved (bold markers and spacing ignored). */
export function normaliseBulletText(text: string): string {
  return text.replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

export type DraftIds = {
  /** Ids of every bullet and build currently on the draft (checked). */
  included: Set<string>;
  /** Ids the person unchecked. */
  unchecked: Set<string>;
  /** Normalised texts on the draft, used only when an evidence id is missing. */
  includedTexts?: Set<string>;
  uncheckedTexts?: Set<string>;
};

/** Each requirement's live status against the draft, matched by bullet id. */
export function recomputeCoverage(requirements: RequirementCoverage[], draft: DraftIds): LiveCoverage[] {
  return requirements.map(req => {
    if (!req.evidence || req.rating === "none") {
      return { ...req, liveRating: "none", status: "not_in_profile", lostEvidence: false, addBackId: null };
    }
    const id = req.evidence.sourceBulletId ?? null;
    const text = normaliseBulletText(req.evidence.bulletText ?? "");
    const included = id ? draft.included.has(id) : !!draft.includedTexts?.has(text);
    if (included) return { ...req, liveRating: req.rating, status: "covered", lostEvidence: false, addBackId: null };
    const unchecked = id ? draft.unchecked.has(id) : !!draft.uncheckedTexts?.has(text);
    if (unchecked) return { ...req, liveRating: "none", status: "removed_by_user", lostEvidence: true, addBackId: null };
    return { ...req, liveRating: "none", status: "left_out_by_system", lostEvidence: false, addBackId: id };
  });
}

// ---------------------------------------------------------------------------
// Checkbox state: every bullet and build on the draft, pre-checked. Sections
// cannot be unchecked: the structure is fixed (lib/resume-structure.ts).
// ---------------------------------------------------------------------------

export type BuilderCheckedState = {
  experience: boolean[][]; // [entryIndex][bulletIndex]
  projects: boolean[];
};

export function defaultCheckedState(content: ResumeContent): BuilderCheckedState {
  return {
    experience: content.experience.map(e => e.bullets.map(() => true)),
    projects: (content.projects ?? []).map(() => true),
  };
}

/**
 * The draft with only what is checked. Every role stays (its role line
 * always renders); an unchecked bullet is recorded in excludedBulletIds so
 * no later step puts it back.
 */
export function applyCheckedState(content: ResumeContent, checked: BuilderCheckedState): ResumeContent {
  const unchecked: string[] = [];
  const experience = content.experience.map((e, i) => ({
    ...e,
    bullets: e.bullets.filter((b, j) => {
      const keep = checked.experience[i]?.[j] ?? true;
      if (!keep) unchecked.push(b.sourceBulletId);
      return keep;
    }),
  }));
  const projects = (content.projects ?? []).filter((p, i) => {
    const keep = checked.projects[i] ?? true;
    if (!keep) unchecked.push(p.sourceBulletId);
    return keep;
  });
  return {
    ...content,
    experience,
    projects,
    excludedBulletIds: [...new Set([...(content.excludedBulletIds ?? []), ...unchecked])],
  };
}

/** The ids on the draft and the ids the person unchecked, for recomputeCoverage. */
export function draftIds(original: ResumeContent, applied: ResumeContent): DraftIds {
  const included = new Set<string>();
  const includedTexts = new Set<string>();
  for (const e of applied.experience) for (const b of e.bullets) { included.add(b.sourceBulletId); includedTexts.add(normaliseBulletText(b.text)); }
  for (const p of applied.projects ?? []) { included.add(p.sourceBulletId); includedTexts.add(normaliseBulletText(p.description)); }
  const unchecked = new Set<string>();
  const uncheckedTexts = new Set<string>();
  for (const e of original.experience) for (const b of e.bullets) if (!included.has(b.sourceBulletId)) { unchecked.add(b.sourceBulletId); uncheckedTexts.add(normaliseBulletText(b.text)); }
  for (const p of original.projects ?? []) if (!included.has(p.sourceBulletId)) { unchecked.add(p.sourceBulletId); uncheckedTexts.add(normaliseBulletText(p.description)); }
  return { included, unchecked, includedTexts, uncheckedTexts };
}

// ---------------------------------------------------------------------------
// Messages: one per status, never blaming the person for the system's choice.
// ---------------------------------------------------------------------------

function countRequirementMentions(requirement: string, jdText: string): number {
  const key = requirement.toLowerCase().trim();
  if (!key || !jdText) return 0;
  const haystack = jdText.toLowerCase();
  let count = 0;
  let pos = 0;
  for (;;) {
    const idx = haystack.indexOf(key, pos);
    if (idx === -1) break;
    count++;
    pos = idx + key.length;
  }
  return count;
}

/** The message for a requirement's status (null when it is covered). */
export function coverageMessage(req: LiveCoverage, jdText = ""): string | null {
  const mentions = countRequirementMentions(req.requirement, jdText);
  const emphasis = mentions >= 2 ? `, which this JD mentions ${mentions} times` : "";
  switch (req.status) {
    case "covered": return null;
    case "removed_by_user": return `You unchecked the bullet covering "${req.requirement}"${emphasis}. Check it again to put it back.`;
    case "left_out_by_system": return `The resume left out the bullet covering "${req.requirement}"${emphasis}, for relevance or space. Add it back?`;
    case "not_in_profile": return `Your profile has nothing that covers "${req.requirement}"${emphasis}. Do you have an engagement that addresses it?`;
  }
}

/**
 * The question asked when a requirement is NOT in the profile: the only case
 * that asks the person for a new engagement. Kept under its old name for
 * the gap-answer flow.
 */
export function buildReactiveProbeQuestion(req: Pick<LiveCoverage, "requirement">, jdText = ""): string {
  return coverageMessage({ ...(req as LiveCoverage), status: "not_in_profile" }, jdText)!;
}

/** Requirements whose evidence the person's own uncheck just removed. */
export function findNewlyUncovered(live: LiveCoverage[]): LiveCoverage[] {
  return live.filter(r => r.lostEvidence);
}

/** Puts a profile bullet the system left out back on the draft (its exact profile text), at the end of its role. */
export function addBulletBack(content: ResumeContent, ref: { id: string; company: string; text: string; category?: "consulting_engagement" | "ai_build" | null }): ResumeContent {
  return {
    ...content,
    experience: content.experience.map(e => (e.company === ref.company && !e.bullets.some(b => b.sourceBulletId === ref.id)
      ? { ...e, bullets: [...e.bullets, { sourceBulletId: ref.id, text: ref.text, priority: e.bullets.length + 1, category: ref.category ?? null, floor: false }] }
      : e)),
    reserve: (content.reserve ?? []).filter(r => r.sourceBulletId !== ref.id),
    excludedBulletIds: (content.excludedBulletIds ?? []).filter(id => id !== ref.id),
  };
}
