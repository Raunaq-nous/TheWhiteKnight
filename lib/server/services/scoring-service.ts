import "server-only";
import { chatJSON, ProviderSettings } from "../../ai-client";
import { afScoringPrompt, AFScoreResult } from "../../prompts";
import { AFScoreResultSchema } from "../../schemas";
import { computeGlobalScore, deriveRecommendation } from "../../scoring-weights";
import type { Profile } from "../../profile";
import { assessTrackFit, assignmentFromFit, trackLabel } from "../../track-fit";
import { isPersonal } from "../../career-plan";
import { OFF_TRACK, type TrackAssignment } from "../../career-tracks";

export type ScoreJobInput = {
  jdText: string;
  company: string;
  role: string;
  location: string;
  seniority: string;
  sector: string;
  remote: boolean;
  buckets: { id: string; name: string; description: string }[];
  profile: Profile;
  providerSettings?: ProviderSettings;
};

export type ScoreJobOutput = AFScoreResult & {
  /** The career track the job fits, or off-track (id "off_track", archetype "general") when none fits with reasonable confidence. */
  track: TrackAssignment;
  /** One line for the score panel, e.g. "Off-track: ...". */
  trackNote: string;
  global: number;
  recommendation: ReturnType<typeof deriveRecommendation>;
  totalScore: number;
  recommendationLabel: string;
  parsed: AFScoreResult["jdParsed"];
};

export async function scoreJob(input: ScoreJobInput): Promise<ScoreJobOutput> {
  const { jdText, company, role, location, seniority, sector, remote, buckets, profile, providerSettings } = input;

  const result = await chatJSON<AFScoreResult>(
    [{ role: "user", content: afScoringPrompt(profile, jdText, { company, role, location, seniority, sector, remote }, buckets) }],
    // "scoring" task: a non-reasoning instruct model by default — the root
    // fix for the reasoning-token failure class (see lib/ai-client.ts).
    // A reasoning model spending its whole token budget "thinking" about a
    // dense JD before ever emitting the scored JSON is exactly the bug this
    // resolves; a schema-constrained classification task doesn't need that
    // depth in the first place.
    { temperature: 0.2, maxTokens: 3000, task: "scoring" },
    providerSettings,
    AFScoreResultSchema,
  );

  const global = computeGlobalScore({
    cv_match: result.scores.cv_match.score,
    north_star: result.scores.north_star.score,
    comp: result.scores.comp.score,
    culture: result.scores.culture.score,
    red_flags: result.scores.red_flags.score,
  });

  const recommendation = deriveRecommendation(global, result.scores.red_flags.score);

  const recommendationLabel =
    recommendation === "apply_immediately" ? "Apply Immediately" :
    recommendation === "apply" ? "Apply" :
    recommendation === "review_manually" ? "Review Manually" : "Skip";

  const totalScore = Math.round(Math.max(0, Math.min(10, global * 2)) * 100) / 100;

  // Does the job fit a career track? By the same rules as the saved label, so the score and the job agree.
  const track = assignmentFromFit(assessTrackFit({ role, jdRaw: jdText, jdParsed: result.jdParsed as { keywords?: string[] } | null }));
  // Career tracks describe the owner's search; for anyone else the plan's buckets say what fits.
  const trackNote = isPersonal(profile) ? "" : track.id === OFF_TRACK
    ? `Off-track: ${track.why}. The resume uses the general archetype.`
    : `Career track: ${trackLabel(track)} (confidence ${track.confidence}).`;

  return { ...result, global, recommendation, totalScore, recommendationLabel, parsed: result.jdParsed, track, trackNote };
}
