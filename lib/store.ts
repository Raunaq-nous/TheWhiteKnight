import type { OutreachBrief } from "./outreach-brief";
import type { PeopleSet } from "./people-set";
import type { DailyPick } from "./daily-list";
import type { SentMessage, StageChange } from "./results";
import {
  getCache,
  wt_saveApplication,
  wt_updateApplication,
  wt_deleteApplication,
} from "./data-cache";
import { showToast } from "./toast";
import type { ResumeContent } from "./resume-schema";
import type { ArtifactEvaluation, EvaluatedKind } from "./evaluation";
import type { JobSource } from "./job-sources";
import type { TrackAssignment } from "./career-tracks";
import type { GhostCheck } from "./ghost-jobs";
import type { ResumeArchetype } from "./resume-archetype";
import type { ResumeAuditResult } from "./schemas";
import { applicationChangeFeedback, recordFeedback } from "./feedback";

export type InterviewRound = "phone_screen" | "first" | "second" | "final" | "case" | "technical" | "exec" | "other";

export type Interview = {
  id: string;
  round: InterviewRound;
  scheduledAt?: string;
  completedAt?: string;
  contact?: string;
  interviewerTitle?: string;
  format?: "video" | "phone" | "in_person" | "async";
  notes?: string;
  outcome?: "pending" | "passed" | "rejected" | "cancelled";
  createdAt: string;
};

import type { ProblemSolver } from "./problem-solver";

export type Application = {
  id: string;
  slug: string;
  company: string;
  role: string;
  location: string;
  remote: boolean;
  status: "sourced" | "reviewed" | "applied" | "interview" | "offer" | "rejected";
  score: number;
  bucket: string;
  sector: string;
  seniority: string;
  sourceUrl: string;
  capturedAt: string;
  jdRaw: string;
  jdParsed: any;
  bucketName?: string;
  afScore?: {
    archetype: { primary: string; secondary?: string | null };
    scores: {
      cv_match: { score: number; reasoning: string; evidence?: string[]; gaps?: string[] };
      north_star: { score: number; reasoning: string };
      comp: { score: number; reasoning: string };
      culture: { score: number; reasoning: string; signals?: string[] };
      red_flags: { score: number; reasoning: string; signals?: string[] };
    };
    global: number;
    recommendation: "apply_immediately" | "apply" | "review_manually" | "skip";
    legitimacy: {
      tier: "high_confidence" | "proceed_with_caution" | "suspicious";
      signals: { signal: string; finding: string; weight: "positive" | "neutral" | "concerning" }[];
      notes?: string | null;
    };
  };
  nextAction: string;
  contacts: any[];
  interviews: Interview[];
  reminders: any[];
  resumeVersions: any[];
  notes: string;
  emailEvents: any[];
  stagedForms?: Array<{
    screenshotRef: string;
    filledFields: Array<{ field: string; value: string }>;
    stagedAt: string;
    formUrl?: string;
  }>;
  createdAt: string;
  updatedAt: string;
  /** Brought back by the person: not taken off for age again. */
  keep?: boolean;
  /** Their problem, what stands in the way and what the person would build (lib/problem-solver.ts). */
  solver?: ProblemSolver | null;
  /** When it was sent, stamped the first time the status becomes applied. */
  appliedAt?: string;
  /** Every stage it has been moved to, with when (kept by the repository). */
  history?: StageChange[];
  /** Messages the person says they sent about it, and the answers they reported (lib/results.ts). */
  outreach?: SentMessage[];
  /** When they were last asked for news and had none. */
  newsAskedAt?: string;
  /** Set when the daily list chose it, with its drafts (lib/daily-list.ts). */
  dailyPick?: DailyPick | null;
  days?: number;
  formAnswers?: Array<{ question: string; answer: string }>;
  resumeMarkdown?: string;
  // Structured resume content (role-adaptive rebuild). resumeMarkdown above is
  // kept as a derived/plain-text fallback for resumes generated before this
  // existed, and for copy/download compatibility.
  resumeContent?: ResumeContent;
  resumeArchetype?: ResumeArchetype;
  // Adversarial, hiring-side score of the resume currently staged above —
  // stored alongside it (not just shown transiently in the builder) so
  // scores can be correlated against real response rates later.
  resumeAudit?: ResumeAuditResult & { scoredAt: string; atsReadable: boolean };
  // What the extraction gate measured on the last successful export of the
  // resume above, and the settings it was measured under. Cleared whenever
  // the resume content changes, so a stale count is never shown.
  resumeExport?: ResumeExportMeasurement | null;
  // Where the job came from (attribution and conversion by source), the
  // board an aggregator found it on, and its ATS posting id.
  source?: JobSource;
  sourceVia?: string;
  // What outreach is built on: a sourced company problem and the portfolio tool that goes at it (lib/outreach-brief.ts).
  outreachBrief?: OutreachBrief;
  // The hiring manager and likely referrals found for this job (lib/people-set.ts).
  peopleSet?: PeopleSet;
  externalId?: string;
  // Career track (docs/CAREER-TRACKS.md) and its resume archetype: by rules,
  // confirmed by the model when two tracks are close, or set manually.
  // An off-track job (no track fits with reasonable confidence) has id "off_track" and the "general" archetype.
  track?: TrackAssignment | null;
  // Normalised skills this JD asks for (skill demand per track).
  skillDemand?: { skills: string[]; method: "rules" | "model"; extractedAt: string } | null;
  // Ghost-job check: stale (>30 days), repost, or gone from its ATS feed.
  // Flagged jobs stay visible but are never staged by autopilot.
  ghost?: GhostCheck | null;
  // The fresh-context evaluator's latest verdict per artifact kind (resume,
  // cover letter, outreach drafts), with its findings (lib/evaluation.ts).
  evaluations?: Partial<Record<EvaluatedKind, ArtifactEvaluation>>;
  // A draft that was NOT staged because it still contained a forbidden term
  // (or the reviewer failed it on confidentiality): the term and the draft,
  // for the person to edit and re-stage (lib/server/draft-confidentiality.ts).
  blockedDraft?: BlockedDraft | null;
  // The person's years-of-experience figure for THIS application, overriding
  // the Part 3 table (lib/resume-archetype.ts resolveYearsClaim).
  yearsOverride?: string | null;
};

