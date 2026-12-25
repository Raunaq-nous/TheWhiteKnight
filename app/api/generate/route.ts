import { whoIsAsking } from "../../../lib/server/who";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "../../../lib/rate-limit";
import { chat, chatJSON, ProviderSettings } from "../../../lib/ai-client";
import { SkillGapResultSchema } from "../../../lib/schemas";
import { ResumeContentSchema, ResumeContent } from "../../../lib/resume-schema";
import type { ResumeArchetype } from "../../../lib/resume-archetype";
import { generateEvaluatedResume, refineResumeContent } from "../../../lib/server/services/resume-generation-service";
import { generateEvaluatedDraft, draftPlaybookRules, draftPromptFor } from "../../../lib/server/services/draft-service";
import { outreachProfile } from "../../../lib/outreach-profile";
import { screenDraft } from "../../../lib/server/draft-confidentiality";
import { playbookForGeneration } from "../../../lib/server/services/playbook-service";
import { getSession } from "../../../lib/session";
import { EVALUATED_DRAFT_KINDS } from "../../../lib/evaluation";
import {
  GenerationAction,
  ContactProfile,
  coverLetterPrompt,
  executiveSummaryPrompt,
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
  const ip = await whoIsAsking(req);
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
      return NextResponse.json({ data, archetype, maxPages, formatGate, toolPlacementGate, confidentialityGate, confidentiality: result.confidentiality, jdRequirements, jdWarning, coverage, summaryReport, evaluation });
    }
    if (action === "refine" && req.headers.get("x-refine-for") === "resume") {
      if (!currentContent || !instruction) {
        return NextResponse.json({ error: "refine requires currentContent and instruction" }, { status: 400 });
      }
      let parsedCurrent: ResumeContent;
      try {
        parsedCurrent = ResumeContentSchema.parse(JSON.parse(currentContent));
      } catch {
        return NextResponse.json({ error: "currentContent is not valid resume JSON" }, { status: 400 });
      }
      // The same assembly as generation: one structure, profile text only.
      const r = await refineResumeContent(profile, app, parsedCurrent, instruction, providerSettings, resumeArchetype, playbook);
      return NextResponse.json({ data: r.data, archetype: r.archetype, maxPages: r.maxPages, confidentialityGate: r.confidentialityGate, confidentiality: r.confidentiality, summaryReport: r.summaryReport });
    }

    // Cover letters and outreach drafts go behind the evaluator gate.
    if ((EVALUATED_DRAFT_KINDS as string[]).includes(action)) {
      const { text, evaluation, confidentiality, toCheck } = await generateEvaluatedDraft({ action, profile, app, target, providerSettings, playbook });
      return NextResponse.json({ content: text, evaluation, toCheck, confidentiality: { ok: confidentiality.ok, terms: confidentiality.labels } });
    }

    let prompt = "";
    let temperature = 0.7;
    let maxTokens = 2500;
    if (action === "cover-letter") { prompt = coverLetterPrompt(profile, app); temperature = 0.7; maxTokens = 2000; }
    else if (action === "executive-summary") { prompt = executiveSummaryPrompt(profile, app); temperature = 0.6; maxTokens = 3000; }
    else if (action === "problem-solver") ({ prompt, temperature, maxTokens } = draftPromptFor({ action, profile, app, researchContext }));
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
      prompt = refinePrompt(["outreach-hm", "linkedin-dm", "referral-dm", "ceo-cold-email", "problem-solver"].includes(refineFor) ? outreachProfile(profile) : profile, app, refineFor, currentContent, instruction);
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

    const raw = await chat(
      [{ role: "user", content: prompt }],
      { temperature, maxTokens },
      providerSettings
    );
    // Every draft gets the same confidentiality substitution and gate as the resume.
    const screened = screenDraft(raw);
    return NextResponse.json({ content: screened.text, confidentiality: { ok: screened.ok, terms: screened.labels } });
  } catch (e: any) {
    return errorResponse(e, "/api/generate", "Generation failed");
  }
}
