// THE RESUME STRUCTURE. One structure for every job, every mode and every
// saved draft, on every render path (preview, DOCX, PDF, markdown):
//
//   Header      name / location | phone | email / Portfolio: <address> (bold,
//               first), LinkedIn, GitHub
//   PROFILE     three sentences, at most 95 words (lib/resume-summary.ts)
//   EXPERIENCE  every role in the profile, newest first: "Company | Title"
//               left, "Dates | Location" right; CONSULTING ENGAGEMENTS and
//               AI BUILDS sub-labels only on a role with at least 2 selected
//               bullets of each; otherwise one flat list
//   INDEPENDENT BUILDS            profile.projects, most relevant first
//   SECTOR EXPERIENCE             "Sector: items", most relevant first
//   SKILLS AND CERTIFICATIONS     one line per skill category, then
//                                 "Certifications: ..."
//   EDUCATION AND PUBLICATIONS    degree line, achievements, publications
//
// A section with no profile data is left out; nothing else leaves one out.
// Modes and career tracks change emphasis only: which bullets are selected,
// their order, and the order of builds, sectors and skills.
//
// Text integrity: every bullet and build is the profile's own text, exactly.
// Nothing is shortened, rewritten or truncated: a bullet is either selected
// whole or not at all.
//
// Two pages, deterministic: floors first (config resumeFloors), then whole
// bullets by relevance up to each role's maximum (config resumeMaximums: the
// taper, current 12, previous 9, next two 4, older 3; no older role above the
// current role) while the estimate fits two pages; independent builds up to
// 5, then every sector and skills line. Never padded. When over two
// pages: builds down to 3, sectors down to the 3 most relevant, skill items
// down to 8 per line, then the lowest-relevance bullets above each floor.
// Export measures the real PDF and applies the same steps.
//
// Pure and client-safe; confidentiality and employer locations are injected
// by the server.

import type { Profile, ExperienceEntry } from "./profile";
import { listProfileBullets, type ProfileBulletRef } from "./profile-bullets";
import {
  RESUME_SECTION_KEYS, formatDegreeLine,
  type ResumeContent, type ResumeBullet, type ResumeSectionKey, type ResumeProject, type ResumeSector,
  type ResumeSkillGroup, type ReserveBullet, type ResumeExperienceEntry, type ResumeLink,
} from "./resume-schema";
import { roleSubLabelGroups } from "./resume-sublabels";
import { isSameEngagement, impactFactor } from "./resume-fill";
import { hasOutcomeClause } from "./resume-outcome";
import { keywordOverlap } from "./resume-jd";
import { evidenceFor } from "./resume-skills";
import { namesMatch } from "./profile-merge";
import { isConfirmedSideBuild, sameEngagementAcross } from "./project-kind";
import { repairEmDashes } from "./confidentiality-rules";
import { ruleEmployerName } from "./employer-alias";
import profileRulesConfig from "../config/profile-rules.json";

export type ResumeLinkT = ResumeLink;

// ─── Headings and order ─────────────────────────────────────────────────────

export const RESUME_HEADINGS: Record<ResumeSectionKey, string> = {
  summary: "PROFILE",
  experience: "EXPERIENCE",
  builds: "INDEPENDENT BUILDS",
  sectors: "SECTOR EXPERIENCE",
  skills: "SKILLS AND CERTIFICATIONS",
  education: "EDUCATION AND PUBLICATIONS",
};
export type ResumeLayout = "standard" | "early" | "portfolio";
/**
 * The standard structure is the owner's (Part B) and the default. "early": a
 * student or first-jobber, education and projects before experience.
 * "portfolio": a designer, whose projects are selected work.
 */
const LAYOUTS: Record<ResumeLayout, { order: ResumeSectionKey[]; headings: Record<ResumeSectionKey, string> }> = {
  standard: { order: [...RESUME_SECTION_KEYS], headings: RESUME_HEADINGS },
  early: { order: ["summary", "education", "builds", "experience", "skills", "sectors"], headings: { ...RESUME_HEADINGS, builds: "PROJECTS", education: "EDUCATION" } },
  portfolio: { order: ["summary", "experience", "builds", "sectors", "skills", "education"], headings: { ...RESUME_HEADINGS, builds: "SELECTED WORK", sectors: "INDUSTRIES", education: "EDUCATION" } },
};
export function headingsFor(layout?: ResumeLayout | null): Record<ResumeSectionKey, string> { return LAYOUTS[layout ?? "standard"].headings; }
export function headingOrderFor(layout?: ResumeLayout | null): string[] { const l = LAYOUTS[layout ?? "standard"]; return l.order.map(k => l.headings[k]); }
export function layoutFor(profile: Pick<Profile, "stage" | "roleType">): ResumeLayout {
  if (!profile.stage) return "standard";
  if (profile.stage === "student" || profile.stage === "early") return "early";
  return profile.roleType === "design" || profile.roleType === "creative" ? "portfolio" : "standard";
}
/** The headings in their one order (the standard layout). */
export const RESUME_HEADING_ORDER: string[] = RESUME_SECTION_KEYS.map(k => RESUME_HEADINGS[k]);

export const MIN_BUILDS = 3;
export const MIN_SECTORS_WHEN_REDUCING = 3;
export const MAX_SKILL_ITEMS_WHEN_REDUCING = 8;

