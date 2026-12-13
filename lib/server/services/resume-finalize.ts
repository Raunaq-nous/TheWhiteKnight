import "server-only";
// The post-assembly steps shared by generation and refine: the profile
// paragraph rules (one corrective model retry, then a deterministic repair),
// substitutions on that paragraph only (the one model-authored field), and
// the generation-time confidentiality gate over everything rendered. Skills,
// builds, sectors and education come from the profile in
// lib/resume-structure.ts and are never changed here.

import { chatJSON, type ProviderSettings } from "../../ai-client";
import { summaryRewritePrompt } from "../../prompts";
import { normalizeResumeContent, type ResumeContent } from "../../resume-schema";
import { repairEmDashesInContent } from "../../resume-structure";
import type { Profile } from "../../profile";
import type { Application } from "../../store";
import type { ResumeArchetype } from "../../resume-archetype";
import {
  applyConfidentialitySubstitutionsToResumeContent, runConfidentialityGate, renderedResumeText, repairEmDashesInText, resumeConfidentialityHits, termLabel,
  type ConfidentialityGateResult, type ConfidentialityHit,
} from "../../resume-confidentiality";
import { skillEvidence } from "../../resume-skills";
import { summaryViolations, repairSummary } from "../../resume-summary";
import { listProfileBullets } from "../../profile-bullets";
import { keywordOverlap, tokens } from "../../resume-jd";
import { z } from "zod";

export type SummaryReport = { violations: string[]; retried: boolean; violationsAfterRetry: string[]; repaired: boolean };
export type RequirementCoverage = { requirement: string; bulletId: string | null; company: string | null; text: string | null; via: "model" | "overlap" | null };

export type FinalizeContext = {
  profile: Profile;
  app: Application;
  archetype: ResumeArchetype;
  requirements: string[];
  jdTerms?: Set<string>;
  aiJd?: boolean;
  technicalJd?: boolean;
  providerSettings?: ProviderSettings;
  // Refine passes false: no model retry, deterministic repair only.
  allowSummaryRetry?: boolean;
};

function jdTextOf(app: Application): string {
  return [app.jdRaw ?? "", ...(app.jdParsed?.keyRequirements ?? [])].join("\n");
}

const SummarySchema = z.object({ summary: z.string() });

export async function finalizeResumeContent(content: ResumeContent, ctx: FinalizeContext): Promise<{
  content: ResumeContent; summaryReport: SummaryReport; confidentialityGate: ConfidentialityGateResult;
  confidentialityHits: ConfidentialityHit[]; emDashRepairs: ConfidentialityHit[];
}> {
  let out = applyConfidentialitySubstitutionsToResumeContent(repairEmDashesInContent(normalizeResumeContent(content)), undefined, ctx.archetype);
  // Which profile bullet evidences each listed skill (every listed skill is evidenced in the profile).
  out = { ...out, skillEvidence: skillEvidence(out.skills, listProfileBullets(ctx.profile).map(b => ({ sourceBulletId: b.id, text: b.text }))) };

  // PROFILE PARAGRAPH RULES. Bullets include the reserve: export may add from it.
  const check = {
    bulletTexts: [...out.experience.flatMap(e => e.bullets.map(b => b.text)), ...(out.reserve ?? []).map(r => r.text)],
    jdText: jdTextOf(ctx.app),
    years: ctx.profile.yearsOfExperience,
  };
  const report: SummaryReport = { violations: summaryViolations(out.summary, check), retried: false, violationsAfterRetry: [], repaired: false };
  if (report.violations.length && ctx.allowSummaryRetry !== false) {
    report.retried = true;
    try {
      const current = out.experience[0];
      const data = await chatJSON<z.infer<typeof SummarySchema>>(
        [{ role: "user", content: summaryRewritePrompt({
          summary: out.summary, violations: report.violations, role: ctx.app.role, company: ctx.app.company,
          yearsClaim: ctx.profile.yearsOfExperience ?? "", currentPosition: current ? `${current.role} at ${current.company}` : "",
          requirements: ctx.requirements,
        }) }],
        // The paragraph is writing: the writing chain.
        { temperature: 0.3, maxTokens: 400, task: "drafting" },
        ctx.providerSettings,
        SummarySchema,
      );
      out = applyConfidentialitySubstitutionsToResumeContent(repairEmDashesInContent(normalizeResumeContent({ ...out, summary: data.summary })), undefined, ctx.archetype);
    } catch (e) {
      console.warn(`[CareerOS] summary rewrite failed, repairing deterministically: ${(e as Error).message}`);
    }
  }
  report.violationsAfterRetry = summaryViolations(out.summary, check);
  if (report.violationsAfterRetry.length) {
    out = { ...out, summary: repairSummary(out.summary, check) };
    report.repaired = true;
  }

  // CONFIDENTIALITY GATE over everything that reaches the resume, judged as
  // the export judges it: the export repairs em dashes before its gate, so
  // an em dash is reported as a repair, not a block. Every BLOCKED names its
  // term and the item it is in.
  const raw = runConfidentialityGate(repairEmDashesInText(renderedResumeText(out)), undefined, ctx.archetype);
  const hits = resumeConfidentialityHits(out, ctx.archetype);
  const blocking = hits.blocking.length || raw.ok ? hits.blocking
    : raw.blockedTerms.map(term => ({ term, label: termLabel(term), where: "text spanning two items", text: "", substitute: null }));
  const confidentialityGate: ConfidentialityGateResult = { ok: blocking.length === 0, blockedTerms: [...new Set(blocking.map(h => h.term))], warnings: raw.warnings };
  return { content: out, summaryReport: report, confidentialityGate, confidentialityHits: blocking, emDashRepairs: hits.emDashRepairs };
}

/** For each top requirement, the bullet on the resume that covers it: the model's pick if shown, else the best keyword match. */
export function requirementCoverage(content: ResumeContent, requirements: string[]): RequirementCoverage[] {
  const shown = content.experience.flatMap(e => e.bullets.map(b => ({ id: b.sourceBulletId, company: e.company, text: b.text })));
  const modelPicks = content.requirementCoverage ?? [];
  return requirements.map((requirement, i) => {
    const pick = modelPicks.find(p => p.requirement.trim().toLowerCase() === requirement.trim().toLowerCase()) ?? modelPicks[i];
    const byModel = pick?.sourceBulletId ? shown.find(b => b.id === pick.sourceBulletId) : undefined;
    if (byModel) return { requirement, bulletId: byModel.id, company: byModel.company, text: byModel.text, via: "model" as const };
    const terms = tokens(requirement);
    const best = shown
      .map(b => ({ b, n: keywordOverlap(b.text, terms) }))
      .sort((a, b) => b.n - a.n)[0];
    if (best && best.n >= 2) return { requirement, bulletId: best.b.id, company: best.b.company, text: best.b.text, via: "overlap" as const };
    return { requirement, bulletId: null, company: null, text: null, via: null };
  });
}
