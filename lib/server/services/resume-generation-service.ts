import "server-only";
// THE canonical resume-generation pipeline: the ONLY place a resume is built
// from a model call. Every caller (the /api/generate route, the autopilot's
// draft-service.ts, the verify scripts and the e2e test) goes through
// generateResumeContent() below.
//
//   1. The JD's top requirements (extracted first).
//   2. The model ranks every available bullet id, writes the profile
//      paragraph, and orders the builds, sectors and skills. Nothing else:
//      no layout, no bullet text.
//   3. Code assembles the resume in the ONE structure from the profile
//      (lib/resume-structure.ts): floors, whole bullets by relevance, the
//      two-page fit. Every bullet is the profile's exact text.
//   4. The profile paragraph rules, the confidentiality gate (checks only),
//      the format and tool-placement gates, requirement coverage.
// The archetype and career track change emphasis only (which bullets, in
// what order); never structure, headings or page count.

import { chatJSON, ProviderSettings } from "../../ai-client";
import { resumePrompt, resumeRefinePrompt, playbookBlock } from "../../prompts";
import { ResumeModelOutputSchema, type ResumeContent, type ResumeModelOutput } from "../../resume-schema";
import { evaluateArtifact, resumeChecks, withEvaluatorGate } from "./evaluator";
import type { ArtifactEvaluation } from "../../evaluation";
import {
  detectResumeArchetypeDetailed, resolveConfiguredYearsOfExperience, resolveYearsClaim, RESUME_MAX_PAGES, ResumeArchetype, type ArchetypeBasis, type YearsClaim,
} from "../../resume-archetype";
import { describeSummaryReport } from "../../resume-summary";
import { runFormatGate, FormatGateResult } from "../../resume-format-gate";
import {
  enforceEmployerLocations, resumeTextAllowed, confidentialityExclusions, describeConfidentialityStatus, emDashItems,
  type ConfidentialityGateResult, type ConfidentialityHit, type ConfidentialityExclusion,
} from "../../resume-confidentiality";
import { assembleResume, resumeContentToMarkdown, estimatePagesFromLines, estimateResumeLines, type AssembleResult } from "../../resume-structure";
import { runToolPlacementGate, violatesToolPlacement, ToolPlacementGateResult } from "../../resume-tool-placement";
import { isAiLeadBullet } from "../../resume-fill";
import { isAiRelatedJd, isTechnicalJd, jdRelevanceTerms } from "../../resume-jd";
import { extractTopRequirements } from "./jd-requirements";
import { finalizeResumeContent, requirementCoverage, type SummaryReport, type RequirementCoverage } from "./resume-finalize";
import type { Profile } from "../../profile";
import type { Application } from "../../store";
import { rulesFor, type Playbook } from "../../playbook";

export type GenerateResumeContentResult = {
  data: ResumeContent;
  archetype: ResumeArchetype;
  /** Always two (lib/resume-archetype.ts RESUME_MAX_PAGES). */
  maxPages: number;
  // Visibility only: the export pipeline re-runs these and is what blocks.
  formatGate: FormatGateResult;
  toolPlacementGate: ToolPlacementGateResult;
  confidentialityGate: ConfidentialityGateResult;
  jdRequirements: string[];
  jdWarning?: string;
  coverage: RequirementCoverage[];
  summaryReport: SummaryReport;
  /** Why this archetype (emphasis only). */
  archetypeBasis: ArchetypeBasis;
  archetypeNote: string;
  /** The years figure for this job (Part 3 table, override or JD band) and why: the profile paragraph must state exactly it. */
  yearsClaim: YearsClaim;
  /** Never silent: the status names every blocking term and item; every profile item left out for a term is listed with it. */
  confidentiality: ConfidentialityReport;
  fill: AssembleResult["stats"] & { aiJd: boolean; technicalJd: boolean; modelRankedIds: number; estimatedPages: number; pageTwoFillPercent: number | null };
};

export type ConfidentialityReport = {
  status: string;
  blocking: ConfidentialityHit[];
  /** Items with an em dash the export replaces with ", " (fix them in the profile). */
  emDashRepairs: ConfidentialityHit[];
  /** Profile items left out of the resume because they contain a forbidden term. */
  excluded: ConfidentialityExclusion[];
};

export function confidentialityReport(profile: Profile, archetype: ResumeArchetype, hits: ConfidentialityHit[], emDashRepairs: ConfidentialityHit[]): ConfidentialityReport {
  // Em dashes: every profile item with one is rendered with ", " in its place (listed so the profile can be fixed).
  return { status: describeConfidentialityStatus(hits), blocking: hits, emDashRepairs: [...emDashItems(profile), ...emDashRepairs], excluded: confidentialityExclusions(profile, archetype) };
}

/** The model's relevance per bullet id, on 0-100. */
export function rankingFromModel(out: Pick<ResumeModelOutput, "bulletRanking">): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of out.bulletRanking ?? []) {
    if (!r?.sourceBulletId) continue;
    const v = r.relevance <= 1 ? r.relevance * 100 : r.relevance;
    m.set(r.sourceBulletId, Math.max(m.get(r.sourceBulletId) ?? 0, v));
  }
  return m;
}

