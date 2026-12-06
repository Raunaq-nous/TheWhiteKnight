// MEASURE-AND-FILL against the real PDF. Export renders the DOCX, converts it
// to PDF and measures pages; this loop applies the SAME two-page rules the
// generator uses (lib/resume-structure.ts), one step per render:
//   - over two pages: builds down to 3, sectors down to the 3 most relevant,
//     skill items down to 8 per line, then the lowest-relevance bullets above
//     each floor. Never a section, never below a floor, never a cut bullet.
//   - page two under half full: the next most relevant whole reserve bullet;
//     if that spills onto a third page it is taken back out.

import type { ResumeContent } from "./resume-schema";
import { reduceOneStep, addNextFromReserve, LINES_PER_PAGE } from "./resume-structure";
import { PAGE_TWO_MIN_FILL_PERCENT } from "./resume-pdf-extract-gate";

export type Measurement = { pageCount: number; pageTwoFillPercent: number | null };
export type MeasureFn = (content: ResumeContent, maxPages: number) => Promise<Measurement>;

export type FillStep = {
  iteration: number;
  pageCount: number;
  pageTwoFillPercent: number | null;
  action: "ok" | "added" | "reduced" | "removed-last-addition" | "iterations-exhausted" | "content-exhausted" | "cannot-reduce";
  ids: string[];
  detail?: string;
};

export type MeasureFillResult = {
  content: ResumeContent;
  maxPages: number;
  measurement: Measurement;
  steps: FillStep[];
  addedIds: string[];
  droppedIds: string[];
  // True when the final PDF still has page two under half full (no whole
  // bullet left that fits): export proceeds and `warning` says why.
  underfilledWithReserve: boolean;
  warning: string | null;
};

export const MAX_FILL_ITERATIONS = 14;
export const MEASURE_FILL_LINES_PER_PAGE = LINES_PER_PAGE;

export const UNDERFILL_WARNING =
  "Page two is under half full: no further whole bullet from the profile fits, so the resume was exported without padding.";

export async function measureAndFill(
  start: ResumeContent,
  _archetype: unknown,
  _maxPages: number,
  measure: MeasureFn,
  maxIterations: number = MAX_FILL_ITERATIONS,
): Promise<MeasureFillResult> {
  const maxPages = 2;
  let content = start;
  const steps: FillStep[] = [];
  const addedIds: string[] = [];
  const droppedIds: string[] = [];
  const triedAdd = new Set<string>();
  let m: Measurement = { pageCount: 0, pageTwoFillPercent: null };
  let lastAdded: { before: ResumeContent; id: string } | null = null;

  for (let i = 1; i <= maxIterations; i++) {
    m = await measure(content, maxPages);
    const overflow = m.pageCount > maxPages;
    const underfilled = m.pageCount === 2 && m.pageTwoFillPercent !== null && m.pageTwoFillPercent < PAGE_TWO_MIN_FILL_PERCENT;
    if (!overflow && !underfilled) { steps.push({ iteration: i, ...m, action: "ok", ids: [] }); break; }

    if (overflow) {
      // An addition that spilled onto page three comes straight back out.
      if (lastAdded) {
        content = lastAdded.before;
        addedIds.splice(addedIds.indexOf(lastAdded.id), 1);
        steps.push({ iteration: i, ...m, action: "removed-last-addition", ids: [lastAdded.id] });
        lastAdded = null;
        continue;
      }
      const r = reduceOneStep(content);
      if (!r) { steps.push({ iteration: i, ...m, action: "cannot-reduce", ids: [], detail: "floors and sections alone exceed two pages" }); break; }
      content = r.content;
      const id = r.step.step === "bullet" ? (r.step.detail.match(/bullet (\S+)/)?.[1] ?? "") : "";
      if (id) droppedIds.push(id);
      steps.push({ iteration: i, ...m, action: "reduced", ids: id ? [id] : [], detail: r.step.detail });
      continue;
    }

    // Page two under half full: the next most relevant whole bullet.
    if (i === maxIterations) { steps.push({ iteration: i, ...m, action: "iterations-exhausted", ids: [] }); break; }
    const r = addNextFromReserve(content, new Set([...triedAdd, ...droppedIds]));
    if (!r) { steps.push({ iteration: i, ...m, action: "content-exhausted", ids: [] }); break; }
    triedAdd.add(r.id);
    lastAdded = { before: content, id: r.id };
    content = r.content;
    addedIds.push(r.id);
    steps.push({ iteration: i, ...m, action: "added", ids: [r.id] });
  }

  const stillUnderfilled = m.pageCount === 2 && m.pageTwoFillPercent !== null && m.pageTwoFillPercent < PAGE_TWO_MIN_FILL_PERCENT;
  return {
    content, maxPages, measurement: m, steps, addedIds, droppedIds,
    underfilledWithReserve: stillUnderfilled,
    warning: stillUnderfilled ? UNDERFILL_WARNING : null,
  };
}
