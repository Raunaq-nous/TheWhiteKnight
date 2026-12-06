// DOCX-first resume renderer — replaces the HTML/browser-print-CSS
// pipeline (six iterations of trying to force a browser to fit one page
// were the actual problem, not a font-size or margin tweak away from
// working). The .docx IS the source of truth; the PDF is a direct
// LibreOffice conversion of it (see lib/server/resume-pdf-pipeline.ts), so
// the two can never drift apart the way an HTML preview and a printed
// page did.
//
// Split into two layers on purpose:
//   1. buildDocxPlan() — a PURE function from ResumeContent -> a flat list
//      of typed, order-preserving render instructions. No docx library
//      types touch this layer, so it's fully unit-testable without ever
//      constructing a real .docx.
//   2. renderDocxPlan()/generateResumeDocxBuffer() — thin glue that turns
//      the plan into an actual `docx` Document and packs it to a buffer.
//      Not meaningfully unit-testable beyond "it doesn't throw and
//      produces a real .docx" — the FORMAT GATE (lib/resume-format-gate.ts)
//      is what actually guarantees the content is safe to render.
//
// Typography is one of TWO fixed formats from docs/MASTER-PROFILE-SPEC.md
// Part 9 — "two-page senior consulting" or "one-page dense" — selected by
// the resolved page ceiling (see resolveConfiguredMaxPages in
// lib/resume-archetype.ts). There is no dynamic font-scaling step: content
// that can't fit at the selected format's numbers is a content-budget
// problem (lib/resume-budget.ts) or a page-ceiling problem, never fixed by
// inventing a third, smaller format.

import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, LineRuleType, Packer, Paragraph, TabStopType, TextRun,
} from "docx";
import type { ResumeContent } from "./resume-schema";
import { buildResumePlan, type ResumePlanNode } from "./resume-structure";
import { computeBoldSpans, splitTextByBoldSpans } from "./resume-bolding";

const FONT = "Calibri";

// Letter page width in twips (8.5in * 1440 twips/in) — used to derive each
// format's right tab-stop position from its own margins.
// A4: 210 x 297 mm.
export const A4_PAGE_TWIPS = { width: 11906, height: 16838 } as const;
const PAGE_WIDTH_TWIPS = A4_PAGE_TWIPS.width;

export type DocxFormat = {
  bodySize: number;
  smallSize: number; // secondary text — the role/degree line, the contact line
  companyHeaderSize: number;
  sectionHeaderSize: number;
  subLabelSize: number;
  nameSize: number;
  marginTwips: { top: number; right: number; bottom: number; left: number };
  sectionSpacingBefore: number;
  sectionSpacingAfter: number;
  companySpacingBefore: number;
  companySpacingAfter: number;
  subLabelSpacingBefore: number;
  subLabelSpacingAfter: number;
  bulletSpacingAfter: number;
  bulletLineSpacing: number;
  bulletIndentLeft: number;
  bulletIndentHanging: number;
  sectionBorder: { style: typeof BorderStyle.SINGLE; size: number; color: string; space: number };
  companyBorder: { style: typeof BorderStyle.DOTTED; size: number; color: string; space: number };
  linkColor: string;
  dateColor: string;
  subLabelColor: string;
};

// TWO-PAGE SENIOR CONSULTING FORMAT — docs/MASTER-PROFILE-SPEC.md Part 9,
// exact values, no rounding/approximation.
export const TWO_PAGE_SENIOR_CONSULTING_FORMAT: DocxFormat = {
  bodySize: 18, // 9pt
  smallSize: 17,
  companyHeaderSize: 21,
  sectionHeaderSize: 22,
  subLabelSize: 16,
  nameSize: 34,
  marginTwips: { top: 620, right: 800, bottom: 620, left: 800 },
  sectionSpacingBefore: 70,
  sectionSpacingAfter: 16,
  companySpacingBefore: 44,
  companySpacingAfter: 8,
  subLabelSpacingBefore: 12,
  subLabelSpacingAfter: 6,
  bulletSpacingAfter: 12,
  bulletLineSpacing: 250,
  bulletIndentLeft: 220,
  bulletIndentHanging: 140,
  sectionBorder: { style: BorderStyle.SINGLE, size: 6, color: "111111", space: 2 },
  companyBorder: { style: BorderStyle.DOTTED, size: 4, color: "999999", space: 6 },
  linkColor: "1155CC",
  dateColor: "555555",
  subLabelColor: "666666",
};

// ONE-PAGE DENSE FORMAT — spec Part 9 gives only the numbers that most
// affect page-fit (body/company-header/section-header sizes, margins,
// bullet spacing/line height); everything else (name size, sub-label
// size/spacing/color, section/company spacing-before, borders, link/date
// colors, bullet indent) is unchanged from the two-page reference format —
// same visual language, denser numbers, not a different design.
export const ONE_PAGE_DENSE_FORMAT: DocxFormat = {
  ...TWO_PAGE_SENIOR_CONSULTING_FORMAT,
  bodySize: 16, // 8pt
  companyHeaderSize: 19,
  sectionHeaderSize: 18,
  marginTwips: { top: 340, right: 580, bottom: 340, left: 580 },
  bulletSpacingAfter: 8,
  bulletLineSpacing: 200,
};

/** Every resume uses the two-page format (the dense one-page format is kept only for reference). */
export function selectDocxFormat(_maxPages?: number): DocxFormat {
  return TWO_PAGE_SENIOR_CONSULTING_FORMAT;
}

