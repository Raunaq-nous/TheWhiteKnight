// SKILL EVIDENCE. The resume lists one line per category from
// profile.skills (lib/resume-structure.ts; the old 2x6 cap is gone), and a
// listed skill must be EVIDENCED in the profile's own bullets (config
// skillEvidencePatterns, else most of its words in a bullet); an unevidenced
// skill is never listed.

import type { ResumeSkillGroup } from "./resume-schema";
import { tokens } from "./resume-jd";
import profileRulesConfig from "../config/profile-rules.json";

const cfg = profileRulesConfig as { skillEvidencePatterns?: Record<string, string> };
const EVIDENCE: Map<string, RegExp> = new Map(Object.entries(cfg.skillEvidencePatterns ?? {}).map(([k, v]) => [k.toLowerCase(), new RegExp(v, "i")]));


export type EvidenceBullet = { sourceBulletId: string; text: string };
export type SkillEvidence = { skill: string; sourceBulletId: string };

/** The first selected bullet that evidences `skill`, or null. */
export function evidenceFor(skill: string, bullets: EvidenceBullet[]): string | null {
  const pattern = EVIDENCE.get(skill.toLowerCase());
  const words = [...tokens(skill)];
  // "Go", "C", "R", "UX": too short to be a token, so the exact word, in its own capitals.
  const exact = words.length ? null : new RegExp(`(^|[^A-Za-z0-9+#])${skill.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9+#]|$)`);
  for (const b of bullets) {
    if (pattern ? pattern.test(b.text) : exact ? !!skill.trim() && exact.test(b.text) : words.length > 0 && words.filter(w => tokens(b.text).has(w)).length / words.length >= 0.5) {
      return b.sourceBulletId;
    }
  }
  return null;
}

/** Each listed skill with the bullet id that evidences it (null when none does). */
export function skillEvidence(groups: ResumeSkillGroup[], bullets: EvidenceBullet[]): { skill: string; sourceBulletId: string | null }[] {
  return groups.flatMap(g => g.items.map(skill => ({ skill, sourceBulletId: evidenceFor(skill, bullets) })));
}

/** Drops every skill no selected bullet evidences, and any row left empty. */
export function keepEvidencedSkills(groups: ResumeSkillGroup[], bullets: EvidenceBullet[]): ResumeSkillGroup[] {
  return groups
    .map(g => ({ ...g, items: g.items.filter(item => evidenceFor(item, bullets) !== null) }))
    .filter(g => g.items.length > 0);
}