export type BlockedDraft = {
  kind: string;
  stageKind: string;
  terms: string[];
  reason: string;
  text: string;
  payload: Record<string, unknown>;
  at: string;
};

export type ResumeExportMeasurement = {
  pageCount: number;
  pageTwoFillPercent: number | null;
  maxPages: number | null;
  archetype: string | null;
  exportedAt: string;
};

export type TargetBucket = {
  id: string;
  name: string;
  description: string;
  titlesMatch: string[];
  titlesExclude: string[];
  sectorsPreferred: string[];
  geographies: string[];
  keywordsRequired: string[];
  keywordsBoost: string[];
  targetCompanies: string[];
  seniority: string[];
  weight: number;
};

export function getApplications(): Application[] {
  return getCache().applications;
}

// Each of these returns true on success, false on failure, and surfaces a
// toast on failure so a rejected write-through is never silently swallowed.
export async function saveApplication(app: Application): Promise<boolean> {
  try {
    await wt_saveApplication(app);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] saveApplication failed:", e);
    showToast(e?.message ?? "Failed to save application", "error");
    return false;
  }
}

export function getApplication(slug: string): Application | undefined {
  return getCache().applications.find(a => a.slug === slug);
}

export async function updateApplication(id: string, changes: Partial<Application>): Promise<boolean> {
  const prev = getCache().applications.find(a => a.id === id);
  try {
    await wt_updateApplication(id, changes);
    // Status moves and replies feed the playbook reflector (fire-and-forget).
    for (const event of applicationChangeFeedback(prev, changes)) recordFeedback(event);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] updateApplication failed:", e);
    showToast(e?.message ?? "Failed to update application", "error");
    return false;
  }
}

export async function deleteApplication(id: string): Promise<boolean> {
  try {
    await wt_deleteApplication(id);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] deleteApplication failed:", e);
    showToast(e?.message ?? "Failed to delete application", "error");
    return false;
  }
}

export function generateSlug(company: string, role: string) {
  return `${company.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${role.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

export function generateId() {
  return Math.random().toString(36).substr(2, 9);
}
