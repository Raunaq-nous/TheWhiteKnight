// PROFILE HEALTH CHECK: what in the profile would make a resume wrong, as a
// list, each item with a one-click fix where one exists. Read-only: nothing
// changes until the person applies a fix (applyHealthFix). Shared by
// `npm run check:profile -- <email>` and the profile page. Pure and
// client-safe.
//
// Reports: unconfirmed project kinds; the same engagement in two places;
// duplicate or near-duplicate education and publication lines; repeated
// phrases across bullets, builds, education and the profile headline; every
// role with company, title and dates; missing sector data or links; and
// forbidden terms with the proposed substitute.

import type { Profile, ExperienceEntry } from "./profile";
import { unconfirmedProjectKinds, effectiveProjectKind, sameEngagementAcross, isConfirmedSideBuild } from "./project-kind";
import { isSameEngagement } from "./resume-fill";
import { findTerms, substituteTerms, repairEmDashes, EM_DASH } from "./confidentiality-rules";
import { rolesNewestFirst } from "./resume-structure";

export type HealthFix =
  | { type: "confirm_project_kind"; projectId: string; kind: "side_build" | "employer_tool"; employer: string | null }
  | { type: "replace_text"; target: TextTarget; from: string; to: string }
  | { type: "remove_text"; target: TextTarget; text: string }
  | { type: "exclude_role"; experienceId: string };

export type TextTarget =
  | { field: "bullet"; experienceId: string }
  | { field: "education_achievement"; educationId: string }
  | { field: "publication_title"; publicationId: string }
  | { field: "project_description"; projectId: string }
  | { field: "sector_items"; sectorId: string }
  | { field: "certification_name"; certificationId: string }
  | { field: "headline" };

export type HealthIssueKind = "project_kind" | "duplicate_engagement" | "duplicate_line" | "repeated_phrase" | "missing_data" | "forbidden_term" | "em_dash";

export type HealthIssue = { kind: HealthIssueKind; message: string; fix?: HealthFix; fixLabel?: string };

export type HealthRole = { id: string; company: string; title: string; dates: string; location: string; current: boolean; excludedFromResume: boolean };

export type ProfileHealthReport = { roles: HealthRole[]; issues: HealthIssue[] };

type Item = { where: string; text: string; target: TextTarget; name?: string; section: string };

const lines = (s: string | undefined) => (s ?? "").split("\n").map(x => x.trim()).filter(Boolean);
const short = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

function items(profile: Profile): Item[] {
  const out: Item[] = [];
  for (const e of profile.experience) {
    for (const b of lines(e.bullets)) out.push({ where: `${e.company} bullet`, text: b, target: { field: "bullet", experienceId: e.id }, section: `experience:${e.id}` });
  }
  for (const p of profile.projects ?? []) {
    if (p.description?.trim()) out.push({ where: `project "${p.name}"`, text: p.description.trim(), name: p.name, target: { field: "project_description", projectId: p.id }, section: "projects" });
  }
  for (const ed of profile.education ?? []) {
    for (const a of lines(ed.achievements)) out.push({ where: `education line (${ed.institution})`, text: a, target: { field: "education_achievement", educationId: ed.id }, section: "education" });
  }
  for (const pub of profile.publications ?? []) {
    if (pub.title?.trim()) out.push({ where: `publication "${short(pub.title, 50)}"`, text: pub.title.trim(), target: { field: "publication_title", publicationId: pub.id }, section: "publications" });
  }
  for (const s of profile.sectorExperience ?? []) {
    if (s.items?.trim()) out.push({ where: `sector "${s.sector}"`, text: s.items, target: { field: "sector_items", sectorId: s.id }, section: "sectors" });
  }
  for (const c of profile.certifications ?? []) {
    if (c.name?.trim()) out.push({ where: `certification "${c.name}"`, text: c.name, target: { field: "certification_name", certificationId: c.id }, section: "certifications" });
  }
  if (profile.headline?.trim()) out.push({ where: "profile headline", text: profile.headline.trim(), target: { field: "headline" }, section: "headline" });
  return out;
}

