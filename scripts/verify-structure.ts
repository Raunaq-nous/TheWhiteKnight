// The resume STRUCTURE with real models, read-only:
//   npm run verify:structure -- <userEmail>              (no slug)
//   npm run verify:structure -- <userEmail> <slug>
//
// No slug: the 3 most recently added applications, each in its detected
// mode, plus all six modes for the most recent one. With a slug: all six
// modes for that application.
//
// Each run: generate (real models), export for real (DOCX -> LibreOffice PDF
// -> pdf-parse, measure-and-fill, every gate), then check the final DOCX
// against Part B (lib/resume-structure-check.ts) and the PDF's headings line
// by line. Printed per run: heading order, page count, role lines (company |
// title | dates), build names, cross-section duplicates, the confidentiality
// result, and PASS or FAIL with the reasons. Exit code 1 on any FAIL.
// Model spend for the whole run is capped at $0.50 (VERIFY_SPEND_CAP_USD);
// once reached, the remaining runs FAIL with that reason. Nothing is saved.
import "../lib/server/gateway-store";
import { installFetchDiagnostics } from "../lib/net-error";
import { startRunBudget, endRunBudget } from "../lib/ai-gateway";
import { profileRepo, applicationRepo, settingsRepo } from "../lib/server/repositories";
import { generateResumeContent } from "../lib/server/services/resume-generation-service";
import { runResumeExport } from "../lib/server/resume-export-pipeline";
import { readDocxParagraphs, checkResumeStructure } from "../lib/resume-structure-check";
import { assertSectionsInOrder, expectedSectionHeadings } from "../lib/resume-pdf-extract-gate";
import { extractPdfText } from "../lib/server/resume-pdf-pipeline";
import { roleSubLabelGroups } from "../lib/resume-sublabels";
import { RESUME_HEADING_ORDER } from "../lib/resume-structure";
import { describeFailure } from "../lib/e2e";
import type { ResumeArchetype } from "../lib/resume-archetype";
import type { ProviderSettings } from "../lib/ai-client";
import type { Profile } from "../lib/profile";
import type { Application } from "../lib/store";

installFetchDiagnostics("server");

const MODES: ResumeArchetype[] = ["consulting", "vc_investing", "finance_ib", "product", "ai_ml_engineering", "general"];
const SPEND_CAP_USD = Number(process.env.VERIFY_SPEND_CAP_USD ?? 0.5);
const SHORT: Record<string, string> = {
  PROFILE: "PROFILE", EXPERIENCE: "EXPERIENCE", "INDEPENDENT BUILDS": "BUILDS", "SECTOR EXPERIENCE": "SECTORS",
  "SKILLS AND CERTIFICATIONS": "SKILLS+CERTS", "EDUCATION AND PUBLICATIONS": "EDUCATION+PUBS",
};

/** The most recently added applications first (createdAt, else capturedAt). */
export function mostRecent(apps: Application[], n: number): Application[] {
  const at = (a: Application) => Date.parse(a.createdAt || a.capturedAt || "") || 0;
  return [...apps].sort((a, b) => at(b) - at(a)).slice(0, n);
}

