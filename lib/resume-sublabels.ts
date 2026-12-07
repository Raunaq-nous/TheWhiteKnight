// Experience sub-labels (spec Part 8/9): CONSULTING ENGAGEMENTS, then AI
// BUILDS, on a role only when the person switched it on for that role
// (profile page; default on for the current role only). Client-safe (no docx dependency), so the
// on-screen preview, the DOCX builder and the layout estimate share ONE rule.
//
// Categories are STORED, never guessed: a bullet's category comes from its
// profile entry's bulletTags, assigned once when the bullet is written
// (lib/bullet-category.ts). An untagged bullet is a consulting engagement;
// there is no keyword fallback, because keywords misfile real work (a
// go-to-market engagement that mentions "AI-based" platforms is still an
// engagement).

import type { ResumeBullet } from "./resume-schema";

export const CONSULTING_ENGAGEMENTS_LABEL = "CONSULTING ENGAGEMENTS";
export const AI_BUILDS_LABEL = "AI BUILDS";
export type SubLabel = typeof CONSULTING_ENGAGEMENTS_LABEL | typeof AI_BUILDS_LABEL;

/** The stored category decides; untagged means consulting engagement. */
export function resolveExperienceBulletLabel(bullet: Pick<ResumeBullet, "category"> & Partial<ResumeBullet>): SubLabel {
  return bullet.category === "ai_build" ? AI_BUILDS_LABEL : CONSULTING_ENGAGEMENTS_LABEL;
}

type Groupable = Pick<ResumeBullet, "text" | "category" | "priority">;

/**
 * A role's bullets grouped under the sub-labels, or null for a flat list.
 * The person decides per role ("Split into Consulting engagements and AI
 * builds" on the profile page, copied onto the resume entry as
 * `subLabels`): no count rule. Consulting first, then AI builds, each in
 * priority order. A role whose selected bullets are all one kind renders flat.
 */
export function roleSubLabelGroups<B extends Groupable>(entry: { subLabels?: boolean | null; bullets: B[] }): { label: SubLabel; bullets: B[] }[] | null {
  if (!entry.subLabels) return null;
  const sorted = [...entry.bullets].sort((a, b) => a.priority - b.priority);
  const groups = ([CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL] as SubLabel[])
    .map(label => ({ label, bullets: sorted.filter(b => resolveExperienceBulletLabel(b) === label) }))
    .filter(g => g.bullets.length > 0);
  // Nothing to split when every selected bullet is one kind: a flat list.
  return groups.length === 2 ? groups : null;
}

/** True when at least one role in the content renders sub-labels. */
export function anyRoleUsesSubLabels(experience: { subLabels?: boolean | null; bullets: Groupable[] }[]): boolean {
  return experience.some(e => roleSubLabelGroups(e) !== null);
}
