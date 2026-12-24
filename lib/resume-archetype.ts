// Role-adaptive resume archetypes. Distinct from Profile.roleType (which drives
// company discovery / other generation) because resume conventions split more
// finely — e.g. Finance and VC/Investing read very differently on a resume
// despite both mapping to Profile.roleType === "finance".
//
// Sourced from: Management Consulted / IGotAnOffer (consulting), Mergers &
// Inquisitions (IB), GrowthEquityInterviewGuide / Leland (VC), Exponent /
// Product School (PM), Jake's Resume + Exponent (AI/ML/engineering).

import { Profile, RoleType } from "./profile";
import type { Application } from "./store";
import { assessTrackFit, assignmentFromFit } from "./track-fit";
import { OFF_TRACK } from "./career-tracks";
import profileRulesConfig from "../config/profile-rules.json";
// A plain data import (resolveJsonModule) — client-safe, no fs, no
// server-only. This lets resolveConfiguredYearsOfExperience/
// resolveConfiguredMaxPages below live here rather than behind a
// server-only wall, since the years/pages values also need to be
// available client-side (e.g. app/resume-document.tsx resolves maxPages
// before calling the export API). Nothing in this file reads
// forbiddenTerms/neverCite/employerLocations from it — those stay behind
// lib/resume-confidentiality.ts's server-only fs loader, which also owns
// the actual hard gates. A config edit here requires a rebuild to take
// effect client-side, same as any other statically-imported data.

export type ResumeArchetype =
  | "consulting"
  | "vc_investing"
  | "product"
  | "ai_ml_engineering"
  | "finance_ib"
  | "design"
  | "general";

export const RESUME_ARCHETYPE_LABELS: Record<ResumeArchetype, string> = {
  consulting: "Consulting (MBB / Strategy)",
  vc_investing: "Venture Capital / Investing",
  product: "Product Management",
  ai_ml_engineering: "AI / ML / Engineering",
  finance_ib: "Finance / Investment Banking",
  design: "Design / Brand",
  general: "General",
};

/**
 * An archetype changes EMPHASIS only: which bullets are selected and their
 * order, the profile paragraph's emphasis, and the order of builds, sectors
 * and skills. It never changes structure, headings or page count: every
 * resume has the one structure in lib/resume-structure.ts, at most two A4
 * pages.
 */
export type ResumeSpec = {
  label: string;
  /** What evidence to put forward for this kind of role. */
  emphasize: string;
  /** What not to put forward. */
  omit: string;
  /** What recruiters/screeners in this field specifically scan for. */
  whatScreenersWant: string;
  /** What "quantified impact" concretely means in this field: the units that matter. */
  quantifiedImpactMeaning: string;
  /** Vocabulary/tone conventions specific to this field (the profile paragraph). */
  languageConventions: string;
};

/** Every resume, every mode: at most two A4 pages. */
export const RESUME_MAX_PAGES = 2;