/** The sections this content renders, in order: every section with data. */
export function sectionsToRender(content: ResumeContent): ResumeSectionKey[] {
  const has: Record<ResumeSectionKey, boolean> = {
    summary: !!content.summary?.trim(),
    experience: content.experience.length > 0,
    builds: (content.projects?.length ?? 0) > 0,
    sectors: (content.sectors?.length ?? 0) > 0,
    skills: content.skills.length > 0 || (content.certifications?.length ?? 0) > 0,
    education: content.education.length > 0 || (content.publications?.length ?? 0) > 0,
  };
  return LAYOUTS[content.layout ?? "standard"].order.filter(k => has[k]);
}

// ─── Header ─────────────────────────────────────────────────────────────────

const displayUrl = (url: string) => url.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
const fullUrl = (url: string) => (/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);

/** Name; "location | phone | email"; Portfolio (first, bold, with its address), LinkedIn, GitHub. From the profile. */
export function headerFromProfile(profile: Pick<Profile, "name" | "location" | "phone" | "email" | "portfolio" | "linkedin" | "github">): Pick<ResumeContent, "name" | "contactLine" | "links"> {
  const links: ResumeLinkT[] = [];
  if (profile.portfolio?.trim()) links.push({ label: `Portfolio: ${displayUrl(profile.portfolio)}`, url: fullUrl(profile.portfolio), emphasis: true });
  if (profile.linkedin?.trim()) links.push({ label: "LinkedIn", url: fullUrl(profile.linkedin) });
  if (profile.github?.trim()) links.push({ label: "GitHub", url: fullUrl(profile.github) });
  return {
    name: profile.name,
    contactLine: [profile.location, profile.phone, profile.email].map(s => (s ?? "").trim()).filter(Boolean).join(" | "),
    links,
  };
}

// ─── Render plan (shared by DOCX, preview, markdown and the gates) ──────────

export type ResumePlanNode =
  | { kind: "header"; name: string; contactLine: string; links: ResumeLinkT[] }
  | { kind: "heading"; key: ResumeSectionKey; text: string }
  | { kind: "paragraph"; text: string }
  // "Company | Title" on the left, "Dates | Location" on the right.
  | { kind: "roleLine"; left: string; right: string }
  | { kind: "subLabel"; text: string }
  // An experience bullet, or a build ("Name: description", the name bold).
  | { kind: "bullet"; text: string; sourceBulletId?: string; boldPrefix?: string }
  // A labelled line ("Sector: items", "Category: items", "Certifications: ...").
  | { kind: "line"; label?: string; text: string };

export function roleLeft(e: Pick<ResumeExperienceEntry, "company" | "role">): string {
  return `${e.company} | ${e.role}`;
}
export function roleRight(e: Pick<ResumeExperienceEntry, "tenure" | "location">): string {
  return [e.tenure, e.location ?? ""].map(s => s.trim()).filter(Boolean).join(" | ");
}
export const buildText = (p: Pick<ResumeProject, "name" | "description">) => `${p.name}: ${p.description}`;
export const certificationsText = (certs: NonNullable<ResumeContent["certifications"]>) =>
  certs.map(c => (c.issuer?.trim() ? `${c.name} (${c.issuer.trim()})` : c.name)).join(", ");
export const publicationText = (p: NonNullable<ResumeContent["publications"]>[number]) =>
  [p.title, p.publication, p.year ?? ""].map(s => s.trim()).filter(Boolean).join(", ");

/** The whole resume as ordered render instructions. Every renderer draws exactly this. */
export function buildResumePlan(content: ResumeContent): ResumePlanNode[] {
  const plan: ResumePlanNode[] = [{ kind: "header", name: content.name, contactLine: content.contactLine, links: content.links ?? [] }];
  const heading = (key: ResumeSectionKey) => plan.push({ kind: "heading", key, text: headingsFor(content.layout)[key] });
  for (const key of sectionsToRender(content)) {
    heading(key);
    if (key === "summary") plan.push({ kind: "paragraph", text: content.summary.trim() });
    if (key === "experience") {
      // A role with no bullets is never rendered (assembly reports it in rolesNotRendered).
      for (const e of content.experience.filter(x => x.bullets.length > 0)) {
        plan.push({ kind: "roleLine", left: roleLeft(e), right: roleRight(e) });
        const groups = roleSubLabelGroups(e);
        if (!groups) {
          for (const b of [...e.bullets].sort((a, b) => a.priority - b.priority)) plan.push({ kind: "bullet", text: b.text, sourceBulletId: b.sourceBulletId });
          continue;
        }
        for (const g of groups) {
          plan.push({ kind: "subLabel", text: g.label });
          for (const b of g.bullets) plan.push({ kind: "bullet", text: b.text, sourceBulletId: b.sourceBulletId });
        }
      }
    }
    if (key === "builds") for (const p of content.projects ?? []) plan.push({ kind: "bullet", text: buildText(p), sourceBulletId: p.sourceBulletId, boldPrefix: `${p.name}:` });
    if (key === "sectors") for (const s of content.sectors ?? []) plan.push({ kind: "line", label: s.sector, text: s.items.join(", ") });
    if (key === "skills") {
      for (const g of content.skills) plan.push({ kind: "line", label: g.category, text: g.items.join(", ") });
      if (content.certifications?.length) plan.push({ kind: "line", label: "Certifications", text: certificationsText(content.certifications) });
    }
    if (key === "education") {
      for (const ed of content.education) {
        plan.push({ kind: "roleLine", left: `${ed.institution} | ${formatDegreeLine(ed.degree, ed.field)}${ed.gpa ? `, ${ed.gpa}` : ""}`, right: ed.years });
        for (const a of ed.achievements ?? []) if (a.trim()) plan.push({ kind: "line", text: a.trim() });
      }
      for (const p of content.publications ?? []) plan.push({ kind: "line", text: publicationText(p) });
    }
  }
  return plan;
}

