// DOES THIS JOB FIT A CAREER TRACK? Scores a job against every track (a title
// match counts 5, each track keyword in the JD counts 1, capped at 8) and
// says whether the best track fits with reasonable confidence. When it does
// not, the job is OFF-TRACK: it is labelled so, and its resume uses the
// closest general archetype rather than a specialist one forced on it.
//
// A track fits when ALL of these hold:
//   - confidence (best score / all scores) is at least MIN_TRACK_CONFIDENCE;
//   - there is real evidence: a title match, or (no title match) at least
//     MIN_KEYWORD_HITS_NO_TITLE distinct keywords of the track; and a title
//     that plainly names another function (sales, recruiting, marketing...)
//     never fits, whatever the keywords say.
//     A long JD hits generic words ("operations", "infrastructure",
//     "customer-facing", "procurement") on its own, so keywords alone are weak
//     evidence of what the job is;
//   - the best track is not tied with a track that wants a different resume.
// Pure and client-safe; reads only config/career-tracks.json.

import { CAREER_TRACKS, OFF_TRACK, type TrackAssignment, type TrackId } from "./career-tracks";

export const MIN_TRACK_CONFIDENCE = 0.5;
// Without a title match: this many distinct track keywords (the scoring cap is 8).
export const MIN_KEYWORD_HITS_NO_TITLE = 8;
// A title that names another function: keywords in its JD never make it a fit.
const OTHER_FUNCTION_TITLE = /\b(account (?:executive|manager|director)|sales|business development|sdr|bdr|recruit(?:er|ing)|talent acquisition|marketing|counsel|paralegal|accountant|payroll|customer (?:support|success)|support (?:specialist|engineer)|technician|facilities|office manager|designer|copywriter|editor|public relations|communications)\b/i;
const AMBIGUITY_RATIO = 0.8;

export type TrackScore = { id: TrackId; score: number };
export type TrackFitInput = { role?: string | null; jdRaw?: string | null; jdParsed?: { keywords?: string[] } | null };

export type TrackFit = {
  id: TrackId;
  confidence: number;
  scores: TrackScore[];
  /** The second track scores within 80% of the best (the model may be asked to choose). */
  ambiguous: boolean;
  titleMatch: boolean;
  keywordHits: number;
  /** The best track fits with reasonable confidence (see the file header). */
  fits: boolean;
  /** Why it does not fit, or a short account of why it does. */
  why: string;
};

const lc = (s: string | undefined | null) => (s ?? "").toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function assessTrackFit(app: TrackFitInput): TrackFit | null {
  const role = lc(app.role);
  const body = `${role} ${lc(app.jdRaw)} ${(app.jdParsed?.keywords ?? []).join(" ").toLowerCase()}`;
  const rows = CAREER_TRACKS.map(t => {
    const titleHit = t.titles.filter(ti => role.includes(ti.toLowerCase())).sort((a, b) => b.length - a.length)[0];
    const hits = t.keywords.filter(k => new RegExp(`(?<![a-z0-9])${escape(k.toLowerCase())}(?![a-z0-9])`).test(body)).length;
    return { id: t.id, archetype: t.resumeArchetype, titleHit: !!titleHit, hits, score: (titleHit ? 5 + titleHit.length / 100 : 0) + Math.min(8, hits) };
  }).sort((a, b) => b.score - a.score);
  const [best, second] = rows;
  if (!best || best.score <= 0) return null;
  const total = rows.reduce((n, r) => n + r.score, 0);
  const confidence = Math.round((best.score / total) * 100) / 100;
  const ambiguous = !!second && second.score >= best.score * AMBIGUITY_RATIO;
  // Two close tracks that want the same resume (consulting and AI deployment
  // both use the consulting archetype) are not a problem for the resume.
  const conflicting = ambiguous && second.archetype !== best.archetype;

  const problems: string[] = [];
  if (confidence < MIN_TRACK_CONFIDENCE) problems.push(`confidence ${confidence.toFixed(2)} is under ${MIN_TRACK_CONFIDENCE}`);
  // A title that plainly names another function never fits (a "Sales Associate" is not a VC "Associate").
  const other = (app.role ?? "").match(OTHER_FUNCTION_TITLE)?.[0];
  if (other) problems.push(`the title is a "${other.toLowerCase()}" role, another function`);
  else if (!best.titleHit && best.hits < MIN_KEYWORD_HITS_NO_TITLE) problems.push(`no title match and only ${best.hits} of its keywords (needs ${MIN_KEYWORD_HITS_NO_TITLE})`);
  if (conflicting) problems.push(`tied with ${second.id}, which wants a different resume`);
  const why = problems.length
    ? `closest track ${best.id}, but ${problems.join("; ")}`
    : `${best.titleHit ? "title match" : `${best.hits} keyword hits`}, confidence ${confidence.toFixed(2)}`;
  return {
    id: best.id, confidence, scores: rows.map(r => ({ id: r.id, score: r.score })), ambiguous,
    titleMatch: best.titleHit, keywordHits: best.hits, fits: problems.length === 0, why,
  };
}

/** The track assignment for a fit result: the track when it fits, otherwise off-track (general archetype). */
export function assignmentFromFit(fit: TrackFit | null, method: "rules" | "model" = "rules"): TrackAssignment {
  if (fit?.fits) {
    const t = CAREER_TRACKS.find(x => x.id === fit.id)!;
    return { id: t.id, archetype: t.resumeArchetype, confidence: fit.confidence, method };
  }
  return {
    id: OFF_TRACK, archetype: "general", confidence: fit?.confidence ?? 0, method,
    ...(fit ? { closest: fit.id } : {}),
    why: fit ? fit.why : "no career track keyword or title matches this job",
  };
}

/** The label to show for a track assignment ("Off-track" included). */
export function trackLabel(track: { id: string } | null | undefined): string {
  if (!track) return "Unclassified";
  if (track.id === OFF_TRACK) return "Off-track";
  return CAREER_TRACKS.find(t => t.id === track.id)?.label ?? track.id;
}
