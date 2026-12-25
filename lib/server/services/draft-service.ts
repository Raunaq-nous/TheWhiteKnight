import "server-only";
import { chat, chatJSON, ProviderSettings } from "../../ai-client";
import { SkillGapResultSchema } from "../../schemas";
import { generateEvaluatedResume } from "./resume-generation-service";
import { evaluateArtifact, draftChecks, withEvaluatorGate } from "./evaluator";
import { screenDraft, type DraftScreen } from "../draft-confidentiality";
import { EVALUATED_DRAFT_KINDS, splitVersions, combineVersionEvaluations, type ArtifactEvaluation, type EvaluatedKind } from "../../evaluation";
import {
  GenerationAction,
  ContactProfile,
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
  evaluatorFindingsBlock,
  playbookBlock,
  buildProfileContext,
} from "../../prompts";
import { chosenAngle, founderPitchPrompt, linkProblems, repairLinks, targetedOutreachPrompt, OUTREACH_KINDS, type OutreachKind } from "../../outreach-brief";
import { solverBlock, solverRule } from "../../problem-solver";
import { currentEmployers, mentionsCompany, outreachProfile } from "../../outreach-profile";
import { checkClaims } from "./outreach-brief-service";
import { playbookArtifactFor, rulesFor, type Playbook } from "../../playbook";

export type DraftInput = {
  action: GenerationAction;
  profile: any;
  app: any;
  target?: ContactProfile;
  providerSettings?: ProviderSettings;
  currentContent?: string;
  instruction?: string;
  researchContext?: string;
  refineFor?: string;
  // My accepted playbook; the rules that apply to this artifact are appended.
  playbook?: Playbook | null;
};

/** The playbook rules for a draft: by artifact (a refine takes the artifact it refines), archetype and track. */
export function draftPlaybookRules(input: Pick<DraftInput, "action" | "app" | "refineFor" | "playbook">): string[] {
  const action = input.action === "refine" ? (input.refineFor ?? "document") : input.action;
  return rulesFor(input.playbook, { artifact: playbookArtifactFor(action), archetype: input.app?.resumeArchetype ?? input.app?.track?.archetype, trackId: input.app?.track?.id });
}

/** The prompt and sampling settings for a plain-text draft action, with the applicable playbook rules appended. */
export function draftPromptFor(input: DraftInput): { prompt: string; temperature: number; maxTokens: number } {
  const base = basePromptFor(input);
  return { ...base, prompt: base.prompt + playbookBlock(draftPlaybookRules(input)) };
}

function basePromptFor(input: DraftInput): { prompt: string; temperature: number; maxTokens: number } {
  const { action, app, target, currentContent, instruction, researchContext, refineFor } = input;
  // Messages and pitches to outsiders never carry the current employer or the work there.
  const outward = (OUTREACH_KINDS as string[]).includes(action) || action === "problem-solver" || (action === "refine" && [...OUTREACH_KINDS, "problem-solver"].includes(refineFor as OutreachKind));
  const profile = outward && input.profile?.experience ? outreachProfile(input.profile) : input.profile;
  // With an outreach brief, the message is built on the company's sourced problem and the matching tool.
  const angle = app ? chosenAngle(app) : null;
  if (angle && (OUTREACH_KINDS as string[]).includes(action)) {
    if (action === "referral-dm" && !target) throw new Error("referral-dm requires a target contact");
    return { prompt: targetedOutreachPrompt(action as OutreachKind, buildProfileContext(profile), profile, app, target, angle), temperature: 0.6, maxTokens: 1500 };
  }
  if (action === "cover-letter") return { prompt: coverLetterPrompt(profile, app), temperature: 0.7, maxTokens: 2000 };
  if (action === "executive-summary") return { prompt: executiveSummaryPrompt(profile, app), temperature: 0.6, maxTokens: 3000 };
  if (action === "problem-solver" && angle) return { prompt: founderPitchPrompt(buildProfileContext(profile), profile, app, angle), temperature: 0.6, maxTokens: 4000 };
  if (action === "problem-solver") return { prompt: problemSolverPrompt(profile, app, researchContext) + solverBlock(app ?? {}) + solverRule(app ?? {}), temperature: 0.75, maxTokens: 4000 };
  if (action === "outreach-hm") return { prompt: target ? hmOutreachPromptWithProfile(profile, app, target) : hmOutreachPrompt(profile, app), temperature: 0.7, maxTokens: 1500 };
  if (action === "linkedin-dm") return { prompt: target ? linkedInDMPromptWithProfile(profile, app, target) : linkedInDMPrompt(profile, app), temperature: 0.75, maxTokens: 600 };
  if (action === "referral-dm") {
    if (!target) throw new Error("referral-dm requires a target contact");
    return { prompt: referralDMPromptWithProfile(profile, app, target), temperature: 0.75, maxTokens: 600 };
  }
  if (action === "ceo-cold-email") return { prompt: ceoColdEmailPrompt(profile, app, target), temperature: 0.7, maxTokens: 1500 };
  if (action === "refine") {
    if (!currentContent || !instruction) throw new Error("refine requires currentContent and instruction");
    return { prompt: refinePrompt(profile, app, refineFor ?? "document", currentContent, instruction), temperature: 0.5, maxTokens: 3000 };
  }
  throw new Error(`Unsupported action: ${action}`);
}

