import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "../../../lib/rate-limit";
import { chat, chatJSON, ProviderSettings } from "../../../lib/ai-client";
import { SkillGapResultSchema } from "../../../lib/schemas";
import { ResumeContentSchema, ResumeContent, normalizeResumeContent } from "../../../lib/resume-schema";
import {
  detectResumeArchetype, withArchetypeSequence, resolveConfiguredMaxPages, resolveTargetArchetypeKey, ResumeArchetype,
} from "../../../lib/resume-archetype";
import { clampToOnePageBudget } from "../../../lib/resume-budget";
import { resolveResumeSelections } from "../../../lib/resume-selection";
import { enforceEmployerLocations } from "../../../lib/resume-confidentiality";
import { suppressSideBuilds } from "../../../lib/resume-tool-placement";
import { generateEvaluatedResume, resumeSourceProfile } from "../../../lib/server/services/resume-generation-service";
import { generateEvaluatedDraft, draftPlaybookRules } from "../../../lib/server/services/draft-service";
import { playbookForGeneration } from "../../../lib/server/services/playbook-service";
import { rulesFor } from "../../../lib/playbook";
import { getSession } from "../../../lib/session";
import { EVALUATED_DRAFT_KINDS } from "../../../lib/evaluation";
import { finalizeResumeContent } from "../../../lib/server/services/resume-finalize";
import { isAiRelatedJd, isTechnicalJd, jdRelevanceTerms } from "../../../lib/resume-jd";
import {
  GenerationAction,
  ContactProfile,
  resumeRefinePrompt,
  coverLetterPrompt,
  executiveSummaryPrompt,
  problemSolverPrompt,
  skillGapPrompt,
  hmOutreachPrompt,
  hmOutreachPromptWithProfile,
  linkedInDMPrompt,
  linkedInDMPromptWithProfile,
  referralDMPromptWithProfile,
  ceoColdEmailPrompt,
  refinePrompt,
  playbookBlock,
} from "../../../lib/prompts";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 300; // Vercel Pro: allow up to 5 min for reasoning models

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? "local";
  const rl = checkRateLimit(`generate:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, {
      status: 429,
      headers: { "Retry-After": String(rl.retryAfterSecs) }
    });
  }
  try {
    const { action, profile, app, target, providerSettings, currentContent, instruction, researchContext, resumeArchetype } = await req.json() as {
      action: GenerationAction;
      profile: any;
      app: any;
      target?: ContactProfile;
      providerSettings?: ProviderSettings;
      currentContent?: string;
      instruction?: string;
      researchContext?: string;
      resumeArchetype?: ResumeArchetype;
    };

    if (!action || !profile || !app) {
      return NextResponse.json({ error: "Missing action, profile, or app" }, { status: 400 });
    }

    // My accepted playbook rules, when signed in (generation never depends on it).
    const playbook = playbookForGeneration((await getSession().catch(() => null))?.email);

    if (action === "skill-gap") {
      const data = await chatJSON(
        [{ role: "user", content: skillGapPrompt(profile, app) }],
        { temperature: 0.2 },
        providerSettings,
        SkillGapResultSchema
      );
      return NextResponse.json({ data });
    }

    // Resume generation/refine produce structured JSON (ResumeContent), not
    // plain text — the render layer needs real data to rank/trim/lay out,
    // not a markdown string to re-parse.
    if (action === "resume") {
      // The ONE resume-generation pipeline (lib/server/services/resume-
      // generation-service.ts) — shared with the automation autopilot's
      // draft-service.ts, so there is exactly one way a resume gets built
      // and resolveResumeSelections can never be forgotten on one path.
      // Behind the fresh-context evaluator gate (regenerated once on FAIL).
      const result = await generateEvaluatedResume(profile, app, providerSettings, resumeArchetype, playbook);
      const { data, archetype, maxPages, formatGate, toolPlacementGate, confidentialityGate, jdRequirements, jdWarning, coverage, summaryReport, evaluation } = result;
      return NextResponse.json({ data, archetype, maxPages, formatGate, toolPlacementGate, confidentialityGate, jdRequirements, jdWarning, coverage, summaryReport, evaluation });
    }
    if (action === "refine" && req.headers.get("x-refine-for") === "resume") {
      if (!currentContent || !instruction) {
        return NextResponse.json({ error: "refine requires currentContent and instruction" }, { status: 400 });
      }
      const archetype = detectResumeArchetype(profile, app, resumeArchetype);
      const maxPages = resolveConfiguredMaxPages(profile, app, archetype);
      let parsedCurrent: ResumeContent;
      try {
        parsedCurrent = ResumeContentSchema.parse(JSON.parse(currentContent));
      } catch {
        return NextResponse.json({ error: "currentContent is not valid resume JSON" }, { status: 400 });
      }
      // Same source as generation: never profile.projects.
      const sourceProfile = resumeSourceProfile(profile, app, archetype);
      const data = await chatJSON<ResumeContent>(
        [{ role: "user", content: resumeRefinePrompt(sourceProfile, app, archetype, parsedCurrent, instruction, maxPages) + playbookBlock(rulesFor(playbook, { artifact: "resume", archetype, trackId: app.track?.id })) }],
        { temperature: 0.5, maxTokens: 4000, task: "resume_selection" },
        providerSettings,
        ResumeContentSchema,
      );
      const resolved = resolveResumeSelections({ ...data, projects: [], keyWinIds: [] }, sourceProfile, maxPages);
      // The reserve export fills from survives a refine, minus anything the
      // refined resume now uses; scope lines carry over by company.
      const used = new Set(resolved.experience.flatMap(e => e.bullets.map(b => b.sourceBulletId)));
      const scopeByCompany = new Map(parsedCurrent.experience.map(e => [e.company, e.scope ?? null]));
      const withReserve = {
        ...resolved,
        experience: resolved.experience.map(e => ({ ...e, scope: e.scope ?? scopeByCompany.get(e.company) ?? null })),
        reserve: (parsedCurrent.reserve ?? []).filter(r => !used.has(r.sourceBulletId)),
      };
      const normalized = normalizeResumeContent(withReserve);
      const withCanonicalLocations = { ...normalized, experience: enforceEmployerLocations(normalized.experience) };
      const targetKey = resolveTargetArchetypeKey(app, archetype);
      const withSideBuildsResolved = suppressSideBuilds(withCanonicalLocations, targetKey);
      const clamped = withArchetypeSequence(clampToOnePageBudget(withSideBuildsResolved, archetype, maxPages), archetype);
      const requirements: string[] = parsedCurrent.targetPriorities ?? app.jdParsed?.keyRequirements ?? [];
      const { content: finalContent, confidentialityGate } = await finalizeResumeContent(clamped, {
        profile: sourceProfile, app, archetype, requirements, jdTerms: jdRelevanceTerms(app, requirements),
        aiJd: isAiRelatedJd(app, requirements), technicalJd: isTechnicalJd(app, archetype), providerSettings,
        // A refine is user-directed: repair the summary deterministically, no extra model call.
        allowSummaryRetry: false,
      });
      return NextResponse.json({ data: finalContent, archetype, maxPages, confidentialityGate });
    }

    // Cover letters and outreach drafts go behind the evaluator gate.
    if ((EVALUATED_DRAFT_KINDS as string[]).includes(action)) {
      const { text, evaluation } = await generateEvaluatedDraft({ action, profile, app, target, providerSettings, playbook });
      return NextResponse.json({ content: text, evaluation });
    }

    let prompt = "";
    let temperature = 0.7;
    let maxTokens = 2500;
    if (action === "cover-letter") { prompt = coverLetterPrompt(profile, app); temperature = 0.7; maxTokens = 2000; }
    else if (action === "executive-summary") { prompt = executiveSummaryPrompt(profile, app); temperature = 0.6; maxTokens = 3000; }
    else if (action === "problem-solver") { prompt = problemSolverPrompt(profile, app, researchContext); temperature = 0.75; maxTokens = 4000; }
    else if (action === "outreach-hm") {
      prompt = target ? hmOutreachPromptWithProfile(profile, app, target) : hmOutreachPrompt(profile, app);
      temperature = 0.7; maxTokens = 1500;
    }
    else if (action === "linkedin-dm") {
      prompt = target ? linkedInDMPromptWithProfile(profile, app, target) : linkedInDMPrompt(profile, app);
      temperature = 0.75; maxTokens = 600;
    }
    else if (action === "referral-dm") {
      if (!target) return NextResponse.json({ error: "referral-dm requires a target contact" }, { status: 400 });
      prompt = referralDMPromptWithProfile(profile, app, target);
      temperature = 0.75; maxTokens = 600;
    }
    else if (action === "ceo-cold-email") {
      prompt = ceoColdEmailPrompt(profile, app, target);
      temperature = 0.7; maxTokens = 1500;
    }
    else if (action === "refine") {
      if (!currentContent || !instruction) {
        return NextResponse.json({ error: "refine requires currentContent and instruction" }, { status: 400 });
      }
      const refineFor = (req.headers.get("x-refine-for") || "document").toString();
      prompt = refinePrompt(profile, app, refineFor, currentContent, instruction);
      // Use the same maxTokens as the source action so the refined version doesn't get truncated
      const tokenBudget: Record<string, number> = {
        "cover-letter": 2000, "executive-summary": 3000, "problem-solver": 2500,
        "outreach-hm": 1500, "linkedin-dm": 600, "referral-dm": 600, "ceo-cold-email": 1500,
      };
      maxTokens = tokenBudget[refineFor] ?? 3000;
      temperature = 0.5; // lower temp for targeted edits
    }
    else return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
    prompt += playbookBlock(draftPlaybookRules({ action, app, playbook, refineFor: req.headers.get("x-refine-for") || undefined }));

    const content = await chat(
      [{ role: "user", content: prompt }],
      { temperature, maxTokens },
      providerSettings
    );
    return NextResponse.json({ content });
  } catch (e: any) {
    return errorResponse(e, "/api/generate", "Generation failed");
  }
}