export const RESUME_SPECS: Record<ResumeArchetype, ResumeSpec> = {
  consulting: {
    label: RESUME_ARCHETYPE_LABELS.consulting,
    emphasize: "Engagements with a clear client type, sector and decision; quantified business impact; structured problem solving; executive communication.",
    omit: "Deep technical jargon and tool internals.",
    whatScreenersWant: "Problem structuring, quantified business impact, executive communication and the firms and clients behind the work. Screeners hunt for firm names and numbers before reading closely.",
    quantifiedImpactMeaning: "$ revenue captured or cost saved, % margin or efficiency uplift, deal or programme size, timeline compression, number of workstreams owned.",
    languageConventions: "Precise, structured, action-first, no first person. Consulting vocabulary only when true, never as filler.",
  },
  vc_investing: {
    label: RESUME_ARCHETYPE_LABELS.vc_investing,
    emphasize: "Deal sourcing, diligence, financial modelling, investment theses, founder and operator experience.",
    omit: "Generic 'analytical skills' language not tied to a named deal or company.",
    whatScreenersWant: "Deal judgment: sourcing, thesis-writing, and operating experience or financial modelling depth, with a distinctive edge (network, domain expertise or analytical rigour).",
    quantifiedImpactMeaning: "Capital deployed ($), deals sourced, screened or closed, fund size, portfolio outcomes (valuation growth, follow-on rounds).",
    languageConventions: "Confident, thesis-driven language (identified, underwrote, led diligence on).",
  },
  product: {
    label: RESUME_ARCHETYPE_LABELS.product,
    emphasize: "Cross-functional leadership, product sense and measurable shipped outcomes; scope owned for senior roles.",
    omit: "Scope statements with no attached outcome.",
    whatScreenersWant: "End-to-end ownership, cross-functional leadership and business-metric fluency: outcomes (retention, revenue, engagement), not features.",
    quantifiedImpactMeaning: "User growth %, retention or churn change, revenue or ARR impact, conversion lift, adoption numbers, time to launch.",
    languageConventions: "Outcome-first phrasing. Enough technical fluency to signal credibility, never overclaimed.",
  },
  ai_ml_engineering: {
    label: RESUME_ARCHETYPE_LABELS.ai_ml_engineering,
    emphasize: "Systems built and deployed, quantified technical impact, named tools, languages and architectures.",
    omit: "Generic 'built an AI system' work with no named stack or result.",
    whatScreenersWant: "Concrete system-scale evidence and named technologies; often screened by an engineer.",
    quantifiedImpactMeaning: "Latency, reliability %, accuracy lift, cost reduction, throughput, users or requests served, time saved.",
    languageConventions: "Name the stack. Precise engineering verbs (shipped, architected, optimised, scaled).",
  },
  finance_ib: {
    label: RESUME_ARCHETYPE_LABELS.finance_ib,
    emphasize: "Transactions with named size, financial modelling and valuation work.",
    omit: "Work not tied to a deal, a model or a number.",
    whatScreenersWant: "Deal experience, modelling skill and pedigree, scanned in seconds.",
    quantifiedImpactMeaning: "Transaction size ($M/$B), deals executed, valuation methods applied (DCF, LBO, comparables), model complexity.",
    languageConventions: "Formulaic, information-dense, specifics then result.",
  },
  design: {
    label: RESUME_ARCHETYPE_LABELS.design,
    emphasize: "Named work and brands, the brief and the idea, what shipped, team led, and what it changed for the business.",
    omit: "Lists of software and generic 'creative' language with no named project.",
    whatScreenersWant: "The portfolio first; then taste shown through named clients and projects, scope of ownership, and people led.",
    quantifiedImpactMeaning: "Launches, reach, conversion or sales change, brands or campaigns shipped, team size, budgets, awards.",
    languageConventions: "Plain and specific. Name the project and the role played in it. No superlatives.",
  },
  general: {
    label: RESUME_ARCHETYPE_LABELS.general,
    emphasize: "Whatever the JD's key requirements call for most directly.",
    omit: "Generic filler and skills the profile doesn't support.",
    whatScreenersWant: "Whatever this job's stated requirements say: mirror the JD's own priorities.",
    quantifiedImpactMeaning: "Whatever metric the JD emphasises; $, % and scale wherever the profile has real numbers.",
    languageConventions: "Plain, professional, JD-mirrored vocabulary.",
  },
};

// A bare "AI" or "ML" in a company name, a sector or a JD requirement says
// nothing about what the job is (an AI company's sales role is full of them),
// so for the AI/ML engineering archetype those only count in the role TITLE;
// elsewhere it takes a phrase that names the work.
const AI_ML_TITLE = /\b(machine learning|\bml\b|\bai\b|software engineer|backend engineer|full[\s-]?stack|data scientist|ml engineer)\b/i;
const AI_ML_PHRASE = /\b(machine learning|ml engineer|software engineer|backend engineer|full[\s-]?stack|data scientist)\b/i;

const DESIGN_TITLE = /\b(designer|art director|creative director|design (director|lead|manager)|head of (brand )?design|brand (strategist|designer|design))\b/i;
const NEVER = /(?!)/;

const KEYWORD_RULES: { archetype: ResumeArchetype; pattern: RegExp; titlePattern?: RegExp }[] = [
  { archetype: "design", pattern: NEVER, titlePattern: DESIGN_TITLE },
  { archetype: "vc_investing", pattern: /\b(venture capital|vc associate|vc analyst|growth equity|investment associate|portfolio (?:company|management)|fund (?:manager|associate)|\bvc\b)\b/i },
  { archetype: "finance_ib", pattern: /\b(investment bank(?:ing)?|m&a|mergers (?:and|&) acquisitions|corporate finance|equity research|ib analyst|\bib\b)\b/i },
  { archetype: "consulting", pattern: /\b(strategy consult(?:ing|ants?)?|management consult(?:ing|ants?)?|consulting services|mckinsey|global strategy consultancy|bcg|boston consulting)\b/i },
  { archetype: "product", pattern: /\b(product manager|product management|\bpm\b(?!\s*\/))/i },
  { archetype: "ai_ml_engineering", pattern: AI_ML_PHRASE, titlePattern: AI_ML_TITLE },
];

export type ArchetypeBasis = "override" | "manual_track" | "keywords" | "track" | "off_track";
export type ArchetypeDetection = { archetype: ResumeArchetype; basis: ArchetypeBasis; note: string };

/**
 * The resume archetype for a job, and why. A specialist archetype is used only
 * on evidence: an explicit choice, a manual track, a keyword that names the
 * work, or a career track the job fits with reasonable confidence. A job no
 * track fits (off-track) gets the closest general archetype ("general"); the
 * profile's own specialism is not forced onto it.
 */
