import { whoIsAsking } from "../../../../lib/server/who";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { chatJSON, ProviderSettings } from "../../../../lib/ai-client";
import { ResumeRequirementMapSchema, ResumeRequirementMap } from "../../../../lib/schemas";
import { requirementMapPrompt } from "../../../../lib/prompts";
import { listProfileBullets } from "../../../../lib/profile-bullets";
import { normaliseBulletText } from "../../../../lib/resume-requirement-map";
import type { Profile } from "../../../../lib/profile";
import type { Application } from "../../../../lib/store";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 60;

// Interactive resume builder, step 1: extract this JD's specific
// requirements and rate profile coverage for each — runs BEFORE any resume
// draft exists, so the user sees what the JD asks for and what they have
// against it before a single bullet is written.
export async function POST(req: NextRequest) {
  const ip = await whoIsAsking(req);
  const rl = checkRateLimit(`requirement-map:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, {
      status: 429,
      headers: { "Retry-After": String(rl.retryAfterSecs) },
    });
  }

  try {
    const { profile, app, providerSettings } = await req.json() as {
      profile: Profile;
      app: Application;
      providerSettings?: ProviderSettings;
    };

    if (!profile || !app) {
      return NextResponse.json({ error: "Missing profile or app" }, { status: 400 });
    }

    const data = await chatJSON<ResumeRequirementMap>(
      [{ role: "user", content: requirementMapPrompt(profile, app) }],
      { temperature: 0.3, maxTokens: 2000, task: "requirement_map" },
      providerSettings,
      ResumeRequirementMapSchema,
    );

    // Best-effort tag each requirement's evidence with its real profile
    // bullet id, by exact verbatim text match (bulletText is required to be
    // copied verbatim from the profile — see RequirementEvidenceSchema) —
    // this puts the requirement map on the same id space the resume
    // generator selects from and the checkbox draft/dedupe key off, without
    // needing the model to know about ids at all.
    // Evidence is tagged with its profile bullet id once, here; the builder then matches by id only.
    // The lookup ignores bold markers and spacing so the model's quoting style never breaks the tag.
    const bulletsByText = new Map(listProfileBullets(profile).map(b => [normaliseBulletText(b.text), b.id]));
    const requirements = (data.requirements ?? []).map(r =>
      r.evidence
        ? { ...r, evidence: { ...r.evidence, sourceBulletId: bulletsByText.get(normaliseBulletText(r.evidence.bulletText)) ?? null } }
        : r,
    );

    return NextResponse.json({ requirements });
  } catch (e: any) {
    return errorResponse(e, "/api/resume/requirement-map", "Requirement map generation failed");
  }
}
