// E7: the resume STRUCTURE in all six modes, with real models, on one saved
// application:
//   npm run verify:structure -- <userEmail> <applicationSlug>
//
// For each mode: generate (real models), export for real (DOCX -> LibreOffice
// PDF -> pdf-parse, measure-and-fill, every gate), then check the final DOCX
// paragraphs against Part B (lib/resume-structure-check.ts) and the PDF's
// headings, line by line and in order. One line per mode:
//   <mode>  headings <order>  pages <n>  PASS | FAIL <reasons>
// Exit code 1 on any FAIL. Model spend for the whole run is capped at $0.50
// (VERIFY_SPEND_CAP_USD to change it); once reached, the remaining modes FAIL
// with that reason. Read-only: nothing is saved, no file is written.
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

installFetchDiagnostics("server");

const MODES: ResumeArchetype[] = ["consulting", "vc_investing", "finance_ib", "product", "ai_ml_engineering", "general"];
const SPEND_CAP_USD = Number(process.env.VERIFY_SPEND_CAP_USD ?? 0.5);
const SHORT: Record<string, string> = {
  PROFILE: "PROFILE", EXPERIENCE: "EXPERIENCE", "INDEPENDENT BUILDS": "BUILDS", "SECTOR EXPERIENCE": "SECTORS",
  "SKILLS AND CERTIFICATIONS": "SKILLS+CERTS", "EDUCATION AND PUBLICATIONS": "EDUCATION+PUBS",
};

async function main(): Promise<void> {
  const [userEmail, slug] = process.argv.slice(2);
  if (!userEmail || !slug) {
    console.error("Usage: npm run verify:structure -- <userEmail> <applicationSlug>");
    process.exit(1);
  }
  const profile = profileRepo.get(userEmail);
  const app = applicationRepo.get(userEmail, slug);
  if (!profile || !app) {
    console.error(`Missing ${!profile ? "profile" : `application "${slug}"`} for ${userEmail}.`);
    process.exit(1);
  }
  const model = settingsRepo.getModelSettings(userEmail);
  const providerSettings: ProviderSettings | undefined = model && model.provider !== "together"
    ? { provider: model.provider, model: model.model, apiKey: model.apiKey } : undefined;

  console.log(`Resume structure, all six modes: ${app.company} | ${app.role}   (model spend cap $${SPEND_CAP_USD.toFixed(2)})`);
  console.log(`Expected order: ${RESUME_HEADING_ORDER.join(" > ")}`);
  startRunBudget(SPEND_CAP_USD);
  let failures = 0;

  for (const mode of MODES) {
    const label = mode.padEnd(18);
    try {
      const gen = await generateResumeContent(profile, app, providerSettings, mode);
      const ex = await runResumeExport({ resumeContent: gen.data, archetype: gen.archetype, profile });
      if (!ex.ok) {
        failures++;
        console.log(`${label} headings -  pages ${String(ex.body.pageCount ?? "-")}  FAIL export rejected by the ${String(ex.body.gate)} gate: ${String(ex.body.error).split("\n").slice(0, 3).join(" ")}`);
        continue;
      }
      // Sub-labels exactly where the C5 rule puts them (Global Strategy Consultancy with the current profile).
      const labelled = ex.resumeContent.experience.filter(e => roleSubLabelGroups(e)).map(e => e.company);
      const check = checkResumeStructure(await readDocxParagraphs(ex.docxBuffer), profile, { subLabelCompanies: labelled });
      const pdf = await extractPdfText(ex.pdfBuffer);
      const pdfErrors = assertSectionsInOrder(pdf.text, expectedSectionHeadings(ex.resumeContent));
      const errors = [...check.errors, ...pdfErrors.map(e => `PDF: ${e}`), ...(ex.pageCount > 2 ? [`${ex.pageCount} pages`] : [])];
      const headings = check.headings.map(h => SHORT[h] ?? h).join(">");
      const ok = errors.length === 0;
      if (!ok) failures++;
      console.log(`${label} headings ${headings}  pages ${ex.pageCount}${ex.pageTwoFillPercent !== null ? ` (p2 ${ex.pageTwoFillPercent}%)` : ""}  sub-labels ${labelled.join(", ") || "none"}  ${ok ? "PASS" : `FAIL ${errors.slice(0, 4).join("; ")}`}`);
    } catch (e) {
      failures++;
      console.log(`${label} headings -  pages -  FAIL ${describeFailure(e)}`);
    }
  }

  const budget = endRunBudget();
  console.log(`${MODES.length - failures} of ${MODES.length} modes passed. Model spend $${(budget?.spentUsd ?? 0).toFixed(4)} of $${SPEND_CAP_USD.toFixed(2)}.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => {
  console.error(`verify:structure crashed: ${describeFailure(e)}`);
  process.exit(2);
});