export function detectResumeArchetypeDetailed(_profile: Profile, app: Application, override?: ResumeArchetype): ArchetypeDetection {
  if (override) return { archetype: override, basis: "override", note: "chosen explicitly" };
  if (app.track?.method === "manual") return { archetype: app.track.archetype, basis: "manual_track", note: `track set by hand (${app.track.id})` };

  const body = [app.role ?? "", app.company ?? "", app.sector ?? "", ...(app.jdParsed?.keyRequirements ?? [])].join(" ");
  for (const { archetype, pattern, titlePattern } of KEYWORD_RULES) {
    if (pattern.test(body) || (titlePattern && titlePattern.test(app.role ?? ""))) return { archetype, basis: "keywords", note: "a keyword in the job names this kind of work" };
  }

  const track = app.track ?? assignmentFromFit(assessTrackFit(app));
  if (track.id === OFF_TRACK) return { archetype: "general", basis: "off_track", note: `off-track: ${track.why ?? "no career track fits"}; using the general archetype` };
  return { archetype: track.archetype, basis: "track", note: `fits career track ${track.id} (confidence ${track.confidence})` };
}

/**
 * Detect the resume archetype for a given application.
 * Precedence: explicit override > manual track > keyword match > the career
 * track the job fits > "general" (off-track). See detectResumeArchetypeDetailed.
 */
export function detectResumeArchetype(profile: Profile, app: Application, override?: ResumeArchetype): ResumeArchetype {
  return detectResumeArchetypeDetailed(profile, app, override).archetype;
}

// Named-firm match ONLY — deliberately narrower than the "consulting"
// KEYWORD_RULES entry above (which also matches generic "strategy consult"/
// "management consult" phrasing). Those generic phrases describe general
// consulting (Accenture, Big 4, MNC advisory), not MBB specifically, and
// per the research basis for this page-count rule, consulting defaults to
// general — only an actual McKinsey/BCG match should invoke the
// MBB one-page convention.
const MBB_PATTERN = /\b(mckinsey|global strategy consultancy|bcg|boston consulting)\b/i;

/** Is this application's target specifically an MBB firm (McKinsey/BCG)? */
export function isMbbConsulting(app: Application): boolean {
  const haystack = [
    app.role ?? "",
    app.company ?? "",
    app.sector ?? "",
    ...(app.jdParsed?.keyRequirements ?? []),
  ].join(" ");
  return MBB_PATTERN.test(haystack);
}

/**
 * Parses Profile.yearsOfExperience (free text, e.g. "7+", "5-8 years", "")
 * into a comparable number — the leading digit run, or 0 when unparseable/
 * blank. Same convention already used elsewhere in this codebase (see
 * lib/server/services/automation-service.ts) for consistency; an unknown
 * years-of-experience value is treated as "not yet 5+", which keeps the
 * one-page default rather than assuming seniority that isn't confirmed.
 */
export function parseYearsOfExperience(profile: Profile): number {
  return parseInt((profile.yearsOfExperience || "0").replace(/[^0-9]/g, ""), 10) || 0;
}

/**
 * The page ceiling: two A4 pages for every job, every mode (MBB consulting
 * included) and every candidate. Kept as a function for its callers.
 */
export function resolveMaxPages(_profile: Profile, _app: Application, _archetype: ResumeArchetype): number {
  return RESUME_MAX_PAGES;
}

// ---------------------------------------------------------------------
// docs/MASTER-PROFILE-SPEC.md target-archetype mapping (Part 3 / Appendix
// yearsByArchetype + pagesByArchetype). This is a DIFFERENT, finer-grained
// taxonomy than ResumeArchetype above — e.g. "consulting" splits into
// consulting_mbb vs consulting_senior here, and "startup"/"chief_of_staff"
// have no ResumeArchetype equivalent at all. Kept separate rather than
// folded into ResumeArchetype itself, which stays the stable key every
// RESUME_SPECS/section-sequence/format-gate lookup in this codebase
// already indexes by.
// ---------------------------------------------------------------------

export type TargetArchetypeKey =
  | "consulting_mbb"
  | "consulting_senior"
  | "ai_product"
  | "startup"
  | "vc_investing"
  | "chief_of_staff";

const CHIEF_OF_STAFF_PATTERN = /\bchief[\s-]of[\s-]staff\b/i;
const STARTUP_PATTERN = /\bstartup\b|\bfounder\b|\bfounding\b|\bco-founder\b/i;

/**
 * Maps this application's target onto one of the spec's named target
 * archetypes. Returns undefined when nothing in the spec's list applies
 * (e.g. finance_ib or general with no startup/chief-of-staff signal) —
 * callers fall back to the generic, ResumeArchetype-only defaults.
 */
