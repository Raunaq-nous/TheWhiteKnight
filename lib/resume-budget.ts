// Resume budget constants. Nothing here shortens or rewrites text any more:
// the resume is fitted to two pages by selecting whole bullets
// (lib/resume-structure.ts). The clamp, compress and band functions that
// used to cut bullets to fit were removed with the single-structure rebuild.

export const ONE_PAGE_BUDGET = {
  // "Exactly 2 lines, max" for the summary — ~100 chars/line at this layout.
  summaryMaxChars: 200,
  keyImpactMaxItems: 3,
  keyImpactItemMaxChars: 180,
  // Per-entry: 2-3 bullets per shown role (BUG D — tightened from 4).
  bulletsPerRoleMax: 3,
  // A shown role must never be left looking thin — the most recent/most
  // relevant role is the most-read part of the page. Enforced by
  // un-promoting top-band items rather than by dedupe sparing a duplicate
  // (see enforceMinBulletsPerRole below).
  experienceMinBulletsPerRole: 2,
  // The Key Projects & Impact / Key Wins band must read as a portfolio
  // across the candidate's career, not a highlight reel of one employer.
  topBandMaxPerCompany: 2,
  // At most this many roles get full treatment; any role beyond it is
  // compressed to its single strongest bullet, never dropped (see
  // capRolesByRelevance).
  experienceMaxRoles: 4,
  // Global ceiling across ALL shown roles combined.
  totalExperienceBulletsMax: 10,
  // Target ~200 chars (enforced at generation, lib/prompts.ts); hard
  // ceiling here is deliberately higher than the target so the clamp is a
  // rare backstop, not the primary shortener (BUG B).
  bulletMaxChars: 240,
  skillsMaxCategories: 3,
  skillsMaxItemsPerCategory: 6,
  educationMaxEntries: 2,
} as const;

// Applies only when archetype.maxPages allows 2 pages AND the candidate is
// actually eligible for one (see resolveMaxPages in lib/resume-archetype.ts
// — years-of-experience and MBB-vs-general are already resolved by the
// time maxPages reaches this module). The extra room goes to MORE of the
// same already-ranked, quantified content — more roles shown, more bullets
// per role, a fuller Key Projects & Impact band — never to filler; the
// impact-density ranking (lib/resume-bullet-relevance.ts) still decides
// what fills the extra space, this just raises how much of it survives.
export const TWO_PAGE_BUDGET = {
  ...ONE_PAGE_BUDGET,
  // Part 8's profile-summary formula (docs/MASTER-PROFILE-SPEC.md) is a
  // full paragraph — role+years+breadth+position, ownership woven with
  // first principles, the build-and-deploy differentiator, geographies and
  // sectors — which does not fit in the 1-page format's 2-line/~200-char
  // summary. A 2-page resume has the room for it.
  summaryMaxChars: 600,
  // CEILINGS only. What actually fills two pages is FILL_TARGETS below
  // (lib/resume-fill.ts) plus measure-and-fill on export. These used to be
  // the only numbers, and they summed to ~1.1 pages in the spec's 9pt
  // two-page format, so a light model selection always under-filled.
  keyImpactMaxItems: 4,
  bulletsPerRoleMax: 12,
  experienceMaxRoles: 8,
  totalExperienceBulletsMax: 36,
  // Full-length bullets on two pages: the 240-char one-page cap compressed
  // or dropped most master-spec Global Strategy Consultancy bullets (243-364 chars), shrinking the
  // content that should have filled page two.
  bulletMaxChars: 400,
  keyImpactItemMaxChars: 400,
  skillsMaxCategories: 4,
  skillsMaxItemsPerCategory: 8,
  educationMaxEntries: 2,
} as const;

