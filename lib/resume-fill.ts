// Small shared helpers for resume selection. The selection itself (floors,
// relevance order, the two-page fit) lives in lib/resume-structure.ts; the
// old eligibility filter, taper and clamp-based fill were removed with the
// single-structure rebuild: an outcome clause is a ranking signal there,
// never a reason to leave a bullet out.

import { impactDensity, outcomeBucket } from "./resume-bullet-relevance";
import { sameEngagement } from "./resume-dedupe";
import { textSimilarity } from "./profile-merge";
import profileRulesConfig from "../config/profile-rules.json";

type EligibilityConfig = { pinFirstInAiBuildsWhenAiJd?: string[] };
const ELIGIBILITY: EligibilityConfig = (profileRulesConfig as { resumeEligibility?: EligibilityConfig }).resumeEligibility ?? {};

/** Impact: a tiebreak among bullets of equal JD relevance. */
export function impactFactor(text: string): number {
  return 1 + 0.25 * Math.min(3, impactDensity(text)) + 0.1 * outcomeBucket(text);
}

export function isSameEngagement(a: string, b: string): boolean {
  return textSimilarity(a, b) >= 0.6 || sameEngagement(a, b);
}

/** Configured bullets an AI-related job should lead with (config resumeEligibility.pinFirstInAiBuildsWhenAiJd). */
export function isAiLeadBullet(text: string): boolean {
  return (ELIGIBILITY.pinFirstInAiBuildsWhenAiJd ?? []).some(n => text.toLowerCase().includes(n.toLowerCase()));
}

// ─── Figures (summary vs bullets) ────────────────────────────────────────

const FIGURE_PATTERN = /\$\s?\d[\d,.]*\s?(?:billion|million|thousand|bn|b|m|k)?|\d[\d,.]*\s?%|\b\d[\d,.]*\+?\s+[a-z-]+/gi;

/** Normalised figures in text: "$10 billion", "80%", "16 projects", "10+ sites" (but never "10+ years", a tenure, not a proof point). */
export function proofFigures(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.match(FIGURE_PATTERN) ?? []) {
    const norm = m.toLowerCase().replace(/[\s,]/g, "");
    if (/\+?(years?|yrs?|months?)$/.test(norm)) continue;
    out.add(norm);
  }
  return out;
}

/** The bare numbers in text ("80%" -> "80", "$10 billion" -> "10"), years and tenure excluded. */
export function bareNumbers(text: string): Set<string> {
  const out = new Set<string>();
  for (const f of proofFigures(text)) {
    const n = f.match(/\d[\d.,]*/)?.[0];
    if (n) out.add(n.replace(/[.,]$/, "").replace(/,/g, ""));
  }
  return out;
}
