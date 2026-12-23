import "server-only";
// The ONE resume export pipeline, shared by app/api/resume/export/route.ts,
// scripts/verify-resume.ts, scripts/verify-structure.ts and the e2e test:
//   STRUCTURE (any content, a saved draft from an earlier layout included,
//   is put into the one structure from the profile) -> FORMAT GATE ->
//   canonical employer locations -> TOOL PLACEMENT GATE -> MEASURE-AND-FILL
//   on the real PDF (DOCX -> em-dash repair -> LibreOffice PDF -> pdf-parse;
//   the same two-page steps the generator uses) -> CONFIDENTIALITY GATE on the
//   final DOCX text AND the extracted PDF text -> PDF EXTRACTION GATE (page
//   count, page-two fill, the Part B headings in order).
// Any gate failure is a rejected build, never a best-effort file.

import type { ResumeContent } from "../resume-schema";
import type { Profile } from "../profile";
import { runFormatGate, formatGateFailureMessage, FormatGateViolation, OutcomeWarning } from "../resume-format-gate";
import { generateResumeDocxBuffer } from "../resume-docx";
import { runPdfExtractionGate, pdfExtractionFailureMessage, estimatePageTwoFillPercent } from "../resume-pdf-extract-gate";
import { convertDocxToPdf, extractPdfText } from "./resume-pdf-pipeline";
import {
  enforceEmployerLocations, repairEmDashesInDocx, extractDocxText,
  runConfidentialityGate, confidentialityGateFailureMessage, resumeTextAllowed,
} from "../resume-confidentiality";
import { runToolPlacementGate, toolPlacementGateFailureMessage, violatesToolPlacement } from "../resume-tool-placement";
import { measureAndFill, FillStep } from "../resume-measure-fill";
import { restructureContent } from "../resume-structure";
import { RESUME_MAX_PAGES } from "../resume-archetype";
import { CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL, anyRoleUsesSubLabels } from "../resume-sublabels";

export type ExportFailure = { ok: false; status: number; body: Record<string, unknown> };
export type ExportSuccess = {
  ok: true;
  docxBuffer: Buffer;
  pdfBuffer: Buffer;
  pageCount: number;
  pageTwoFillPercent: number | null;
  maxPages: number;
  resumeContent: ResumeContent;
  warnings: FormatGateViolation[];
  outcomeWarnings: OutcomeWarning[];
  fill: { steps: FillStep[]; addedIds: string[]; droppedIds: string[]; underfilledWithReserve: boolean };
  // Set when page two is under half full because no further whole bullet fits: exported anyway, never padded.
  fillWarning: string | null;
  subLabelsRendered: boolean;
};

type Rendered = { docxBuffer: Buffer; pdfBuffer: Buffer; extracted: { text: string; numpages: number; pageTexts: string[] } };

export async function runResumeExport(input: {
  resumeContent: ResumeContent;
  archetype?: string | null;
  maxPages?: number;
  /** When given, the content is first put into the one structure from this profile (old drafts included). */
  profile?: Profile | null;
}): Promise<ExportFailure | ExportSuccess> {
  const archetype = input.archetype ?? undefined;
  const isTextAllowed = (t: string) => resumeTextAllowed(t, archetype);
  const structured = input.profile
    ? restructureContent(input.resumeContent, { profile: input.profile, isTextAllowed, violatesPlacement: (text, company) => violatesToolPlacement(text, company, input.profile?.experience) })
    : input.resumeContent;

  // Only a HARD failure blocks export: warnings travel with a successful one.
  const formatGate = runFormatGate(structured);
  if (formatGate.blocked) {
    return { ok: false, status: 422, body: { error: formatGateFailureMessage(formatGate), gate: "format", violations: formatGate.hardFailures } };
  }

  // Canonical employer locations override whatever the content says (the role line only; bullet text is untouched).
  const located: ResumeContent = { ...structured, experience: enforceEmployerLocations(structured.experience) };

  // A named build under the wrong employer is a fabrication risk.
  const toolGate = runToolPlacementGate(located);
  if (!toolGate.ok) {
    return { ok: false, status: 422, body: { error: toolPlacementGateFailureMessage(toolGate), gate: "tool_placement", violations: toolGate.violations } };
  }

  // Render + measure, keeping the last render so the final one isn't redone.
  let last: { key: string; rendered: Rendered } | null = null;
  const render = async (content: ResumeContent): Promise<Rendered> => {
    const key = JSON.stringify([content.experience, content.projects, content.sectors, content.skills, content.summary]);
    if (last?.key === key) return last.rendered;
    const raw = await generateResumeDocxBuffer(content);
    // Em-dash REPAIR sweep on the packed XML before anything reads it.
    const docxBuffer = await repairEmDashesInDocx(raw);
    const pdfBuffer = await convertDocxToPdf(docxBuffer);
    const extracted = await extractPdfText(pdfBuffer);
    last = { key, rendered: { docxBuffer, pdfBuffer, extracted } };
    return last.rendered;
  };
  const fill = await measureAndFill(located, archetype, RESUME_MAX_PAGES, async content => {
    const { extracted } = await render(content);
    return { pageCount: extracted.numpages, pageTwoFillPercent: extracted.numpages === 2 ? estimatePageTwoFillPercent(extracted.pageTexts) : null };
  });
  const finalContent = fill.content;
  const { docxBuffer, pdfBuffer, extracted } = await render(finalContent);

  // CONFIDENTIALITY GATE, pass 1: the final .docx text.
  const docxText = await extractDocxText(docxBuffer);
  const docxGate = runConfidentialityGate(docxText, undefined, archetype);
  if (!docxGate.ok) {
    return { ok: false, status: 422, body: { error: confidentialityGateFailureMessage(docxGate), gate: "confidentiality", violations: docxGate.blockedTerms } };
  }
  // CONFIDENTIALITY GATE, pass 2: what a reader actually receives.
  const pdfGate = runConfidentialityGate(extracted.text, undefined, archetype);
  if (!pdfGate.ok) {
    return { ok: false, status: 422, body: { error: confidentialityGateFailureMessage(pdfGate), gate: "confidentiality", violations: pdfGate.blockedTerms } };
  }

  const extraction = runPdfExtractionGate(extracted, finalContent, archetype, RESUME_MAX_PAGES, {
    allowUnderfilledPageTwo: fill.underfilledWithReserve,
  });
  if (!extraction.ok) {
    return {
      ok: false, status: 422,
      body: {
        error: pdfExtractionFailureMessage(extraction), gate: "pdf_extraction",
        pageCount: extraction.pageCount, pageTwoFillPercent: extraction.pageTwoFillPercent, violations: extraction.errors, fillSteps: fill.steps,
      },
    };
  }

  const finalFormat = runFormatGate(finalContent);
  return {
    ok: true, docxBuffer, pdfBuffer,
    pageCount: extraction.pageCount, pageTwoFillPercent: extraction.pageTwoFillPercent, maxPages: RESUME_MAX_PAGES,
    resumeContent: finalContent,
    warnings: finalFormat.warnings, outcomeWarnings: finalFormat.outcomeWarnings,
    fill: { steps: fill.steps, addedIds: fill.addedIds, droppedIds: fill.droppedIds, underfilledWithReserve: fill.underfilledWithReserve },
    fillWarning: fill.warning,
    subLabelsRendered: anyRoleUsesSubLabels(finalContent.experience) && docxText.includes(CONSULTING_ENGAGEMENTS_LABEL) && docxText.includes(AI_BUILDS_LABEL),
  };
}