/** The profile the resume reads: years flex by target (spec Part 3). The stored profile is untouched. */
export function resumeSourceProfile(profile: Profile, app: Application, archetype: ResumeArchetype): Profile {
  return { ...profile, yearsOfExperience: resolveConfiguredYearsOfExperience(profile, app, archetype) };
}

export async function generateResumeContent(
  profile: Profile,
  app: Application,
  providerSettings: ProviderSettings | undefined,
  resumeArchetype?: ResumeArchetype,
  options: { evaluatorFindings?: string[] | null; playbook?: Playbook | null } = {},
): Promise<GenerateResumeContentResult> {
  const detection = detectResumeArchetypeDetailed(profile, app, resumeArchetype);
  const archetype = detection.archetype;
  const source = resumeSourceProfile(profile, app, archetype);

  // STEP 0: the JD's top requirements, before anything is ranked.
  const jd = await extractTopRequirements(app, providerSettings);
  const aiJd = isAiRelatedJd(app, jd.requirements);
  const technicalJd = isTechnicalJd(app, archetype);
  const jdTerms = jdRelevanceTerms(app, jd.requirements);
  // Confidentiality is a CHECK: a bullet that would fail is never offered or selected; no text is changed.
  // Only a confidential term excludes an item; punctuation (an em dash) is repaired, never a reason to leave it out.
  const isTextAllowed = (text: string) => resumeTextAllowed(text, archetype);

  const model = await chatJSON<ResumeModelOutput>(
    [{ role: "user", content: resumePrompt(source, app, archetype, RESUME_MAX_PAGES, {
      topRequirements: jd.requirements, isTextAllowed, evaluatorFindings: options.evaluatorFindings ?? undefined,
      playbookRules: rulesFor(options.playbook, { artifact: "resume", archetype, trackId: app.track?.id }),
    }) }],
    // "resume_selection": the model RANKS ids and writes the profile paragraph.
    { temperature: 0.4, maxTokens: 6000, task: "resume_selection" },
    providerSettings,
    ResumeModelOutputSchema,
  );
  const ranking = rankingFromModel(model);

  const assembled = assembleResume({
    profile: source,
    ranking,
    jdTerms,
    summary: model.summary ?? "",
    orders: { builds: model.buildOrder, sectors: model.sectorOrder, skills: model.skillOrder },
    isTextAllowed,
    violatesPlacement: (text, company) => violatesToolPlacement(text, company, profile.experience),
    boost: aiJd ? (text: string) => (isAiLeadBullet(text) ? 15 : 0) : undefined,
  });
  const withModelFields: ResumeContent = {
    ...assembled.content,
    experience: enforceEmployerLocations(assembled.content.experience),
    subFocus: model.subFocus ?? null,
    targetPriorities: jd.requirements,
    bulletRanking: model.bulletRanking ?? [],
    requirementCoverage: model.requirementCoverage ?? null,
  };

  const { content: finalContent, summaryReport, confidentialityGate, confidentialityHits, emDashRepairs } = await finalizeResumeContent(withModelFields, {
    profile: source, app, archetype, requirements: jd.requirements, jdTerms, aiJd, technicalJd, providerSettings,
  });
  const formatGate = runFormatGate(finalContent);
  const toolPlacementGate = runToolPlacementGate(finalContent);
  const coverage = requirementCoverage(finalContent, jd.requirements);
  const lines = estimateResumeLines(finalContent);
  const pages = estimatePagesFromLines(lines);
  const confidentiality = confidentialityReport(source, archetype, confidentialityHits, emDashRepairs);

  console.log(
    `[CareerOS] resume generated for ${app?.company ?? "unknown"}: archetype=${archetype} (${detection.basis}: ${detection.note}) ` +
    `jdRequirements=${jd.requirements.length}${jd.tooThin ? " (THIN JD)" : ""} aiJd=${aiJd} candidates=${assembled.stats.candidates} ` +
    `floors=${assembled.stats.floorBullets} bullets=${assembled.stats.selectedBullets} roles=${finalContent.experience.length} ` +
    `builds=${finalContent.projects?.length ?? 0} sectors=${finalContent.sectors?.length ?? 0} skillLines=${finalContent.skills.length} ` +
    `estLines=${lines} (${pages.pages} page(s)) reserve=${assembled.stats.reserve} fitSteps=${assembled.stats.steps.filter(s => s.step !== "add").length} ` +
    `summaryViolations=${summaryReport.violations.length}${summaryReport.violations.length ? ` [${describeSummaryReport(summaryReport)}]` : ""} ` +
    `years=${source.yearsOfExperience} (${resolveYearsClaim(profile, app, archetype).reason}) confidentiality=${confidentiality.status} excludedForTerms=${confidentiality.excluded.length} emDashRepairs=${confidentiality.emDashRepairs.length}`,
  );
  for (const x of confidentiality.excluded) console.log(`[CareerOS] resume left out ${x.where}: ${x.label}${x.substitute !== null ? ` (substitute "${x.substitute}")` : " (no substitute: reword or remove)"}`);
  for (const x of confidentiality.emDashRepairs) console.log(`[CareerOS] resume em dash in ${x.where}: replaced with ", " at export`);

  return {
    data: finalContent, archetype, maxPages: RESUME_MAX_PAGES, formatGate, toolPlacementGate, confidentialityGate,
    jdRequirements: jd.requirements, jdWarning: jd.warning ?? undefined, coverage, summaryReport,
    archetypeBasis: detection.basis, archetypeNote: detection.note, confidentiality, yearsClaim: resolveYearsClaim(profile, app, archetype),
    fill: { ...assembled.stats, estimatedLines: lines, aiJd, technicalJd, modelRankedIds: ranking.size, estimatedPages: pages.pages, pageTwoFillPercent: pages.pageTwoFillPercent },
  };
}

