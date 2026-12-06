// Line estimate for the generated DOCX. The estimate is computed from the
// same render plan every renderer draws (lib/resume-structure.ts), so it
// cannot disagree with what is rendered. Export still measures the real PDF
// and corrects (lib/server/resume-export-pipeline.ts).

import type { ResumeContent } from "./resume-schema";
import { estimateResumeLines, estimatePagesFromLines, LINES_PER_PAGE } from "./resume-structure";

export const DOCX_METRICS = { 2: { linesPerPage: LINES_PER_PAGE } } as const;

/** Estimated body lines (the archetype and page arguments are ignored: one structure, two pages). */
export function estimateDocxLines(content: ResumeContent, _archetype?: unknown, _maxPages?: number): number {
  return estimateResumeLines(content);
}

/** Estimated page count and page-two fill. */
export function estimatePages(totalLines: number, _maxPages?: number): { pages: number; pageTwoFillPercent: number | null } {
  return estimatePagesFromLines(totalLines);
}
