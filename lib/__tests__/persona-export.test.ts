import { describe, it, expect } from "vitest";
import { assembleResume, layoutFor, headingsFor } from "../resume-structure";
import { student, designer } from "./people-personas";

// RESUME_LIVE_EXPORT=1 npx vitest run lib/__tests__/persona-export.test.ts
// Real LibreOffice exports for people other than the owner: page count and
// the confidentiality gate on the DOCX and PDF text (the pipeline's own gates).
describe.runIf(process.env.RESUME_LIVE_EXPORT === "1")("real export for an invited person (LibreOffice)", () => {
  for (const [name, p, archetype] of [["student", student(), "ai_ml_engineering"], ["designer", designer(), "design"]] as const) {
    it(`${name}: exports with their own headings, and nothing of the owner's`, { timeout: 120_000 }, async () => {
      const { runResumeExport } = await import("../server/resume-export-pipeline");
      const summary = name === "student" ? "Computer science student who builds and runs working software. Has taught data structures and shipped tools in Go and Rust. Built a live campus bus map that other students rely on." : "Head of design with 10 years of experience across startups and studios. Leads brand, packaging and campaigns from idea to launch. Has directed identity work for food and fashion startups.";
      const { content } = assembleResume({ profile: p, summary });
      const ex = await runResumeExport({ resumeContent: content, archetype, maxPages: 2, profile: p } as never);
      if (!ex.ok) throw new Error(`export rejected: ${JSON.stringify(ex.body)}`);
      expect(ex.pageCount).toBeLessThanOrEqual(2);
      const text = (await (await import("node:module")).createRequire(import.meta.url)("pdf-parse")(ex.pdfBuffer)).text as string;
      const h = headingsFor(layoutFor(p));
      expect(text).toContain(h.builds); expect(text.indexOf(name === "student" ? h.education : h.experience)).toBeLessThan(text.indexOf(h.builds));
      expect(text).not.toMatch(/INDEPENDENT BUILDS|CONSULTING ENGAGEMENTS|7\+|10\+/);
      if (process.env.RESUME_LIVE_EXPORT_DIR) (await import("node:fs")).writeFileSync(`${process.env.RESUME_LIVE_EXPORT_DIR}/${name}.pdf`, ex.pdfBuffer);
    });
  }
});