/**
 * Resume generation behind the fresh-context evaluator gate: on FAIL it is
 * regenerated once with the findings; the verdict always travels with it.
 */
export async function generateEvaluatedResume(
  profile: Profile,
  app: Application,
  providerSettings: ProviderSettings | undefined,
  resumeArchetype?: ResumeArchetype,
  playbook?: Playbook | null,
): Promise<GenerateResumeContentResult & { evaluation: ArtifactEvaluation }> {
  const { artifact, evaluation } = await withEvaluatorGate({
    generate: findings => generateResumeContent(profile, app, providerSettings, resumeArchetype, { evaluatorFindings: findings, playbook }),
    evaluate: r => evaluateArtifact({
      kind: "resume",
      artifact: resumeContentToMarkdown(r.data),
      requirements: r.jdRequirements,
      deterministic: resumeChecks(r.data, r.archetype, r.coverage, app.jdRaw ?? ""),
      providerSettings,
    }),
  });
  return { ...artifact, evaluation };
}

/**
 * A refine: the model re-ranks, rewrites the profile paragraph or reorders
 * as the instruction asks; code re-assembles in the same structure. The
 * bullets the person unchecked stay out. Deterministic repair only for the
 * paragraph (no extra model call).
 */
export async function refineResumeContent(
  profile: Profile,
  app: Application,
  current: ResumeContent,
  instruction: string,
  providerSettings: ProviderSettings | undefined,
  resumeArchetype?: ResumeArchetype,
  playbook?: Playbook | null,
): Promise<{ data: ResumeContent; archetype: ResumeArchetype; maxPages: number; confidentialityGate: ConfidentialityGateResult; summaryReport: SummaryReport; confidentiality: ConfidentialityReport }> {
  const archetype = detectResumeArchetypeDetailed(profile, app, resumeArchetype).archetype;
  const source = resumeSourceProfile(profile, app, archetype);
  // Only a confidential term excludes an item; punctuation (an em dash) is repaired, never a reason to leave it out.
  const isTextAllowed = (text: string) => resumeTextAllowed(text, archetype);
  const model = await chatJSON<ResumeModelOutput>(
    [{ role: "user", content: resumeRefinePrompt(source, app, archetype, current, instruction) + playbookBlock(rulesFor(playbook, { artifact: "resume", archetype, trackId: app.track?.id })) }],
    { temperature: 0.5, maxTokens: 6000, task: "resume_selection" },
    providerSettings,
    ResumeModelOutputSchema,
  );
  const requirements: string[] = current.targetPriorities ?? app.jdParsed?.keyRequirements ?? [];
  const aiJd = isAiRelatedJd(app, requirements);
  const assembled = assembleResume({
    profile: source,
    ranking: rankingFromModel(model),
    jdTerms: jdRelevanceTerms(app, requirements),
    summary: model.summary ?? current.summary ?? "",
    orders: { builds: model.buildOrder, sectors: model.sectorOrder, skills: model.skillOrder },
    isTextAllowed,
    violatesPlacement: (text, company) => violatesToolPlacement(text, company, profile.experience),
    boost: aiJd ? (text: string) => (isAiLeadBullet(text) ? 15 : 0) : undefined,
    excludedIds: new Set(current.excludedBulletIds ?? []),
  });
  const { content, confidentialityGate, summaryReport, confidentialityHits, emDashRepairs } = await finalizeResumeContent({
    ...assembled.content,
    experience: enforceEmployerLocations(assembled.content.experience),
    subFocus: model.subFocus ?? current.subFocus ?? null,
    targetPriorities: requirements,
    bulletRanking: model.bulletRanking ?? [],
    requirementCoverage: model.requirementCoverage ?? current.requirementCoverage ?? null,
  }, { profile: source, app, archetype, requirements, providerSettings, allowSummaryRetry: false });
  return { data: content, archetype, maxPages: RESUME_MAX_PAGES, confidentialityGate, summaryReport, confidentiality: confidentialityReport(source, archetype, confidentialityHits, emDashRepairs) };
}
