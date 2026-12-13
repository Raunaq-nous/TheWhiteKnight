// Side builds versus employer tools. profile.projects mixes the person's own
// side builds with tools built inside an employer's engagements; only side
// builds belong in INDEPENDENT BUILDS (an employer tool is already an
// experience bullet under its employer). Each project carries `kind` (and
// `employer` for a tool). For a project with no kind yet, a deterministic
// proposal is the working value until the person confirms it on the profile
// page (`kindConfirmed`). Pure and client-safe.

import type { Profile, ProjectEntry } from "./profile";
import { isSameEngagement } from "./resume-fill";
import { engagementContainment } from "./resume-dedupe";
import { normalizeName } from "./profile-merge";

export type ProjectKind = "side_build" | "employer_tool";
/** evidence: the text the proposal rests on (the matching bullet, the employer named, or the closest bullet). */
export type KindProposal = { kind: ProjectKind; employer: string | null; reason: string; evidence: string };

const STOP = new Set(["the", "a", "an", "and", "of", "for", "to", "in", "on", "with", "ai", "tool", "engine", "platform", "system"]);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 1);

/** True when the project's name (2+ distinctive words) appears inside the text, e.g. a tool named in an experience bullet. */
export function nameAppearsIn(name: string, text: string): boolean {
  const n = words(name);
  if (n.filter(w => !STOP.has(w)).length < 2) return false;
  return ` ${words(text).join(" ")} `.includes(` ${n.join(" ")} `);
}

// A crude stem: "scheduling", "schedule" and "scheduler" all become "schedul".
const stem = (w: string) => w.replace(/(ing|ers|er|es|ed|ion|ions|s|e)$/, "");
/** The distinctive word stems of a build name ("Scheduling Platform" -> {schedul}). */
export function nameStems(name: string): Set<string> {
  return new Set(words(name).filter(w => !STOP.has(w)).map(stem).filter(w => w.length > 2));
}

/** Two build names for the same tool: every distinctive stem of the shorter name is in the longer one. */
export function sameBuildName(a: string, b: string): boolean {
  const [x, y] = [nameStems(a), nameStems(b)].sort((p, q) => p.size - q.size);
  return x.size > 0 && [...x].every(w => y.has(w));
}

/**
 * Two items describe the same engagement: isSameEngagement on the text, a
 * build's name inside the other text, or (two builds) the same tool under
 * two names, e.g. "Scheduling Platform" and "Knowledge Graph-linked
 * Schedule Optimization Platform".
 */
export function sameEngagementAcross(a: { text: string; name?: string }, b: { text: string; name?: string }): boolean {
  if (isSameEngagement(a.text, b.text)) return true;
  if (a.name && nameAppearsIn(a.name, b.text)) return true;
  if (b.name && nameAppearsIn(b.name, a.text)) return true;
  if (a.name && b.name && sameBuildName(a.name, b.name)) return true;
  return false;
}

/** employer_tool when the project matches an experience bullet or names an employer; otherwise side_build. */
export function proposeProjectKind(p: Pick<ProjectEntry, "name" | "description">, profile: Pick<Profile, "experience">): KindProposal {
  const text = `${p.name}: ${p.description ?? ""}`;
  for (const e of profile.experience) {
    for (const bullet of (e.bullets ?? "").split("\n").map(b => b.trim()).filter(Boolean)) {
      if (sameEngagementAcross({ text: p.description ?? "", name: p.name }, { text: bullet })) {
        return { kind: "employer_tool", employer: e.company, reason: `matches an experience bullet at ${e.company}`, evidence: `${e.company} bullet: "${short(bullet)}"` };
      }
    }
  }
  const lower = ` ${words(text).join(" ")} `;
  for (const e of profile.experience) {
    const company = normalizeName(e.company);
    if (company && company.length > 2 && lower.includes(` ${company} `)) {
      return { kind: "employer_tool", employer: e.company, reason: `names ${e.company}`, evidence: `the project text names "${e.company}": "${short(text)}"` };
    }
  }
  // No match: the closest bullet, so the person can judge (a tool described in different words is still an employer tool).
  let best: { company: string; bullet: string; overlap: number } | null = null;
  for (const e of profile.experience) {
    for (const bullet of (e.bullets ?? "").split("\n").map(b => b.trim()).filter(Boolean)) {
      const overlap = engagementContainment(p.description ?? "", bullet);
      if (!best || overlap > best.overlap) best = { company: e.company, bullet, overlap };
    }
  }
  const evidence = best && best.overlap > 0
    ? `closest bullet (${Math.round(best.overlap * 100)}% word overlap, below the match threshold): ${best.company}, "${short(best.bullet)}"`
    : "no experience bullet shares its words, and no employer is named";
  return { kind: "side_build", employer: null, reason: "matches no experience bullet and names no employer", evidence };
}

const short = (s: string) => (s.length > 90 ? `${s.slice(0, 87)}...` : s);

/** The kind in force: the person's choice, else the proposal. */
export function effectiveProjectKind(p: ProjectEntry, profile: Pick<Profile, "experience">): { kind: ProjectKind; employer: string | null; confirmed: boolean; reason: string; evidence: string } {
  if (p.kind) return { kind: p.kind, employer: p.employer ?? null, confirmed: !!p.kindConfirmed, reason: p.kindConfirmed ? "confirmed by you" : "set, not yet confirmed", evidence: proposeProjectKind(p, profile).evidence };
  const proposal = proposeProjectKind(p, profile);
  return { ...proposal, confirmed: false };
}

/** Projects whose kind is still a proposal (or set but not confirmed). */
export function unconfirmedProjectKinds(profile: Pick<Profile, "experience" | "projects">): { project: ProjectEntry; proposal: ReturnType<typeof effectiveProjectKind> }[] {
  return (profile.projects ?? []).filter(p => !p.kindConfirmed).map(project => ({ project, proposal: effectiveProjectKind(project, profile) }));
}

/** Only a project the person CONFIRMED as a side build renders in INDEPENDENT BUILDS; a proposal never does. */
export function isConfirmedSideBuild(p: ProjectEntry): boolean {
  return p.kind === "side_build" && p.kindConfirmed === true;
}
