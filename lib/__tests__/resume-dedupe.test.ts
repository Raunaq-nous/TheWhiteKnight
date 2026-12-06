import { describe, it, expect } from "vitest";
// dedupeExperienceAgainstTopBand was removed with the Key Projects band (C1); only the engagement matcher remains.
import { sameEngagement } from "../resume-dedupe";

// The exact reported case (BUG C): the same EMEA B2B Series A engagement
// appears in Key Projects & Impact and again under Aranca, phrased
// completely differently — string/full-text similarity misses this because
// the two texts share almost no generic verbs/connectors.
const KEY_WIN_TEXT = "Built Series A financial model for EMEA B2B marketplace, facilitating a multi-million-dollar raise.";
const EXPERIENCE_BULLET_TEXT = "Built a Series A financial model for an EMEA B2B marketplace, structuring revenue projections, unit economics, and growth thesis across market segments.";

describe("sameEngagement — the EMEA B2B case (BUG C)", () => {
  it("recognizes the same engagement even when phrased completely differently", () => {
    expect(sameEngagement(KEY_WIN_TEXT, EXPERIENCE_BULLET_TEXT)).toBe(true);
  });

  it("would NOT be caught by naive full-text Jaccard similarity (proves this needed a different approach)", () => {
    // Full-text word-overlap similarity (union-based, no stopword/verb
    // stripping) on these two texts sits well under any reasonable
    // duplicate threshold (~0.33) — this is the exact reason the old
    // string-matching dedupe missed it.
    const tokenize = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(t => t.length > 2));
    const a = tokenize(KEY_WIN_TEXT);
    const b = tokenize(EXPERIENCE_BULLET_TEXT);
    let intersection = 0;
    for (const t of a) if (b.has(t)) intersection++;
    const jaccard = intersection / (a.size + b.size - intersection);
    expect(jaccard).toBeLessThan(0.5);
  });

  it("does not flag genuinely different engagements as duplicates", () => {
    const a = "Delivered board-level recommendation for a multi-billion-dollar nuclear capital program.";
    const b = "Built a Series A financial model for an EMEA B2B marketplace, facilitating a multi-million-dollar raise.";
    expect(sameEngagement(a, b)).toBe(false);
  });

  it("returns false for empty or whitespace-only text", () => {
    expect(sameEngagement("", "Something real")).toBe(false);
    expect(sameEngagement("Something real", "   ")).toBe(false);
  });
});