const STOP = new Set("a an and the of for to in on with at by from into across over as is are was were be this that its their our your using via per".split(" "));
// Common resume verbs and fillers: a phrase built on them is not a repetition worth flagging.
const GENERIC = new Set("led built drove delivered designed developed created managed ran owned served worked defined launched scaled advised supported identified multiple global client clients firm team teams new key".split(" "));
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9%$+\-\s]/g, " ").split(/\s+/).filter(Boolean);

/** Three-word phrases of distinctive words (no stop words, no generic resume verbs) that appear in two or more different items. */
function repeatedPhrases(all: Item[]): { phrase: string; where: string[] }[] {
  const seen = new Map<string, Set<number>>();
  all.forEach((it, idx) => {
    const t = tokens(it.text);
    for (let i = 0; i + 3 <= t.length; i++) {
      const gram = t.slice(i, i + 3);
      if (gram.some(w => STOP.has(w) || GENERIC.has(w) || w.length < 3)) continue;
      const key = gram.join(" ");
      if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key)!.add(idx);
    }
  });
  const out: { phrase: string; where: string[] }[] = [];
  for (const [phrase, idxs] of seen) {
    if (idxs.size < 2) continue;
    const list = [...idxs];
    // Two items that are the same engagement are reported once, as a duplicate, not as phrases.
    if (list.length === 2 && !list.some(i => all[i].section === "headline") && isSameEngagement(all[list[0]].text, all[list[1]].text)) continue;
    // A longer repeated phrase that contains this one is reported instead.
    out.push({ phrase, where: list.map(i => all[i].where) });
  }
  return out.filter(p => !out.some(q => q !== p && q.phrase.length > p.phrase.length && q.phrase.includes(p.phrase) && q.where.join() === p.where.join()));
}