/** Plain text of a plan node as a reader sees it (used by gates and tests). */
export function planNodeText(n: ResumePlanNode): string {
  switch (n.kind) {
    case "header": return [n.name, n.contactLine, n.links.map(l => l.label).join(" | ")].filter(Boolean).join("\n");
    case "heading": return n.text;
    case "paragraph": return n.text;
    case "roleLine": return `${n.left}\t${n.right}`;
    case "subLabel": return n.text;
    case "bullet": return n.text;
    case "line": return n.label ? `${n.label}: ${n.text}` : n.text;
  }
}

/** The .md / .txt download, in the same structure. */
export function resumeContentToMarkdown(content: ResumeContent): string {
  const out: string[] = [];
  for (const n of buildResumePlan(content)) {
    if (n.kind === "header") {
      out.push(`# ${n.name}`, n.contactLine);
      if (n.links.length) out.push(n.links.map(l => (l.emphasis ? `**[${l.label}](${l.url})**` : `[${l.label}](${l.url})`)).join(" | "));
      out.push("");
    } else if (n.kind === "heading") out.push("", `## ${n.text}`);
    else if (n.kind === "paragraph") out.push(n.text);
    else if (n.kind === "roleLine") out.push(`### ${n.left} | ${n.right}`);
    else if (n.kind === "subLabel") out.push(`**${n.text}**`);
    else if (n.kind === "bullet") out.push(`- ${n.text}`);
    else out.push(n.label ? `**${n.label}:** ${n.text}` : n.text);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ─── Line estimate (two-page Calibri 9pt format, A4) ────────────────────────

// Calibrated against real LibreOffice A4 renders of the full-structure
// fixture (lib/__tests__/resume-structure.golden.test.ts, real export): 146
// estimated lines rendered to 3 pages, 138 to 2 pages with page two ~82%
// full. Bullets wrap at ~118 characters, body text at ~122.
export const LINES_PER_PAGE = 72;
const BULLET_CHARS = 118;
const BODY_CHARS = 122;
/** Lines the fill may use: two pages, a little short of the edge so the real render does not spill. */
export const FIT_LINES = 140;

const wrap = (text: string, per: number) => Math.max(1, Math.ceil(text.length / per));

export function estimateResumeLines(content: ResumeContent): number {
  let total = 0;
  for (const n of buildResumePlan(content)) {
    if (n.kind === "header") total += 1.6 + 1 + (n.links.length ? 1 : 0);
    else if (n.kind === "heading") total += 1.6;
    else if (n.kind === "paragraph") total += wrap(n.text, BODY_CHARS) + 0.2;
    else if (n.kind === "roleLine") total += 1.5;
    else if (n.kind === "subLabel") total += 1.1;
    else if (n.kind === "bullet") total += wrap(n.text, BULLET_CHARS) + 0.05;
    else total += wrap(planNodeText(n), BODY_CHARS) + 0.1;
  }
  return Math.round(total * 10) / 10;
}

export function estimatePagesFromLines(lines: number): { pages: number; pageTwoFillPercent: number | null } {
  const pages = Math.max(1, Math.ceil(lines / LINES_PER_PAGE));
  return { pages, pageTwoFillPercent: pages === 2 ? Math.round(((lines - LINES_PER_PAGE) / LINES_PER_PAGE) * 100) : null };
}

// ─── Floors ─────────────────────────────────────────────────────────────────

type FloorRule = { total?: number; consulting_engagement?: number; ai_build?: number };
type FloorsConfig = { roles?: Record<string, FloorRule>; _default?: FloorRule; builds?: number };
const FLOORS: FloorsConfig = (profileRulesConfig as { resumeFloors?: FloorsConfig }).resumeFloors ?? {};

/** The floor for a role (config resumeFloors, matched by company name), else the default of 2. */
export function floorFor(company: string, roles?: { company: string; tenure?: string | null; current?: boolean }[]): FloorRule {
  const named = ruleEmployerName(company, roles);
  const hit = Object.entries(FLOORS.roles ?? {}).find(([name]) => namesMatch(name, named));
  return hit ? hit[1] : (FLOORS._default ?? { total: 2 });
}
export const BUILDS_FLOOR = FLOORS.builds ?? MIN_BUILDS;

// ─── Maximums (the taper) ───────────────────────────────────────────────────

type MaxRule = { total?: number; consulting_engagement?: number; ai_build?: number };
type MaximumsConfig = { byRecency?: MaxRule[]; older?: MaxRule; builds?: number };
const MAXIMUMS: MaximumsConfig = (profileRulesConfig as { resumeMaximums?: MaximumsConfig }).resumeMaximums ?? {};

/** The maximum for the role at this recency position (0 = the current role), from config resumeMaximums. */
export function maximumFor(index: number): MaxRule {
  return MAXIMUMS.byRecency?.[index] ?? MAXIMUMS.older ?? { total: 3 };
}
/** At most this many independent builds. */
export const BUILDS_MAX = MAXIMUMS.builds ?? 5;

const isAi = (b: { category?: string | null }) => b.category === "ai_build";

/**
 * Room for one more bullet of this category in the role at `index`: under
 * its total and category maximums, and never more bullets than the current
 * role (index 0) shows.
 */
export function roomFor(experience: ResumeExperienceEntry[], index: number, category: string | null | undefined): boolean {
  const role = experience[index];
  if (!role) return false;
  const rule = maximumFor(index);
  const n = role.bullets.length;
  if (rule.total !== undefined && n + 1 > rule.total) return false;
  const ai = role.bullets.filter(isAi).length;
  if (category === "ai_build" && rule.ai_build !== undefined && ai + 1 > rule.ai_build) return false;
  if (category !== "ai_build" && rule.consulting_engagement !== undefined && n - ai + 1 > rule.consulting_engagement) return false;
  // Never more bullets than the current role (the first role that has any; an empty role is not rendered).
  const lead = experience.findIndex(e => e.bullets.length > 0);
  if (lead >= 0 && index > lead && n + 1 > experience[lead].bullets.length) return false;
  return true;
}

// ─── Candidates and ordering ────────────────────────────────────────────────

export type AssembleOrders = { builds?: string[] | null; sectors?: string[] | null; skills?: { category: string; items: string[] }[] | null };

export type AssembleInput = {
  profile: Profile;
  /** Model relevance 0-100 per bullet id; unranked bullets fall back to JD keyword overlap. */
  ranking?: Map<string, number>;
  jdTerms?: Set<string>;
  orders?: AssembleOrders;
  summary: string;
  /** True when a text may appear (the server passes the confidentiality check). Checks only: text is never changed. */
  isTextAllowed?: (text: string) => boolean;
  /** Profile bullets that may not be placed under this employer (tool placement). */
  violatesPlacement?: (text: string, company: string) => boolean;
  /** Boost for bullets an AI-related job should lead with (config pin list). */
  boost?: (text: string) => number;
  /** Bullets the person unchecked: never placed. */
  excludedIds?: Set<string>;
};

type Candidate = { id: string; company: string; text: string; category: "consulting_engagement" | "ai_build" | null; score: number };

const yearsIn = (tenure: string) => {
  const ys = (tenure.match(/\b(19|20)\d{2}\b/g) ?? []).map(Number);
  const end = /present|current|now/i.test(tenure) ? 9999 : (ys.length ? Math.max(...ys) : 0);
  return { end, start: ys.length ? Math.min(...ys) : 0 };
};

/** The role's sub-label switch: the person's choice, else on for the current role and off for every other role. */
export function splitsSubLabels(entry: ExperienceEntry, profile: Pick<Profile, "experience" | "stage">): boolean {
  if (typeof entry.splitSubLabels === "boolean") return entry.splitSubLabels;
  // The sub-labels (consulting engagements, AI builds) describe the owner's work.
  if (profile.stage) return false;
  return rolesNewestFirst(profile as Profile)[0]?.id === entry.id;
}

/** Every role in the profile (not marked excludeFromResume), newest first; profile order breaks ties. */
export function rolesNewestFirst(profile: Profile): ExperienceEntry[] {
  return profile.experience
    .filter(e => !e.excludeFromResume)
    .map((e, i) => ({ e, i, y: yearsIn(e.tenure ?? "") }))
    .sort((a, b) => Number(b.e.current) - Number(a.e.current) || b.y.end - a.y.end || b.y.start - a.y.start || a.i - b.i)
    .map(x => x.e);
}

function fallbackScore(text: string, jdTerms?: Set<string>): number {
  return jdTerms?.size ? Math.min(60, 8 * keywordOverlap(text, jdTerms)) : 0;
}

/** Relevance, with an outcome clause as one ranking signal (never a reason to leave a bullet out). */
function scoreOf(ref: ProfileBulletRef, input: AssembleInput): number {
  const base = input.ranking?.has(ref.id) ? input.ranking.get(ref.id)! : fallbackScore(ref.text, input.jdTerms);
  return base + (hasOutcomeClause(ref.text) ? 5 : 0) + impactFactor(ref.text) + (input.boost?.(ref.text) ?? 0);
}

function experienceCandidates(input: AssembleInput, roles: ExperienceEntry[]): Candidate[] {
  const refs = listProfileBullets(input.profile).filter(r => r.sourceType === "experience");
  const out: Candidate[] = [];
  for (const ref of refs) {
    const role = roles.find(e => e.company === ref.sourceId);
    if (!role) continue;
    if (input.excludedIds?.has(ref.id)) continue;
    if (input.isTextAllowed && !input.isTextAllowed(ref.text)) continue;
    if (input.violatesPlacement?.(ref.text, role.company)) continue;
    out.push({ id: ref.id, company: role.company, text: ref.text, category: ref.category ?? null, score: scoreOf(ref, input) });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Model order first (matched by id or name, case-insensitive), then fallback relevance, then profile order. */
function orderBy<T>(items: T[], keyOf: (t: T) => string[], modelOrder: string[] | null | undefined, fallback: (t: T) => number): T[] {
  const pos = (t: T) => {
    const keys = keyOf(t).map(k => k.toLowerCase().trim());
    const i = (modelOrder ?? []).findIndex(m => keys.includes(m.toLowerCase().trim()));
    return i < 0 ? Infinity : i;
  };
  return items
    .map((t, i) => ({ t, i, p: pos(t), f: fallback(t) }))
    .sort((a, b) => a.p - b.p || b.f - a.f || a.i - b.i)
    .map(x => x.t);
}

const splitItems = (s: string) => [...new Set((s ?? "").split(/[,;\n]/).map(x => x.trim()).filter(Boolean))];

function buildsFromProfile(input: AssembleInput): ResumeProject[] {
  const refs = listProfileBullets(input.profile).filter(r => r.sourceType === "project");
  // INDEPENDENT BUILDS shows side builds only; an employer tool is already an experience bullet.
  // Only projects the person confirmed as side builds: an unconfirmed proposal never renders here.
  const projects = (input.profile.projects ?? []).filter(isConfirmedSideBuild).flatMap(p => {
    const ref = refs.find(r => r.sourceId === p.name && r.text === (p.description ?? "").trim());
    if (!ref) return [];
    if (input.excludedIds?.has(ref.id)) return [];
    if (input.isTextAllowed && !input.isTextAllowed(buildText({ name: p.name, description: ref.text }))) return [];
    return [{ sourceBulletId: ref.id, name: p.name, description: ref.text, repoUrl: p.repoUrl ?? null, score: fallbackScore(`${p.name} ${ref.text}`, input.jdTerms) }];
  });
  return orderBy(projects, p => [p.sourceBulletId, p.name], input.orders?.builds, p => p.score ?? 0).slice(0, BUILDS_MAX);
}

function sectorsFromProfile(input: AssembleInput): ResumeSector[] {
  const rows = (input.profile.sectorExperience ?? [])
    .map(s => ({ sector: s.sector.trim(), items: splitItems(s.items) }))
    .filter(s => s.sector && (!input.isTextAllowed || input.isTextAllowed(`${s.sector}: ${s.items.join(", ")}`)));
  return orderBy(rows, s => [s.sector], input.orders?.sectors, s => fallbackScore(`${s.sector} ${s.items.join(" ")}`, input.jdTerms));
}

function skillsFromProfile(input: AssembleInput): ResumeSkillGroup[] {
  // A listed skill must be evidenced somewhere in the profile's own bullets or builds.
  const evidence = listProfileBullets(input.profile).map(b => ({ sourceBulletId: b.id, text: b.text }));
  // What a project was built with is evidence of the tool (not used for the owner, whose rule is the bullets alone).
  if (input.profile.stage) for (const p of input.profile.projects ?? []) if (p.stack?.trim()) evidence.push({ sourceBulletId: p.id, text: p.stack });
  const groups = Object.entries(input.profile.skills ?? {}).map(([category, raw]) => ({
    category: category.trim(),
    items: splitItems(raw).filter(item => evidenceFor(item, evidence) !== null && (!input.isTextAllowed || input.isTextAllowed(item))),
  })).filter(g => g.category && g.items.length > 0);
  const modelSkills = input.orders?.skills ?? [];
  const ordered = orderBy(groups, g => [g.category], modelSkills.map(s => s.category), g => g.items.reduce((n, i) => n + fallbackScore(i, input.jdTerms), 0));
  return ordered.map(g => {
    const modelItems = modelSkills.find(s => s.category.toLowerCase().trim() === g.category.toLowerCase())?.items;
    return { category: g.category, items: orderBy(g.items, i => [i], modelItems, i => fallbackScore(i, input.jdTerms)) };
  });
}

function educationFromProfile(profile: Profile): ResumeContent["education"] {
  return (profile.education ?? []).map(ed => ({
    institution: ed.institution, degree: ed.degree, field: ed.field || null, years: ed.years, gpa: ed.gpa || null,
    achievements: (ed.achievements ?? "").split("\n").map(a => a.trim()).filter(Boolean),
  }));
}

// ─── Assembly ───────────────────────────────────────────────────────────────

const toBullet = (c: Candidate, floor: boolean): ResumeBullet => ({ sourceBulletId: c.id, text: c.text, priority: 1, category: c.category, floor, score: Math.round(c.score * 1000) / 1000 });

/** Re-numbers each role's bullets by score (1 = most relevant). */
function reorder(experience: ResumeExperienceEntry[]): ResumeExperienceEntry[] {
  return experience.map(e => ({
    ...e,
    bullets: [...e.bullets]
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.priority - b.priority)
      .map((b, i) => ({ ...b, priority: i + 1 })),
  }));
}

/** The floor bullets for one role: per category when the floor names categories, else the top N. */
function pickFloor(role: ExperienceEntry, mine: Candidate[], chosen: Candidate[], roles: ExperienceEntry[]): Candidate[] {
  const rule = floorFor(role.company, roles);
  const out: Candidate[] = [];
  const ok = (c: Candidate) => !out.includes(c) && ![...chosen, ...out].some(x => isSameEngagement(x.text, c.text));
  const take = (pool: Candidate[], n: number) => { for (const c of pool) { if (out.filter(x => pool.includes(x)).length >= n) break; if (ok(c)) out.push(c); } };
  if (rule.consulting_engagement || rule.ai_build) {
    take(mine.filter(c => c.category !== "ai_build"), rule.consulting_engagement ?? 0);
    take(mine.filter(c => c.category === "ai_build"), rule.ai_build ?? 0);
  }
  if (rule.total) take(mine, rule.total);
  return out;
}

export type FitStep = { step: "builds" | "sectors" | "skills" | "bullet" | "add"; detail: string };

export type AssembleResult = {
  content: ResumeContent;
  stats: {
    candidates: number;
    floorBullets: number;
    selectedBullets: number;
    reserve: number;
    estimatedLines: number;
    steps: FitStep[];
    overflow: boolean;
  };
};

/** Builds the resume from the profile: floors, then whole bullets by relevance, fitted to two pages. */
export function assembleResume(input: AssembleInput): AssembleResult {
  const { profile } = input;
  const roles = rolesNewestFirst(profile);
  const pool = experienceCandidates(input, roles);

  // Floors first, per role.
  const chosen: Candidate[] = [];
  const floorIds = new Set<string>();
  for (const role of roles) {
    for (const c of pickFloor(role, pool.filter(x => x.company === role.company), chosen, profile.experience)) { chosen.push(c); floorIds.add(c.id); }
  }

  const header = headerFromProfile(profile);
  const layout = layoutFor(profile);
  let content: ResumeContent = {
    ...header,
    ...(layout === "standard" ? {} : { layout }),
    summary: input.summary,
    experience: reorder(roles.map(role => ({
      company: role.company, role: role.role, tenure: role.tenure, location: role.location || null,
      subLabels: splitsSubLabels(role, profile),
      bullets: chosen.filter(c => c.company === role.company).map(c => toBullet(c, true)),
    }))),
    projects: buildsFromProfile(input),
    sectors: sectorsFromProfile(input),
    skills: skillsFromProfile(input),
    certifications: (profile.certifications ?? []).filter(c => c.name?.trim() && (!input.isTextAllowed || input.isTextAllowed(c.name))).map(c => ({ name: c.name.trim(), issuer: c.issuer?.trim() || null, date: c.date || null })),
    education: educationFromProfile(profile),
    publications: (profile.publications ?? []).filter(p => p.title?.trim()).map(p => ({ title: p.title.trim(), publication: p.publication?.trim() ?? "", year: p.year || null, url: p.url || null })),
    reserve: [],
    excludedBulletIds: input.excludedIds?.size ? [...input.excludedIds] : null,
  };
  const pending = pool.filter(c => !floorIds.has(c.id));
  content = { ...content, reserve: pending.map(c => ({ sourceBulletId: c.id, company: c.company, text: c.text, category: c.category, score: Math.round(c.score * 1000) / 1000 })) };

  content = dropRenderedDuplicates(repairEmDashesInContent(content));
  const fittedRaw = fitToTwoPages(content, estimateResumeLines);
  const fitted = { ...fittedRaw, content: withoutEmptyRoles(fittedRaw.content, profile, pool) };
  return {
    content: fitted.content,
    stats: {
      candidates: pool.length,
      floorBullets: floorIds.size,
      selectedBullets: fitted.content.experience.reduce((n, e) => n + e.bullets.length, 0),
      reserve: fitted.content.reserve?.length ?? 0,
      estimatedLines: estimateResumeLines(fitted.content),
      steps: fitted.steps,
      overflow: fitted.overflow,
    },
  };
}

/**
 * A shown role always renders at least one bullet; a role left with none is
 * not rendered and is reported (rolesNotRendered) with the reason.
 */
function withoutEmptyRoles(c: ResumeContent, profile: Profile, pool: Candidate[]): ResumeContent {
  const empty = c.experience.filter(e => e.bullets.length === 0);
  if (!empty.length) return { ...c, rolesNotRendered: c.rolesNotRendered ?? null };
  const reasonFor = (company: string) => {
    const entry = profile.experience.find(x => x.company === company);
    const written = (entry?.bullets ?? "").split("\n").some(b => b.trim());
    if (!written) return "no bullets in the profile";
    if (!pool.some(x => x.company === company)) return "every bullet was left out (a forbidden term, unchecked, or placed under another employer)";
    return "no bullet fitted";
  };
  return {
    ...c,
    experience: c.experience.filter(e => e.bullets.length > 0),
    rolesNotRendered: [...(c.rolesNotRendered ?? []), ...empty.map(e => ({ company: e.company, role: e.role, reason: reasonFor(e.company) }))],
  };
}

/**
 * No engagement renders twice, within a section or across sections: of each
 * pair (sameEngagementAcross) the more relevant item is kept.
 *   - Builds (already in relevance order): a later duplicate of an earlier
 *     build is dropped.
 *   - A build that duplicates an experience bullet: the bullet is kept when
 *     it is a floor bullet or scores at least as high; otherwise the bullet
 *     goes back to the reserve and the build stays.
 *   - Education and publication lines: a later duplicate of an earlier line,
 *     or of a bullet or build, is dropped.
 */
export function dropRenderedDuplicates(c: ResumeContent): ResumeContent {
  const bulletItems = () => c.experience.flatMap((e, ei) => e.bullets.map(b => ({ ei, b, item: { text: b.text } })));
  // Builds against builds.
  const builds: ResumeProject[] = [];
  for (const p of c.projects ?? []) {
    if (!builds.some(k => sameEngagementAcross({ text: k.description, name: k.name }, { text: p.description, name: p.name }))) builds.push(p);
  }
  // Builds against experience bullets.
  let experience = c.experience;
  const reserve = [...(c.reserve ?? [])];
  const keptBuilds = builds.filter(p => {
    const clash = bulletItems().find(x => sameEngagementAcross({ text: p.description, name: p.name }, x.item));
    if (!clash) return true;
    if (clash.b.floor || (clash.b.score ?? 0) >= (p.score ?? 0)) return false;
    experience = experience.map((e, i) => (i === clash.ei ? { ...e, bullets: e.bullets.filter(b => b.sourceBulletId !== clash.b.sourceBulletId) } : e));
    reserve.push({ sourceBulletId: clash.b.sourceBulletId, company: c.experience[clash.ei].company, text: clash.b.text, category: clash.b.category ?? null, score: clash.b.score ?? 0 });
    return true;
  });
  // Education and publication lines.
  const shownTexts: { text: string; name?: string }[] = [
    ...experience.flatMap(e => e.bullets.map(b => ({ text: b.text }))),
    ...keptBuilds.map(p => ({ text: p.description, name: p.name })),
  ];
  const seenLines: { text: string }[] = [];
  const keepLine = (text: string) => {
    if ([...shownTexts, ...seenLines].some(x => sameEngagementAcross(x, { text }))) return false;
    seenLines.push({ text });
    return true;
  };
  const education = c.education.map(ed => ({ ...ed, achievements: ed.achievements ? ed.achievements.filter(keepLine) : ed.achievements }));
  const publications = c.publications ? c.publications.filter(p => keepLine([p.title, p.publication].filter(Boolean).join(", "))) : c.publications;
  return { ...c, experience: reorder(experience), projects: keptBuilds, education, publications, reserve: reserve.sort((a, b) => b.score - a.score) };
}

/**
 * Every rendered text with its em dashes replaced by ", ": punctuation never
 * excludes an item, and the preview, the DOCX and the reviewer all see the
 * same repaired text.
 */
export function repairEmDashesInContent(c: ResumeContent): ResumeContent {
  const r = repairEmDashes;
  const opt = (s: string | null | undefined) => (s == null ? s : r(s));
  return {
    ...c,
    name: r(c.name), contactLine: r(c.contactLine), summary: r(c.summary ?? ""),
    links: c.links?.map(l => ({ ...l, label: r(l.label) })) ?? c.links,
    experience: c.experience.map(e => ({ ...e, company: r(e.company), role: r(e.role), tenure: r(e.tenure), location: opt(e.location), bullets: e.bullets.map(b => ({ ...b, text: r(b.text) })) })),
    reserve: c.reserve?.map(x => ({ ...x, text: r(x.text) })) ?? c.reserve,
    projects: c.projects?.map(p => ({ ...p, name: r(p.name), description: r(p.description) })) ?? c.projects,
    sectors: c.sectors?.map(s => ({ sector: r(s.sector), items: s.items.map(r) })) ?? c.sectors,
    skills: c.skills.map(g => ({ ...g, category: r(g.category), items: g.items.map(r) })),
    certifications: c.certifications?.map(x => ({ ...x, name: r(x.name), issuer: opt(x.issuer) })) ?? c.certifications,
    education: c.education.map(ed => ({ ...ed, institution: r(ed.institution), degree: r(ed.degree), field: opt(ed.field), years: r(ed.years), achievements: ed.achievements?.map(r) ?? ed.achievements })),
    publications: c.publications?.map(p => ({ ...p, title: r(p.title), publication: r(p.publication) })) ?? c.publications,
  };
}

// ─── The two-page fit (shared by generation and export) ─────────────────────

/** One reduction, in the fixed order. Null when nothing more may be removed (floors and sections are never touched). */
export function reduceOneStep(content: ResumeContent): { content: ResumeContent; step: FitStep } | null {
  const projects = content.projects ?? [];
  if (projects.length > BUILDS_FLOOR) {
    const dropped = projects[projects.length - 1];
    return { content: { ...content, projects: projects.slice(0, -1) }, step: { step: "builds", detail: `dropped build "${dropped.name}"` } };
  }
  const sectors = content.sectors ?? [];
  if (sectors.length > MIN_SECTORS_WHEN_REDUCING) {
    const dropped = sectors[sectors.length - 1];
    return { content: { ...content, sectors: sectors.slice(0, -1) }, step: { step: "sectors", detail: `dropped sector "${dropped.sector}"` } };
  }
  if (content.skills.some(g => g.items.length > MAX_SKILL_ITEMS_WHEN_REDUCING)) {
    return {
      content: { ...content, skills: content.skills.map(g => ({ ...g, items: g.items.slice(0, MAX_SKILL_ITEMS_WHEN_REDUCING) })) },
      step: { step: "skills", detail: `skill lines cut to ${MAX_SKILL_ITEMS_WHEN_REDUCING} items` },
    };
  }
  // The lowest-relevance bullet above its role's floor.
  let worst: { ei: number; bi: number; score: number } | null = null;
  content.experience.forEach((e, ei) => e.bullets.forEach((b, bi) => {
    if (b.floor) return;
    const s = b.score ?? -b.priority;
    if (!worst || s < worst.score) worst = { ei, bi, score: s };
  }));
  if (!worst) return null;
  const { ei, bi } = worst as { ei: number; bi: number; score: number };
  const dropped = content.experience[ei].bullets[bi];
  const experience = content.experience.map((e, i) => (i === ei ? { ...e, bullets: e.bullets.filter((_, j) => j !== bi) } : e));
  const reserve: ReserveBullet[] = [
    { sourceBulletId: dropped.sourceBulletId, company: content.experience[ei].company, text: dropped.text, category: dropped.category ?? null, score: dropped.score ?? 0 },
    ...(content.reserve ?? []),
  ].sort((a, b) => b.score - a.score);
  return { content: { ...content, experience: reorder(experience), reserve }, step: { step: "bullet", detail: `dropped bullet ${dropped.sourceBulletId} (${content.experience[ei].company})` } };
}

/** The next most relevant whole reserve bullet that is not a repeat of a bullet already shown. Null when none. */
export function addNextFromReserve(content: ResumeContent, skip: Set<string> = new Set()): { content: ResumeContent; id: string } | null {
  const shown = content.experience.flatMap(e => e.bullets);
  const excluded = new Set(content.excludedBulletIds ?? []);
  const next = (content.reserve ?? []).find(r =>
    !skip.has(r.sourceBulletId) && !excluded.has(r.sourceBulletId)
    && content.experience.some(e => e.company === r.company)
    && roomFor(content.experience, content.experience.findIndex(e => e.company === r.company), r.category)
    && !shown.some(b => b.sourceBulletId === r.sourceBulletId || isSameEngagement(b.text, r.text))
    && !(content.projects ?? []).some(p => sameEngagementAcross({ text: p.description, name: p.name }, { text: r.text })));
  if (!next) return null;
  const experience = content.experience.map(e => (e.company === next.company
    ? { ...e, bullets: [...e.bullets, { sourceBulletId: next.sourceBulletId, text: next.text, priority: e.bullets.length + 1, category: next.category ?? null, floor: false, score: next.score }] }
    : e));
  return { content: { ...content, experience: reorder(experience), reserve: (content.reserve ?? []).filter(r => r.sourceBulletId !== next.sourceBulletId) }, id: next.sourceBulletId };
}

/**
 * Fits the content to two pages by a line measure: the reduction ladder
 * while over, then whole reserve bullets by relevance while they fit.
 */
export function fitToTwoPages(content: ResumeContent, measureLines: (c: ResumeContent) => number, capacity = FIT_LINES): { content: ResumeContent; steps: FitStep[]; overflow: boolean } {
  const steps: FitStep[] = [];
  let c = content;
  while (measureLines(c) > capacity) {
    const r = reduceOneStep(c);
    if (!r) return { content: c, steps, overflow: true };
    c = r.content;
    steps.push(r.step);
  }
  // Fill: next most relevant whole bullets while they fit; a bullet that does not fit is skipped, never cut.
  const tried = new Set<string>();
  for (;;) {
    const r = addNextFromReserve(c, tried);
    if (!r) break;
    tried.add(r.id);
    if (measureLines(r.content) <= capacity) { c = r.content; steps.push({ step: "add", detail: `added bullet ${r.id}` }); }
  }
  return { content: c, steps, overflow: false };
}

// ─── Saved drafts ───────────────────────────────────────────────────────────

/**
 * Puts any content, including a draft saved under an earlier layout, into
 * the structure: every profile role present with its bullets resolved to
 * the profile's exact text (unknown ids dropped), floors met, the builds,
 * sectors, skills, certifications, education and publications taken from
 * the profile when the content has none, the header from the profile, and
 * the whole fitted to two pages. The draft's own choices (its bullets, the
 * bullets the person unchecked, its order) are kept.
 */
export function restructureContent(content: ResumeContent, input: Omit<AssembleInput, "summary" | "excludedIds">): ResumeContent {
  const savedIds = content.experience.flatMap(e => [...e.bullets].sort((a, b) => a.priority - b.priority).map(b => b.sourceBulletId));
  const ranking = new Map<string, number>(input.ranking ?? []);
  // The draft's own bullets lead, in its own order.
  savedIds.forEach((id, i) => ranking.set(id, 200 - i));
  const excluded = new Set(content.excludedBulletIds ?? []);
  const fresh = assembleResume({
    ...input,
    ranking,
    excludedIds: excluded,
    summary: content.summary ?? "",
    orders: {
      builds: input.orders?.builds ?? content.projects?.map(p => p.sourceBulletId),
      sectors: input.orders?.sectors ?? content.sectors?.map(s => s.sector),
      skills: input.orders?.skills ?? (content.skills?.length ? content.skills : null),
    },
  }).content;
  // Saved bullets come back first (they lead the ranking); what the fill
  // adds beyond them is limited to floors and the space left on two pages.
  return {
    ...fresh,
    requirementCoverage: content.requirementCoverage ?? null,
    targetPriorities: content.targetPriorities ?? null,
    subFocus: content.subFocus ?? null,
    bulletRanking: content.bulletRanking ?? null,
  };
}