// LENGTH WITHOUT PADDING (lib/resume-fill.ts). Selection is by JD
// relevance among quality-eligible bullets (an outcome clause), tapered by
// recency and seniority, never padded to a line count:
//   - caps/floors per role by recency (index 0 = the current role): the
//     current role carries its full relevant set, the next role the next
//     most, the two before it 3-4 each, anything older (and any founder
//     role) 2.
//   - floors come from the role's best eligible bullets regardless of
//     relevance (a role is never shown empty); everything above a floor
//     must clear relevanceThreshold (0..1).
//   - if eligible content runs out before page two is half full, export
//     proceeds with a warning instead of padding or blocking.
export const FILL_TARGETS = {
  perEmployerMin: 2,
  taperCaps: [10, 8, 4, 4] as readonly number[],
  taperFloors: [2, 2, 3, 3] as readonly number[],
  laterRoleCap: 2,
  laterRoleFloor: 2,
  founderRoleCap: 2,
  relevanceThreshold: 0.4,
  // Estimated DOCX lines (estimateDocxLines), calibrated against real
  // LibreOffice renders: one page of the two-page format is ~78 estimated
  // lines. targetLines (page two half full) is reported, never padded to;
  // maxLines stops the fill short of a third page.
  linesPerPage: 78,
  targetLines: 117,
  maxLines: 152,
} as const;

const FOUNDER_ROLE = /\b(co-?founder|founder|owner)\b/i;

/** The taper cap and floor for the role at recency `index` (0 = current). */
export function taperFor(index: number, role?: string | null): { cap: number; floor: number } {
  const cap = FOUNDER_ROLE.test(role ?? "") ? FILL_TARGETS.founderRoleCap : (FILL_TARGETS.taperCaps[index] ?? FILL_TARGETS.laterRoleCap);
  const floor = Math.min(cap, FILL_TARGETS.taperFloors[index] ?? FILL_TARGETS.laterRoleFloor);
  return { cap, floor };
}

export type ResumeBudget = {
  readonly summaryMaxChars: number;
  readonly keyImpactMaxItems: number;
  readonly keyImpactItemMaxChars: number;
  readonly bulletsPerRoleMax: number;
  readonly experienceMinBulletsPerRole: number;
  readonly topBandMaxPerCompany: number;
  readonly experienceMaxRoles: number;
  readonly totalExperienceBulletsMax: number;
  readonly bulletMaxChars: number;
  readonly skillsMaxCategories: number;
  readonly skillsMaxItemsPerCategory: number;
  readonly educationMaxEntries: number;
};

/** Selects the right budget for the resolved page ceiling — never a third tier, 3+ pages are never allowed. */
export function budgetForMaxPages(maxPages: number): ResumeBudget {
  return maxPages >= 2 ? TWO_PAGE_BUDGET : ONE_PAGE_BUDGET;
}


// Marks the quantified/scope-marker "outcome" of a CAR bullet — a dollar
// value, a percentage, a "N+ [things]" scale marker, or one of a handful of
// fixed high-signal phrases (board-level, C-suite, multi-billion-dollar).
// Used to find the LAST clause of a bullet that contains real impact, so
// clamping can protect it and shorten everything BEFORE it instead (BUG B).
// NOTE: the currency alternative accepts BOTH the spelled-out word
// ("billion") and the bare abbreviation letter ("B") right after the
// digits — "$10B" is just as real a scope marker as "$10.45B", and a
// digit run abutting a bare letter (no space, no decimal point) can never
// satisfy a trailing \b on its own (word char directly followed by word
// char), so the abbreviation form needs its own explicit alternative
// rather than relying on [bmk]illion to (accidentally) cover it.
// "N+" uses (?!\w), not a trailing \b: "+" is a non-word character, so \b
// after it only holds when a letter/digit follows directly ("10+x"), which
// made "10+ plants" / "55+ partial" invisible. The scope-noun alternative
// allows digit-group commas ("70,000") and one qualifier word between the
// number and the noun ("70,000 monthly viewers"). "Fortune 500/1000" is a
// list name, not a scope figure, so a number right after "Fortune" is skipped.
export const OUTCOME_MARKER_PATTERN =
  /\$[\d,.]+\s?(?:[bmk]illion|[bmk])?\b|\d+(\.\d+)?%|\b\d+\+(?!\w)|\bboard[- ]level\b|\bc-suite\b|\bmulti-billion(?:-dollar)?\b|\bmulti-million(?:-dollar)?\b|\b(?<!fortune\s)\d[\d,]*\+?\s?(?:[a-z-]+\s)?(?:sites?|projects?|mandates?|clients?|engagements?|workstreams?|deals?|years?|months?|people|hires?|plants?|process(?:es)?|cases?|creators?|viewers?|industr(?:y|ies)|integrators?)\b/i;