export function profileHealth(profile: Profile): ProfileHealthReport {
  const issues: HealthIssue[] = [];

  // Every role, newest first, so an unexpected role is visible.
  const ordered = rolesNewestFirst({ ...profile, experience: profile.experience.map(e => ({ ...e, excludeFromResume: false })) });
  const roles: HealthRole[] = ordered.map((e: ExperienceEntry) => ({
    id: e.id, company: e.company, title: e.role, dates: e.tenure, location: e.location, current: !!e.current,
    excludedFromResume: !!profile.experience.find(x => x.id === e.id)?.excludeFromResume,
  }));
  const companies = new Map<string, number>();
  for (const r of roles) companies.set(r.company.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, ""), (companies.get(r.company.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "")) ?? 0) + 1);
  for (const r of roles) {
    const key = r.company.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
    if ((companies.get(key) ?? 0) > 1) issues.push({ kind: "duplicate_engagement", message: `Two roles at ${r.company}: "${r.title}" (${r.dates}). Merge them or leave one off the resume.`, fix: r.excludedFromResume ? undefined : { type: "exclude_role", experienceId: r.id }, fixLabel: "LEAVE THIS ROLE OFF RESUMES" });
    if (!r.title.trim() || !r.dates.trim()) issues.push({ kind: "missing_data", message: `${r.company}: ${!r.title.trim() ? "no title" : "no dates"}.` });
    // A shown role with no bullets is not rendered on any resume.
    const entry = profile.experience.find(x => x.id === r.id);
    if (entry && !entry.excludeFromResume && !(entry.bullets ?? "").split("\n").some(b => b.trim())) {
      issues.push({ kind: "missing_data", message: `${r.company} | ${r.title} (${r.dates}) has no bullets, so resumes leave it out. Add a bullet, or switch off "Show on resume".`, fix: { type: "exclude_role", experienceId: r.id }, fixLabel: "SWITCH OFF SHOW ON RESUME" });
    }
  }

  // Project kinds still to confirm.
  for (const { project, proposal } of unconfirmedProjectKinds(profile)) {
    issues.push({
      kind: "project_kind",
      message: `Project "${project.name}": proposed ${proposal.kind === "employer_tool" ? `employer tool (${proposal.employer})` : "side build"}, because it ${proposal.reason}. Evidence: ${proposal.evidence}. Confirm or change it (only confirmed side builds appear in INDEPENDENT BUILDS).`,
      fix: { type: "confirm_project_kind", projectId: project.id, kind: proposal.kind, employer: proposal.employer },
      fixLabel: `CONFIRM AS ${proposal.kind === "employer_tool" ? "EMPLOYER TOOL" : "SIDE BUILD"}`,
    });
  }

  const all = items(profile);

  // The same engagement in two places (an employer tool matching its own bullet is expected, not a duplicate).
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (["sectors", "certifications", "headline"].includes(a.section) || ["sectors", "certifications", "headline"].includes(b.section)) continue;
      // A publication title is compared only with other publications and education lines.
      const pubs = [a, b].filter(x => x.section === "publications").length;
      if (pubs === 1 && ![a, b].some(x => x.section === "education")) continue;
      const proj = [a, b].find(x => x.target.field === "project_description");
      if (proj && proj.target.field === "project_description") {
        const p = profile.projects.find(x => x.id === (proj.target as { projectId: string }).projectId);
        const other = proj === a ? b : a;
        if (p && other.target.field === "bullet" && effectiveProjectKind(p, profile).kind === "employer_tool") continue;
      }
      const sameSection = a.section === b.section;
      const dup = sameSection ? isSameEngagement(a.text, b.text) : sameEngagementAcross(a, b);
      if (!dup) continue;
      const kind: HealthIssueKind = (a.section === "education" || a.section === "publications") && sameSection ? "duplicate_line" : "duplicate_engagement";
      issues.push({
        kind,
        message: `The same ${kind === "duplicate_line" ? "line" : "engagement"} twice: ${a.where} "${short(a.text)}" and ${b.where} "${short(b.text)}".`,
        fix: { type: "remove_text", target: b.target, text: b.text },
        fixLabel: `REMOVE THE SECOND (${b.where.toUpperCase()})`,
      });
    }
  }

  // Repeated phrases across bullets, builds, education and the headline (sector lines repeat sector names by design).
  for (const r of repeatedPhrases(all.filter(x => x.section !== "sectors" && x.section !== "certifications"))) {
    issues.push({ kind: "repeated_phrase", message: `"${r.phrase}" appears in ${r.where.length} places: ${r.where.join("; ")}.` });
  }

  // INDEPENDENT BUILDS renders only confirmed side builds.
  const confirmedBuilds = (profile.projects ?? []).filter(p => p.description?.trim() && isConfirmedSideBuild(p)).length;
  if (confirmedBuilds < 3) issues.push({ kind: "missing_data", message: `Only ${confirmedBuilds} project(s) confirmed as side builds: INDEPENDENT BUILDS shows only confirmed side builds (3 wanted). Confirm project kinds below or on Edit > Projects.` });

  // Missing sector data or links.
  if (!(profile.sectorExperience ?? []).some(s => s.sector?.trim())) issues.push({ kind: "missing_data", message: "No sector experience: resumes leave out SECTOR EXPERIENCE. Add it on the Skills tab or import your latest resume." });
  for (const [field, label] of [["portfolio", "portfolio"], ["linkedin", "LinkedIn"], ["github", "GitHub"]] as const) {
    if (!profile[field]?.trim()) issues.push({ kind: "missing_data", message: `No ${label} link: the resume header leaves it out.` });
  }

  // Years of experience: the fallback when no row of the Part 3 table matches a job.
  if (!(profile.yearsOfExperience ?? "").trim()) {
    issues.push({ kind: "missing_data", message: 'No years of experience: it is used when no row of the Part 3 years table matches a job (otherwise the legacy 7+). Add it on Edit > Personal.' });
  }

  // Em dashes: rendered as ", " on resumes (never a reason to leave an item out); fix them at the source.
  const dashed: { where: string; text: string; target?: TextTarget }[] = [
    ...all.filter(it => it.text.includes(EM_DASH)),
    ...profile.experience.flatMap(e => [
      ...(e.role?.includes(EM_DASH) ? [{ where: `title (${e.company})`, text: e.role }] : []),
      ...(e.tenure?.includes(EM_DASH) ? [{ where: `dates (${e.company})`, text: e.tenure }] : []),
    ]),
    ...Object.entries(profile.skills ?? {}).filter(([, v]) => v.includes(EM_DASH)).map(([k, v]) => ({ where: `skills (${k})`, text: v })),
  ];
  for (const d of dashed) {
    issues.push({
      kind: "em_dash",
      message: `${d.where} contains an em dash: "${short(d.text)}". Resumes render it as ", "; proposed: "${short(repairEmDashes(d.text), 120)}".`,
      fix: d.target ? { type: "replace_text", target: d.target, from: d.text, to: repairEmDashes(d.text) } : undefined,
      fixLabel: d.target ? "REPLACE THE EM DASH" : undefined,
    });
  }

  // Forbidden terms, with the proposed substitute (the em dash is punctuation, listed above).
  for (const it of all) {
    for (const f of findTerms(it.text).filter(f => f.term !== EM_DASH)) {
      issues.push({
        kind: "forbidden_term",
        message: `${it.where} contains ${f.label}${f.substitute !== null ? `; proposed: "${short(substituteTerms(it.text), 120)}"` : "; it has no substitute, so reword or remove it"}. Resumes leave it out until it is fixed.`,
        fix: f.substitute !== null ? { type: "replace_text", target: it.target, from: it.text, to: substituteTerms(it.text) } : undefined,
        fixLabel: f.substitute !== null ? "USE THE SUBSTITUTE" : undefined,
      });
    }
  }

  return { roles, issues };
}

