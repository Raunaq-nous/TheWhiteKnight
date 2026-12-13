// PROFILE PARAGRAPH RULES. Three sentences, at most 95 words:
//   1. Identity, years of experience (the figure the Part 3 table chose for this job) and current role.
//   2. The work, sectors and regions most relevant to the job, listed first.
//   3. Building and deploying AI tools, and the founded venture.
// Never "first principles", "approaches every engagement", a banned phrase,
// a figure that also appears in a bullet, or JD wording copied wholesale.
//
// summaryViolations is the check; repairSummary is the deterministic last
// resort after the model's one corrective retry (resume-generation-service).

import { bareNumbers } from "./resume-fill";
import { tokens } from "./resume-jd";
import profileRulesConfig from "../config/profile-rules.json";

export const SUMMARY_MAX_SENTENCES = 3;
// At most 95 words (this replaced the earlier "about 60 words" rule).
export const SUMMARY_MAX_WORDS = 95;
export const SUMMARY_TARGET_WORDS = SUMMARY_MAX_WORDS;
// A run of this many consecutive JD words is copying, not framing.
const JD_COPY_RUN = 6;

const FILLER_PATTERNS: [RegExp, string][] = [
  [/first[- ]principles?/i, '"first principles"'],
  [/approach(es|ed)? every engagement/i, '"approaches every engagement"'],
];
const EXTRA_BANNED = ["results-oriented", "leveraged", "spearheaded", "synergies", "dynamic professional", "seasoned professional"];

export function splitSentences(text: string): string[] {
  return text.trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"(])/).map(s => s.trim()).filter(Boolean);
}

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean);

function jdCopyRun(summary: string, jdText: string): string | null {
  const jd = ` ${jdText.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ")} `;
  const w = summary.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 0; i + JD_COPY_RUN <= w.length; i++) {
    const run = w.slice(i, i + JD_COPY_RUN).join(" ");
    // Ignore runs that are mostly stopwords: those are grammar, not copying.
    if (tokens(run).size >= 3 && jd.includes(` ${run} `)) return run;
  }
  return null;
}

export type SummaryCheckInput = { bulletTexts: string[]; jdText?: string; /** The years figure chosen for this job (resolveYearsClaim), e.g. "10+" or "8": any other years figure fails. */ years?: string };

// "10+ years", "8 years", "12-year", "10 plus years", and bands: "6-8 years", "6 to 8 years"
const YEARS_PATTERN = /\b(\d{1,2})(?:\s*(?:-|\u2013|to)\s*\d{1,2})?\s*(\+|plus)?\s*-?\s*(?:years?|yrs?)\b/gi;
const normYears = (s: string) => s.toLowerCase().replace(/plus/g, "+").replace(/years?|yrs?/g, "").replace(/[^0-9+]/g, "");

/** Every years-of-experience figure in the text that is not the profile's own value. */
export function wrongYearsClaims(summary: string, years: string | undefined): string[] {
  const want = normYears(years ?? "");
  if (!want) return [];
  return [...summary.matchAll(YEARS_PATTERN)].map(m => m[0]).filter(m => normYears(m) !== want);
}

/** Human-readable rule violations; empty when the summary meets every rule. */
export function summaryViolations(summary: string, input: SummaryCheckInput): string[] {
  const out: string[] = [];
  if (!summary.trim()) return out;
  const sentences = splitSentences(summary);
  if (sentences.length > SUMMARY_MAX_SENTENCES) out.push(`${sentences.length} sentences (max ${SUMMARY_MAX_SENTENCES})`);
  const n = words(summary).length;
  if (n > SUMMARY_MAX_WORDS) out.push(`${n} words (at most ${SUMMARY_MAX_WORDS})`);
  for (const [re, label] of FILLER_PATTERNS) if (re.test(summary)) out.push(`uses ${label}`);
  const banned = [...((profileRulesConfig as { bannedPhrases?: string[] }).bannedPhrases ?? []), ...EXTRA_BANNED];
  for (const p of banned) if (summary.toLowerCase().includes(p.toLowerCase())) out.push(`uses banned phrase "${p}"`);
  const bulletNumbers = new Set(input.bulletTexts.flatMap(t => [...bareNumbers(t)]));
  const shared = [...bareNumbers(summary)].filter(x => bulletNumbers.has(x));
  if (shared.length) out.push(`repeats figure(s) already in a bullet: ${shared.join(", ")}`);
  const copied = input.jdText ? jdCopyRun(summary, input.jdText) : null;
  if (copied) out.push(`copies JD wording: "${copied}"`);
  const wrong = wrongYearsClaims(summary, input.years);
  if (wrong.length) out.push(`states years of experience as "${wrong.join('", "')}" but the figure chosen for this job is "${(input.years ?? "").trim()}"`);
  return out;
}