export async function runOne(profile: Profile, app: Application, mode: ResumeArchetype | undefined, providerSettings: ProviderSettings | undefined): Promise<boolean> {
  const title = `${app.slug} | ${mode ?? "detected mode"}`;
  console.log(`\n--- ${title}`);
  try {
    const gen = await generateResumeContent(profile, app, providerSettings, mode);
    if (!mode) console.log(`  mode: ${gen.archetype} (${gen.archetypeBasis}: ${gen.archetypeNote})`);
    console.log(`  years: ${gen.yearsClaim.years} (${gen.yearsClaim.reason})`);
    const ex = await runResumeExport({ resumeContent: gen.data, archetype: gen.archetype, profile });
    console.log(`  confidentiality: ${gen.confidentiality.status}; ${gen.confidentiality.excluded.length} profile item(s) left out for a forbidden term; ${gen.confidentiality.emDashRepairs.length} em dash repair(s)`);
    for (const x of gen.confidentiality.excluded.slice(0, 6)) console.log(`    left out ${x.where}: ${x.label}${x.substitute !== null ? ` (substitute "${x.substitute}")` : " (no substitute)"}`);
    if (!ex.ok) {
      console.log(`  pages: ${String(ex.body.pageCount ?? "-")}`);
      console.log(`  FAIL export rejected by the ${String(ex.body.gate)} gate: ${String(ex.body.error).split("\n").slice(0, 4).join(" ")}`);
      return false;
    }
    const labelled = ex.resumeContent.experience.filter(e => roleSubLabelGroups(e)).map(e => e.company);
    const check = checkResumeStructure(await readDocxParagraphs(ex.docxBuffer), profile, { subLabelCompanies: labelled, rolesNotRendered: ex.resumeContent.rolesNotRendered ?? undefined });
    const pdf = await extractPdfText(ex.pdfBuffer);
    const pdfErrors = assertSectionsInOrder(pdf.text, expectedSectionHeadings(ex.resumeContent));
    const errors = [
      ...check.errors,
      ...pdfErrors.map(e => `PDF: ${e}`),
      ...(ex.pageCount > 2 ? [`${ex.pageCount} pages`] : []),
      ...(gen.confidentiality.blocking.length ? [`confidentiality ${gen.confidentiality.status}`] : []),
    ];
    console.log(`  headings: ${check.headings.map(h => SHORT[h] ?? h).join(" > ")}`);
    console.log(`  pages: ${ex.pageCount}${ex.pageTwoFillPercent !== null ? ` (page two ${ex.pageTwoFillPercent}% full)` : ""}${ex.fillWarning ? `; ${ex.fillWarning}` : ""}`);
    console.log(`  role lines (${check.roleLines.length}):`);
    for (const [k, l] of check.roleLines.entries()) {
      const [left, right] = l.split("\t");
      console.log(`    ${left} | ${right ?? ""}  (${check.bulletsPerRole[k]?.bullets ?? "?"} bullets)`);
    }
    for (const r of ex.resumeContent.rolesNotRendered ?? []) console.log(`    not rendered: ${r.company} | ${r.role} (${r.reason})`);
    console.log(`  sub-labels: ${labelled.join(", ") || "none"}`);
    console.log(`  builds (${check.builds}): ${check.buildNames.join("; ") || "none"}`);
    console.log(`  duplicates (within and across sections): ${check.duplicates.length ? check.duplicates.join("; ") : "none"}`);
    // Data warnings: profile data to fix (e.g. fewer than 3 confirmed side builds); never a structure FAIL.
    console.log(`  data warnings: ${check.warnings.length ? check.warnings.join("; ") : "none"}`);
    console.log(`  ${errors.length ? `FAIL ${errors.slice(0, 6).join("; ")}` : "PASS"}`);
    return errors.length === 0;
  } catch (e) {
    console.log(`  FAIL ${describeFailure(e)}`);
    return false;
  }
}

async function main(): Promise<void> {
  const [userEmail, slug] = process.argv.slice(2);
  if (!userEmail) {
    console.error("Usage: npm run verify:structure -- <userEmail> [applicationSlug]");
    process.exit(1);
  }
  const profile = profileRepo.get(userEmail);
  if (!profile) { console.error(`No profile for ${userEmail}.`); process.exit(1); }
  const model = settingsRepo.getModelSettings(userEmail);
  const providerSettings: ProviderSettings | undefined = model && model.provider !== "together"
    ? { provider: model.provider, model: model.model, apiKey: model.apiKey } : undefined;

  const runs: { app: Application; mode: ResumeArchetype | undefined }[] = [];
  if (slug) {
    const app = applicationRepo.get(userEmail, slug);
    if (!app) { console.error(`No application "${slug}" for ${userEmail}.`); process.exit(1); }
    for (const mode of MODES) runs.push({ app, mode });
  } else {
    const recent = mostRecent(applicationRepo.list(userEmail), 3);
    if (!recent.length) { console.error(`No applications for ${userEmail}.`); process.exit(1); }
    for (const app of recent) runs.push({ app, mode: undefined });
    for (const mode of MODES) runs.push({ app: recent[0], mode });
    console.log(`No slug given: the ${recent.length} most recent application(s) in their detected mode, then all six modes for ${recent[0].slug}.`);
    for (const a of recent) console.log(`  ${a.slug}: ${a.company} | ${a.role}`);
  }

  console.log(`Expected order: ${RESUME_HEADING_ORDER.join(" > ")}   (model spend cap $${SPEND_CAP_USD.toFixed(2)})`);
  startRunBudget(SPEND_CAP_USD);
  const results: { title: string; ok: boolean }[] = [];
  for (const r of runs) results.push({ title: `${r.app.slug} | ${r.mode ?? "detected"}`, ok: await runOne(profile, r.app, r.mode, providerSettings) });

  const budget = endRunBudget();
  console.log(`\nSummary:`);
  for (const r of results) console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.title}`);
  const failed = results.filter(r => !r.ok).length;
  console.log(`${results.length - failed} of ${results.length} runs passed. Model spend $${(budget?.spentUsd ?? 0).toFixed(4)} of $${SPEND_CAP_USD.toFixed(2)}.`);
  process.exit(failed === 0 ? 0 : 1);
}

// Run only as a script (the test imports runOne and mostRecent).
if (/verify-structure\.ts$/.test(process.argv[1] ?? "")) {
  main().catch(e => {
    console.error(`verify:structure crashed: ${describeFailure(e)}`);
    process.exit(2);
  });
}