function rightTabPosition(format: DocxFormat): number {
  return PAGE_WIDTH_TWIPS - format.marginTwips.left - format.marginTwips.right;
}

// Sub-labels and headings come from lib/resume-structure.ts and
// lib/resume-sublabels.ts, shared with the preview.
export { CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL, resolveExperienceBulletLabel } from "./resume-sublabels";

export type DocxPlanNode = ResumePlanNode;

/** The render plan: the one structure (lib/resume-structure.ts). */
export function buildDocxPlan(content: ResumeContent): DocxPlanNode[] {
  return buildResumePlan(content);
}

function docxParagraphsForNode(node: DocxPlanNode, format: DocxFormat): Paragraph[] {
  const tightLine = { line: format.bulletLineSpacing, lineRule: LineRuleType.AUTO } as const;
  const run = (text: string, o: { bold?: boolean; italics?: boolean; size?: number; color?: string } = {}) =>
    new TextRun({ text, font: FONT, size: o.size ?? format.bodySize, bold: o.bold, italics: o.italics, color: o.color });

  switch (node.kind) {
    case "header": {
      const name = new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [run(node.name.toUpperCase(), { bold: true, size: format.nameSize })],
        spacing: { after: 30, ...tightLine },
      });
      const contact = new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [run(node.contactLine, { size: format.smallSize })],
        spacing: { after: node.links.length ? 20 : 100, ...tightLine },
      });
      if (!node.links.length) return [name, contact];
      const linkChildren: (TextRun | ExternalHyperlink)[] = [];
      node.links.forEach((l, i) => {
        if (i > 0) linkChildren.push(run("  |  ", { size: format.smallSize }));
        linkChildren.push(new ExternalHyperlink({
          link: l.url,
          children: [new TextRun({ text: l.label, font: FONT, size: format.smallSize, color: format.linkColor, underline: {}, bold: !!l.emphasis })],
        }));
      });
      return [name, contact, new Paragraph({ alignment: AlignmentType.CENTER, children: linkChildren, spacing: { after: 100, ...tightLine } })];
    }
    case "heading":
      return [new Paragraph({
        children: [run(node.text, { bold: true, size: format.sectionHeaderSize })],
        border: { bottom: format.sectionBorder },
        spacing: { before: format.sectionSpacingBefore, after: format.sectionSpacingAfter, ...tightLine },
      })];
    case "paragraph":
      return [new Paragraph({ children: [run(node.text)], spacing: { after: 40, ...tightLine } })];
    case "roleLine": {
      // "Company | Title": the company bold, the title as written.
      const [first, ...restParts] = node.left.split(" | ");
      const left = restParts.length
        ? [run(first, { bold: true, size: format.companyHeaderSize }), run(` | ${restParts.join(" | ")}`, { size: format.companyHeaderSize })]
        : [run(first, { bold: true, size: format.companyHeaderSize })];
      return [new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: rightTabPosition(format) }],
        border: { top: format.companyBorder },
        children: [...left, run("\t", { size: format.companyHeaderSize }), run(node.right, { size: format.smallSize, color: format.dateColor })],
        spacing: { before: format.companySpacingBefore, after: format.companySpacingAfter, ...tightLine },
      })];
    }
    case "subLabel":
      return [new Paragraph({
        children: [run(node.text, { bold: true, size: format.subLabelSize, color: format.subLabelColor })],
        spacing: { before: format.subLabelSpacingBefore, after: format.subLabelSpacingAfter, ...tightLine },
      })];
    case "bullet": {
      // A build: its name bold. An experience bullet: approved selective
      // bolding (lib/resume-bolding.ts), offsets only, never a text edit, so
      // the runs concatenate back to the exact profile text.
      const children = node.boldPrefix && node.text.startsWith(node.boldPrefix)
        ? [run(node.boldPrefix, { bold: true }), run(node.text.slice(node.boldPrefix.length))]
        : splitTextByBoldSpans(node.text, computeBoldSpans(node.text)).map(seg => run(seg.text, { bold: seg.bold }));
      return [new Paragraph({
        children,
        bullet: { level: 0 },
        indent: { left: format.bulletIndentLeft, hanging: format.bulletIndentHanging },
        spacing: { after: format.bulletSpacingAfter, ...tightLine },
      })];
    }
    case "line":
      return [new Paragraph({
        children: node.label ? [run(`${node.label}: `, { bold: true }), run(node.text)] : [run(node.text)],
        spacing: { after: 24, ...tightLine },
      })];
  }
}

export function renderDocxPlan(plan: DocxPlanNode[], format: DocxFormat): Document {
  return new Document({
    sections: [{
      properties: { page: { size: { width: A4_PAGE_TWIPS.width, height: A4_PAGE_TWIPS.height }, margin: format.marginTwips } },
      children: plan.flatMap(node => docxParagraphsForNode(node, format)),
    }],
    styles: { default: { document: { run: { font: FONT, size: format.bodySize } } } },
  });
}

/** The DOCX for any content, in the one structure, A4, two-page format. */
export async function generateResumeDocxBuffer(content: ResumeContent, _archetype?: unknown, _maxPages?: number): Promise<Buffer> {
  return Packer.toBuffer(renderDocxPlan(buildDocxPlan(content), selectDocxFormat()));
}