/**
 * Deterministic last resort, never adding text: keeps sentence 1, drops any
 * later sentence that repeats a bullet figure or uses filler, keeps at most
 * 3 sentences, then trims whole sentences to fit the word limit.
 */
export function repairSummary(raw: string, input: SummaryCheckInput): string {
  // A wrong years figure is replaced by the profile's own value (the one change that adds nothing new).
  const want = (input.years ?? "").trim();
  const summary = want ? raw.replace(YEARS_PATTERN, m => (normYears(m) === normYears(want) ? m : `${want.replace(/\s*years?$/i, "")} years`)) : raw;
  const bulletNumbers = new Set(input.bulletTexts.flatMap(t => [...bareNumbers(t)]));
  const isBad = (s: string) =>
    [...bareNumbers(s)].some(x => bulletNumbers.has(x)) || FILLER_PATTERNS.some(([re]) => re.test(s));
  const sentences = splitSentences(summary);
  const kept = sentences.filter((s, i) => i === 0 || !isBad(s)).slice(0, SUMMARY_MAX_SENTENCES);
  while (kept.length > 1 && words(kept.join(" ")).length > SUMMARY_MAX_WORDS) kept.pop();
  return kept.join(" ");
}

// ─── Which rule broke ───────────────────────────────────────────────────────

export type SummaryRule = "max_sentences" | "max_words" | "filler_phrase" | "banned_phrase" | "repeated_figure" | "jd_copy" | "years_claim";

/** The rule a violation message from summaryViolations belongs to. */
export function summaryRuleOf(violation: string): SummaryRule {
  if (/sentences \(max/.test(violation)) return "max_sentences";
  if (/words \(at most/.test(violation)) return "max_words";
  if (/^uses "/.test(violation)) return "filler_phrase";
  if (/^uses banned phrase/.test(violation)) return "banned_phrase";
  if (/^repeats figure/.test(violation)) return "repeated_figure";
  if (/^states years of experience/.test(violation)) return "years_claim";
  return "jd_copy";
}

const ruleList = (violations: string[]) => violations.map(v => `${summaryRuleOf(v)} (${v})`).join("; ");

/** One line saying which summary rule(s) the first draft broke, what the retry did, and whether code had to repair it. */
export function describeSummaryReport(r: { violations: string[]; retried: boolean; violationsAfterRetry: string[]; repaired: boolean }): string {
  if (!r.violations.length) return "first draft passed every summary rule";
  const after = r.retried
    ? `; model retry ${r.violationsAfterRetry.length ? `still broke ${ruleList(r.violationsAfterRetry)}` : "passed"}`
    : r.violationsAfterRetry.length ? `; still broke ${ruleList(r.violationsAfterRetry)}` : "";
  return `first draft broke ${ruleList(r.violations)}${after}${r.repaired ? "; repaired in code (sentences dropped)" : ""}`;
}

// ─── What the generator is told, so it can obey the checker ─────────────────

/** Every phrase the checker rejects, so the prompt can list them instead of saying "the banned lists". */
export function bannedSummaryPhrases(): string[] {
  return [...new Set([...((profileRulesConfig as { bannedPhrases?: string[] }).bannedPhrases ?? []), ...EXTRA_BANNED])];
}

/** The figures the bullets already carry (the summary may not repeat them), numerically sorted. */
export function figuresInBullets(bulletTexts: string[], limit = 60): string[] {
  const all = new Set(bulletTexts.flatMap(t => [...bareNumbers(t)]));
  return [...all].sort((a, b) => parseFloat(a) - parseFloat(b) || a.localeCompare(b)).slice(0, limit);
}

