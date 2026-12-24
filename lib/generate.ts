import { showToast } from "./toast";
// Client-side wrapper. All AI calls go through /api/generate so the API key stays server-side.
import { Profile } from "./profile";
import type { ArtifactEvaluation } from "./evaluation";
import { Application } from "./store";
import { getModelSettings } from "./model-settings";
import { ResumeContent } from "./resume-schema";
import { ResumeArchetype } from "./resume-archetype";

export type { GenerationAction, SkillGapResult, SkillBuilderResult, ContactProfile } from "./prompts";
import type { GenerationAction, SkillGapResult, ContactProfile } from "./prompts";

// A cover letter or outreach draft with the fresh-context evaluator's
// verdict (never just the text: a FAIL must reach the user).
export type EvaluatedText = { content: string; evaluation: ArtifactEvaluation | null; /** Claims nothing in the profile or research supports. */ toCheck?: string[] };

async function callGenerate<T = any>(action: GenerationAction, profile: Profile, app: Application, target?: ContactProfile, researchContext?: string, extra?: Record<string, unknown>): Promise<T> {
  const settings = getModelSettings();
  const providerSettings = settings.provider !== "together"
    ? { provider: settings.provider, model: settings.model, apiKey: settings.apiKey }
    : undefined;
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, profile, app, target, providerSettings, researchContext, ...extra }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Request failed: ${res.status}`);
  }
  const data = await res.json();
  // A draft that still contains a forbidden term after substitution: say which, so it is edited before use.
  const conf = (data as { confidentiality?: { ok?: boolean; terms?: string[] } }).confidentiality;
  if (conf && conf.ok === false && conf.terms?.length) showToast(`This draft contains ${conf.terms.join(", ")}. Edit it before sending; it cannot be staged as is.`, "error");
  return data as T;
}

/** The generation's confidentiality report as the client receives it (lib/server/services/resume-generation-service.ts). */
export type ConfidentialityNotes = {
  status: string;
  blocking: { label: string; where: string; substitute: string | null }[];
  emDashRepairs: { label: string; where: string }[];
  excluded: { label: string; where: string; substitute: string | null; text: string }[];
};

export async function generateTailoredResume(
  profile: Profile,
  app: Application,
  resumeArchetype?: ResumeArchetype,
): Promise<{ data: ResumeContent; archetype: ResumeArchetype; jdWarning?: string | null; confidentialityGate?: { ok: boolean; blockedTerms: string[] }; confidentiality?: ConfidentialityNotes | null; evaluation?: ArtifactEvaluation | null }> {
  return callGenerate<{ data: ResumeContent; archetype: ResumeArchetype; jdWarning?: string | null; confidentialityGate?: { ok: boolean; blockedTerms: string[] }; confidentiality?: ConfidentialityNotes | null; evaluation?: ArtifactEvaluation | null }>(
    "resume", profile, app, undefined, undefined, { resumeArchetype },
  );
}

export async function refineResume(
  profile: Profile,
  app: Application,
  currentContent: ResumeContent,
  instruction: string,
  resumeArchetype?: ResumeArchetype,
): Promise<{ data: ResumeContent; archetype: ResumeArchetype }> {
  const settings = getModelSettings();
  const providerSettings = settings.provider !== "together"
    ? { provider: settings.provider, model: settings.model, apiKey: settings.apiKey }
    : undefined;
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-refine-for": "resume" },
    body: JSON.stringify({
      action: "refine",
      profile, app, providerSettings, resumeArchetype,
      currentContent: JSON.stringify(currentContent),
      instruction,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Refine failed: ${res.status}`);
  }
  return res.json() as Promise<{ data: ResumeContent; archetype: ResumeArchetype }>;
}

export async function generateCoverLetter(profile: Profile, app: Application): Promise<EvaluatedText> {
  return callGenerate<EvaluatedText>("cover-letter", profile, app);
}

export async function generateExecutiveSummary(profile: Profile, app: Application): Promise<string> {
  return (await callGenerate<{ content: string }>("executive-summary", profile, app)).content;
}

export async function generateProblemSolverPitch(profile: Profile, app: Application, researchContext?: string): Promise<string> {
  return (await callGenerate<{ content: string }>("problem-solver", profile, app, undefined, researchContext)).content;
}

export async function generateHMOutreach(profile: Profile, app: Application, target?: ContactProfile): Promise<EvaluatedText> {
  return callGenerate<EvaluatedText>("outreach-hm", profile, app, target);
}

export async function generateLinkedInDM(profile: Profile, app: Application, target?: ContactProfile): Promise<EvaluatedText> {
  return callGenerate<EvaluatedText>("linkedin-dm", profile, app, target);
}

export async function generateReferralDM(profile: Profile, app: Application, target: ContactProfile): Promise<EvaluatedText> {
  return callGenerate<EvaluatedText>("referral-dm", profile, app, target);
}

export async function generateCEOColdEmail(profile: Profile, app: Application, target?: ContactProfile): Promise<EvaluatedText> {
  return callGenerate<EvaluatedText>("ceo-cold-email", profile, app, target);
}

export async function generateSkillGap(profile: Profile, app: Application): Promise<SkillGapResult> {
  return (await callGenerate<{ data: SkillGapResult }>("skill-gap", profile, app)).data;
}

export async function refineGeneration(
  refineFor: GenerationAction,
  profile: Profile,
  app: Application,
  currentContent: string,
  instruction: string
): Promise<string> {
  const settings = getModelSettings();
  const providerSettings = settings.provider !== "together"
    ? { provider: settings.provider, model: settings.model, apiKey: settings.apiKey }
    : undefined;
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-refine-for": refineFor },
    body: JSON.stringify({
      action: "refine",
      profile, app, providerSettings,
      currentContent, instruction,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Refine failed: ${res.status}`);
  }
  const data = await res.json() as { content: string };
  return data.content;
}