/**
 * A cover letter or outreach draft behind the fresh-context evaluator gate:
 * on FAIL it is regenerated once with the findings, and the verdict always
 * travels with the text.
 */
/**
 * The reviewer on a draft. A draft offering alternatives (Version A and
 * Version B) is judged as separate artifacts, one call each: the person
 * sends one of them, so the same figure in both is not a repetition. The
 * verdict passes only if every version passes; each finding names its version.
 */
export async function evaluateDraft(kind: EvaluatedKind, text: string, requirements: string[], providerSettings?: ProviderSettings): Promise<Omit<ArtifactEvaluation, "attempts" | "regenerated" | "previousFindings">> {
  const versions = splitVersions(text);
  if (!versions) return evaluateArtifact({ kind, artifact: text, requirements, deterministic: draftChecks(kind, text), providerSettings });
  const parts = await Promise.all(versions.map(async v => ({
    label: v.label,
    evaluation: await evaluateArtifact({ kind, artifact: v.text, requirements, deterministic: draftChecks(kind, v.text), providerSettings }),
  })));
  return { kind, evaluatedAt: new Date().toISOString(), ...combineVersionEvaluations(parts) };
}

const namesEmployer = (text: string, profile: DraftInput["profile"]): string[] =>
  (profile?.experience ? currentEmployers(profile) : []).filter(c => mentionsCompany(text, c)).map(c => `It names your current employer, ${c}: leave that out`);

/** `toCheck`: what the message still says that nothing supports. Shown with the draft; empty means every claim was traced. */
export async function generateEvaluatedDraft(input: DraftInput): Promise<{ text: string; evaluation: ArtifactEvaluation; confidentiality: DraftScreen; toCheck: string[] }> {
  let toCheck: string[] = [];
  const kind = input.action as EvaluatedKind;
  const { prompt, temperature, maxTokens } = draftPromptFor(input);
  const requirements: string[] = (input.app?.jdParsed?.keyRequirements ?? []).slice(0, 5);
  const { artifact, evaluation } = await withEvaluatorGate({
    // The same confidentiality substitution and gate as the resume, BEFORE the reviewer sees the draft.
    generate: async findings => {
      const write = async (extra: string) => screenDraft(await chat([{ role: "user", content: prompt + evaluatorFindingsBlock(findings) + extra }], { temperature, maxTokens }, input.providerSettings)).text;
      const angle = (OUTREACH_KINDS as string[]).includes(kind) ? chosenAngle(input.app) : null;
      const text = await write("");
      if (!angle) return text;
      // Checked by code: the links, and that the current employer is not named. By a second reader: every claim. One rewrite.
      const facts = prompt.split("\nTASK\n")[0];
      const wrong = async (t: string) => [...linkProblems(t, input.profile, input.app, angle), ...namesEmployer(t, input.profile), ...await checkClaims(t, facts, input.providerSettings)];
      const problems = await wrong(text);
      if (!problems.length) { toCheck = []; return text; }
      const second = await write(`\n\nYour last draft:\n${text}\n\nWhat is wrong with it:\n- ${problems.join("\n- ")}\nWrite it again without those problems. Drop a claim rather than soften it.`);
      const fixed = linkProblems(second, input.profile, input.app, angle).length ? repairLinks(second, input.profile, input.app, angle) : second;
      toCheck = await wrong(fixed);
      return fixed;
    },
    evaluate: text => evaluateDraft(kind, text, requirements, input.providerSettings),
  });
  const confidentiality = screenDraft(artifact);
  if (!confidentiality.ok) console.warn(`[CareerOS] ${kind} draft still contains ${confidentiality.labels.join(", ")} after substitution; it will not be staged until edited.`);
  return { text: confidentiality.text, evaluation, confidentiality, toCheck };
}

export async function generateDraft(input: DraftInput): Promise<unknown> {
  const { action, profile, app, providerSettings } = input;

  if (action === "skill-gap") {
    return chatJSON(
      [{ role: "user", content: skillGapPrompt(profile, app) }],
      { temperature: 0.2 },
      providerSettings,
      SkillGapResultSchema,
    );
  }

  if (action === "resume") {
    const { data, archetype, formatGate, evaluation } = await generateEvaluatedResume(profile, app, providerSettings, undefined, input.playbook);
    if (formatGate.blocked) {
      console.warn(
        `[CareerOS] Auto-drafted resume for ${app?.company ?? "unknown"} failed the format gate: ` +
        formatGate.hardFailures.map(v => `${v.location}: ${v.reason}`).join("; "),
      );
    }
    return { data, archetype, evaluation };
  }

  if ((EVALUATED_DRAFT_KINDS as string[]).includes(action)) return generateEvaluatedDraft(input);

  const { prompt, temperature, maxTokens } = draftPromptFor(input);
  const text = await chat([{ role: "user", content: prompt }], { temperature, maxTokens }, providerSettings);
  return { text };
}