function editLines(block: string | undefined, from: string, to: string | null): string {
  const out: string[] = [];
  let done = false;
  for (const l of (block ?? "").split("\n")) {
    if (!done && l.trim() === from.trim()) { done = true; if (to !== null) out.push(to); continue; }
    out.push(l);
  }
  return out.join("\n");
}

/** Applies one fix the person approved. Pure: returns the new profile. */
export function applyHealthFix(profile: Profile, fix: HealthFix): Profile {
  if (fix.type === "confirm_project_kind") {
    return { ...profile, projects: profile.projects.map(p => (p.id === fix.projectId ? { ...p, kind: fix.kind, employer: fix.kind === "employer_tool" ? fix.employer ?? "" : undefined, kindConfirmed: true } : p)) };
  }
  if (fix.type === "exclude_role") {
    return { ...profile, experience: profile.experience.map(e => (e.id === fix.experienceId ? { ...e, excludeFromResume: true } : e)) };
  }
  const from = fix.type === "replace_text" ? fix.from : fix.text;
  const to = fix.type === "replace_text" ? fix.to : null;
  const t = fix.target;
  switch (t.field) {
    case "bullet": return {
      ...profile,
      experience: profile.experience.map(e => {
        if (e.id !== t.experienceId) return e;
        const tags = e.bulletTags ? { ...e.bulletTags } : undefined;
        if (tags && tags[from] && to !== null) { tags[to] = tags[from]; delete tags[from]; }
        return { ...e, bullets: editLines(e.bullets, from, to), bulletTags: tags };
      }),
    };
    case "education_achievement": return { ...profile, education: profile.education.map(ed => (ed.id === t.educationId ? { ...ed, achievements: editLines(ed.achievements, from, to) } : ed)) };
    case "publication_title": return to === null
      ? { ...profile, publications: profile.publications.filter(p => p.id !== t.publicationId) }
      : { ...profile, publications: profile.publications.map(p => (p.id === t.publicationId ? { ...p, title: to } : p)) };
    case "project_description": return { ...profile, projects: profile.projects.map(p => (p.id === t.projectId ? { ...p, description: to ?? "" } : p)) };
    case "sector_items": return { ...profile, sectorExperience: (profile.sectorExperience ?? []).map(s => (s.id === t.sectorId && to !== null ? { ...s, items: to } : s)) };
    case "certification_name": return to === null
      ? { ...profile, certifications: profile.certifications.filter(c => c.id !== t.certificationId) }
      : { ...profile, certifications: profile.certifications.map(c => (c.id === t.certificationId ? { ...c, name: to } : c)) };
    case "headline": return { ...profile, headline: to ?? "" };
  }
}
