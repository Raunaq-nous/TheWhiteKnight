// PDF EXTRACTION GATE — the second, independent check in the DOCX-first
// pipeline (see lib/resume-format-gate.ts for the first). After the DOCX
// is converted to a real PDF, this extracts its text back out and asserts
// it actually reads back as a resume: selectable text, every Part B heading
// the content has data for, each on its own line and IN ORDER
// (lib/resume-structure.ts), and at most two pages in every mode (never 3+,
// ever). Failing this is a FAILED BUILD, not a warning; nothing gets handed
// back to the user.
//
// Page count is no longer "exactly 1" — research basis: two-page resumes
// get 2.3x more callbacks for 10+ years of experience (ResumeGo, 7,712
// resumes), 68.6% of recruiters prefer two pages, and no major ATS
// (Workday, Greenhouse, Lever, iCIMS, Taleo) parses or penalizes page
// count. What actually matters at 2 pages is that the second page isn't a
// near-empty trailing page (a real quality failure, distinct from page
// count itself) — see PAGE_TWO_MIN_FILL_PERCENT below.
//
// "we already have /api/extract-resume" for extraction, but that endpoint
// is vision/OCR — built for a photo of a resume a user uploads, where no
// text layer exists to read directly. This PDF is a direct LibreOffice
// export of our own DOCX: it has a REAL, embedded text layer, so the
// correct tool is a text-layer PDF parser, not OCR. This repo already
// depends on pdf-parse for exactly this (see app/api/extract-pdf/route.ts)
// — reusing it here is also a stronger test of "is the text selectable"
// than OCR would be: pdf-parse only succeeds at all if a genuine text
// layer exists, whereas OCR would happily "succeed" on a scanned image
// that has no selectable text at all, which is precisely the failure mode
// this gate exists to catch.

import type { ResumeContent } from "./resume-schema";
import { sectionsToRender, headingsFor } from "./resume-structure";

export type PdfExtractionResult = {
  ok: boolean;
  pageCount: number;
  errors: string[];
  text: string;
  // Only set when pageCount === 2 — how full the second page is, as a 0-100
  // estimate (see estimatePageTwoFillPercent below). null when there's
  // only one page (nothing to measure) or per-page text wasn't available.
  pageTwoFillPercent: number | null;
};

// A nearly-empty trailing second page is the actual quality failure this
// gate cares about at 2 pages — not the page count itself. Below this
// threshold, page two reads as padding unless measure-and-fill ran out of
// whole bullets to add (then it is a warning, never a block).
export const PAGE_TWO_MIN_FILL_PERCENT = 50;

/** The headings this exact resume must show, in order: the Part B headings of every section with data (lib/resume-structure.ts). */
export function expectedSectionHeadings(content: ResumeContent, _archetype?: unknown): string[] {
  return sectionsToRender(content).map(k => headingsFor(content.layout)[k]);
}

/**
 * Pure check: does `text` show every heading in `expectedHeadings` as a line
 * of its own, each AFTER the previous one? Case-insensitive, whitespace-
 * trimmed. Whole lines, so "years of experience" in the profile paragraph or
 * "SECTOR EXPERIENCE" can never stand in for the EXPERIENCE heading.
 */
export function assertSectionsInOrder(text: string, expectedHeadings: string[]): string[] {
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim().toUpperCase());
  let cursor = 0;
  for (const heading of expectedHeadings) {
    const needle = heading.toUpperCase();
    const idx = lines.indexOf(needle, cursor);
    if (idx !== -1) {
      cursor = idx + 1;
      continue;
    }
    // Not found from the cursor onward: "genuinely missing" vs "present, but earlier than a section that should precede it".
    if (lines.indexOf(needle) !== -1) {
      errors.push(`Section "${heading}" appears out of order (found before a section that should precede it).`);
    } else {
      errors.push(`Expected section "${heading}" not found in the extracted PDF text at all.`);
    }
  }
  return errors;
}

/**
 * Estimates how full page two is, as a 0-100 percentage, from per-page
 * extracted text (pageTexts[0] = page one, pageTexts[1] = page two).
 * Heuristic: page one is assumed close to full once content has spilled
 * onto a second page at all, so page two's fill is its text length as a
 * fraction of page one's. Returns null when per-page text isn't available
 * (e.g. an older pdf-parse call site that only captured the concatenated
 * text) — callers treat null as "can't verify, don't hard-fail on it."
 */
export function estimatePageTwoFillPercent(pageTexts: string[] | undefined): number | null {
  if (!pageTexts || pageTexts.length < 2) return null;
  const pageOneLen = pageTexts[0]?.trim().length ?? 0;
  const pageTwoLen = pageTexts[1]?.trim().length ?? 0;
  if (pageOneLen === 0) return null; // nothing to compare against — can't estimate
  return Math.max(0, Math.min(100, Math.round((pageTwoLen / pageOneLen) * 100)));
}

/**
 * Runs the full gate against a real extracted {text, numpages, pageTexts}
 * pair (from pdf-parse — see lib/server/resume-pdf-pipeline.ts for where
 * that's produced). Split out from the pdf-parse call itself so this stays
 * testable with fake extraction results, no real PDF required.
 *
 * `maxPages` is two for every resume (lib/resume-archetype.ts RESUME_MAX_PAGES).
 */
export function runPdfExtractionGate(
  extracted: { text: string; numpages: number; pageTexts?: string[] },
  content: ResumeContent,
  archetype?: unknown,
  maxPages: number = 2,
  // Set only by measure-and-fill when it ran out of iterations with unused
  // bullets still in reserve: under-fill must never block export while the
  // fill could still have added content. The value is still reported.
  opts: { allowUnderfilledPageTwo?: boolean } = {},
): PdfExtractionResult {
  const errors: string[] = [];
  const text = extracted.text ?? "";
  const pageCount = extracted.numpages;

  if (!text.trim()) {
    errors.push("Extracted PDF text is empty — the text is not selectable (likely rendered as an image or the conversion failed).");
  }

  // Never 3+ pages, full stop, regardless of archetype/maxPages.
  if (pageCount >= 3) {
    errors.push(`PDF is ${pageCount} page(s) — resumes must never run to 3 or more pages.`);
  } else if (pageCount > maxPages) {
    errors.push(`PDF is ${pageCount} page(s), exceeding the ${maxPages}-page limit for this archetype/candidate.`);
  }

  let pageTwoFillPercent: number | null = null;
  if (pageCount === 2) {
    pageTwoFillPercent = estimatePageTwoFillPercent(extracted.pageTexts);
    if (pageTwoFillPercent !== null && pageTwoFillPercent < PAGE_TWO_MIN_FILL_PERCENT && !opts.allowUnderfilledPageTwo) {
      errors.push(
        `Page two is only ~${pageTwoFillPercent}% full (minimum ${PAGE_TWO_MIN_FILL_PERCENT}%) — this content should fit on one page rather than trail onto a nearly-empty second page.`,
      );
    }
  }

  errors.push(...assertSectionsInOrder(text, expectedSectionHeadings(content, archetype)));

  return { ok: errors.length === 0, pageCount, errors, text, pageTwoFillPercent };
}

export function pdfExtractionFailureMessage(result: PdfExtractionResult): string {
  return `PDF EXTRACTION GATE FAILED — build rejected (measured page count: ${result.pageCount}):\n` +
    result.errors.map(e => `- ${e}`).join("\n");
}
