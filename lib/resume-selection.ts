// Selection, not writing: a resume bullet is a profile bullet id, and its
// text is ALWAYS that profile bullet's own text, exactly. An id that does
// not resolve is dropped. Nothing is shortened, compressed or rewritten
// (the single-structure rebuild removed the old outcome-preserving
// compression: a bullet too long to fit is left out whole instead).

import { Profile } from "./profile";
import { namesMatch } from "./profile-merge";
import { ResumeContent, ResumeBullet, ResumeProject } from "./resume-schema";
import { ProfileBulletRef, profileBulletIndex } from "./profile-bullets";
import { repairEmDashes } from "./confidentiality-rules";

/** The exact profile text behind an id, or null when the id is unknown. */
export function resolveBulletText(id: string | undefined | null, index: Map<string, ProfileBulletRef>, _maxChars?: number): string | null {
  if (!id) return null;
  const text = index.get(id)?.text;
  return text == null ? null : repairEmDashes(text);
}

/** Re-resolves every bullet and build in the content to the profile's exact text; unknown ids are dropped. */
export function resolveResumeSelections(raw: ResumeContent, profile: Profile, _maxPages?: number): ResumeContent {
  const index = profileBulletIndex(profile);
  const experience = raw.experience.map(e => ({
    ...e,
    bullets: e.bullets
      .map((b): ResumeBullet | null => {
        const ref = index.get(b.sourceBulletId);
        if (!ref || ref.sourceType !== "experience") return null;
        return { ...b, text: repairEmDashes(ref.text), category: ref.category ?? null };
      })
      .filter((b): b is ResumeBullet => b !== null),
  }));
  const projects = (raw.projects ?? [])
    .map((p): ResumeProject | null => {
      const ref = index.get(p.sourceBulletId);
      if (!ref || ref.sourceType !== "project") return null;
      const match = profile.projects?.find(pp => namesMatch(pp.name, ref.sourceId));
      return { ...p, name: repairEmDashes(match?.name ?? ref.sourceId), description: repairEmDashes(ref.text), repoUrl: match?.repoUrl ?? null };
    })
    .filter((p): p is ResumeProject => p !== null);
  return { ...raw, experience, projects };
}