export function resolveTargetArchetypeKey(app: Application, archetype: ResumeArchetype): TargetArchetypeKey | undefined {
  const haystack = [
    app.role ?? "",
    app.company ?? "",
    app.sector ?? "",
    ...(app.jdParsed?.keyRequirements ?? []),
  ].join(" ");

  if (CHIEF_OF_STAFF_PATTERN.test(haystack)) return "chief_of_staff";
  if (archetype === "consulting") return isMbbConsulting(app) ? "consulting_mbb" : "consulting_senior";
  if (archetype === "vc_investing") return "vc_investing";
  if (STARTUP_PATTERN.test(haystack)) return "startup";
  if (archetype === "product" || archetype === "ai_ml_engineering") return "ai_product";
  return undefined;
}

type ProfileRulesConfigShape = { yearsByArchetype?: Record<string, string> };
const CONFIG = profileRulesConfig as ProfileRulesConfigShape;

/** The legacy default (docs/MASTER-PROFILE-SPEC.md Part 3), used only when no row matches and the profile has no years. */
export const LEGACY_YEARS_DEFAULT = "7+";

// The JD states the 6-8 band exactly: "6-8 years", "6 to 8 years", "6–8 years".
const SIX_TO_EIGHT = /\b6\s*(?:-|\u2013|\u2014|to)\s*8\s*\+?\s*(?:years?|yrs?)\b/i;

export type YearsClaimSource = "override" | "jd_band" | "table" | "profile" | "legacy_default";
export type YearsClaim = { years: string; source: YearsClaimSource; reason: string; targetKey?: TargetArchetypeKey };

const TARGET_LABEL: Record<TargetArchetypeKey, string> = {
  consulting_mbb: "MBB consulting", consulting_senior: "senior consulting (Manager roles at firms like Accenture or BCG)",
  ai_product: "an AI or product role", startup: "a startup role", vc_investing: "a venture role", chief_of_staff: "a Chief of Staff role",
};

/**
 * The years-of-experience figure for THIS job (docs/MASTER-PROFILE-SPEC.md
 * Part 3), chosen by code from the job's career track and archetype, never
 * by the model:
 *   1. the person's override for this application;
 *   2. "6-8" only when the job description states that exact band;
 *   3. the per-target table (config yearsByArchetype): 10+ for senior
 *      consulting, Accenture/BCG Manager, Chief of Staff and venture roles
 *      (counted from Madcue's founding, June 2015); 8 for AI, product and
 *      startup roles;
 *   4. no row matches: the profile's own years field, else the legacy 7+.
 */
export function resolveYearsClaim(profile: Pick<Profile, "yearsOfExperience" | "stage">, app: Application, archetype: ResumeArchetype): YearsClaim {
  const override = (app.yearsOverride ?? "").trim();
  if (override) return { years: override, source: "override", reason: "your override for this application" };
  const jdText = [app.jdRaw ?? "", ...(app.jdParsed?.keyRequirements ?? [])].join("\n");
  if (!profile.stage && SIX_TO_EIGHT.test(jdText)) return { years: "6-8", source: "jd_band", reason: "the job description states the 6-8 years band" };
  // The table and the legacy default describe the owner's career; anyone else gets their own figure or none.
  if (profile.stage) {
    const mine = (profile.yearsOfExperience ?? "").trim();
    return mine && profile.stage !== "student" ? { years: mine, source: "profile", reason: "your profile's years field" } : { years: "", source: "profile", reason: "no years of experience are claimed" };
  }
  const key = resolveTargetArchetypeKey(app, archetype);
  const configured = key ? CONFIG.yearsByArchetype?.[key] : undefined;
  if (key && configured) {
    const track = app.track?.id ? `career track ${app.track.id}, ` : "";
    return { years: configured, source: "table", reason: `${track}archetype ${archetype}: ${TARGET_LABEL[key]} (Part 3 table)`, targetKey: key };
  }
  const own = (profile.yearsOfExperience ?? "").trim();
  if (own) return { years: own, source: "profile", reason: `no row of the Part 3 table matches archetype ${archetype}: your profile's years field` };
  return { years: LEGACY_YEARS_DEFAULT, source: "legacy_default", reason: `no row matches archetype ${archetype} and the profile has no years: the legacy default` };
}

/** The figure resolveYearsClaim chose (kept for its callers). */
export function resolveConfiguredYearsOfExperience(profile: Profile, app: Application, archetype: ResumeArchetype): string {
  return resolveYearsClaim(profile, app, archetype).years;
}

/** The page ceiling: always RESUME_MAX_PAGES (two). */
export function resolveConfiguredMaxPages(_profile: Profile, _app: Application, _archetype: ResumeArchetype): number {
  return RESUME_MAX_PAGES;
}
