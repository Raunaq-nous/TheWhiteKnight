import "server-only";
// CONFIDENTIALITY ON DRAFTS. Every draft (cover letter, outreach, form
// answers, follow-ups) goes through the same substitution and gate as the
// resume BEFORE it is reviewed or staged:
//   1. screenDraft: em dashes repaired, every substitutable term replaced
//      with its mandated substitute; what still breaks a rule (a block-only
//      term such as a capacity figure, or a never-cite fact) is reported.
//   2. stagingBlock (called by queueApproval, the one staging path): a
//      payload that still contains a forbidden term, or whose reviewer
//      failed the confidentiality criterion, is never staged. The error names
//      the term and carries the draft so the person can edit it.

import { applyConfidentialitySubstitutions, runConfidentialityGate, termLabel } from "../resume-confidentiality";
import { repairEmDashes } from "../confidentiality-rules";
import type { ApprovalAction } from "./repositories/types";

export type DraftScreen = { text: string; ok: boolean; terms: string[]; labels: string[]; substituted: boolean };

/** The draft with em dashes repaired and every mandated substitute applied, and what still blocks it. */
export function screenDraft(text: string, archetype?: string): DraftScreen {
  const fixed = applyConfidentialitySubstitutions(repairEmDashes(text), undefined, archetype);
  const gate = runConfidentialityGate(fixed, undefined, archetype);
  return { text: fixed, ok: gate.ok, terms: gate.blockedTerms, labels: gate.blockedTerms.map(termLabel), substituted: fixed !== text };
}

export class StagingBlockedError extends Error {
  readonly terms: string[];
  readonly draft: string;
  readonly reason: "forbidden_term" | "reviewer_confidentiality_fail";
  constructor(reason: "forbidden_term" | "reviewer_confidentiality_fail", terms: string[], draft: string, detail: string) {
    super(detail);
    this.name = "StagingBlockedError";
    this.reason = reason;
    this.terms = terms;
    this.draft = draft;
  }
}

// Payload fields that hold draft text a person would send.
const TEXT_KEYS = new Set(["text", "content", "body", "subject", "draft", "answer", "answers", "message", "note", "letter"]);

function draftTexts(v: unknown, key?: string, depth = 0): string[] {
  if (depth > 6 || v == null) return [];
  if (typeof v === "string") return key && TEXT_KEYS.has(key) ? [v] : [];
  if (Array.isArray(v)) return v.flatMap(x => draftTexts(x, key, depth + 1));
  if (typeof v === "object") {
    return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => (k === "evaluation" ? [] : draftTexts(x, TEXT_KEYS.has(k) ? k : key, depth + 1)));
  }
  return [];
}

function evaluations(v: unknown, depth = 0): { criteria?: { id?: string; pass?: boolean; finding?: string }[] }[] {
  if (depth > 4 || !v || typeof v !== "object") return [];
  const o = v as Record<string, unknown>;
  const here = o.evaluation && typeof o.evaluation === "object" ? [o.evaluation as { criteria?: { id?: string; pass?: boolean; finding?: string }[] }] : [];
  return [...here, ...Object.entries(o).filter(([k]) => k !== "evaluation").flatMap(([, x]) => evaluations(x, depth + 1))];
}

/** Null when the action may be staged; otherwise why not, with the terms and the draft. */
export function stagingBlock(action: Pick<ApprovalAction, "payload">, archetype?: string): StagingBlockedError | null {
  const texts = draftTexts(action.payload);
  const draft = texts.join("\n\n");
  for (const t of texts) {
    const gate = runConfidentialityGate(repairEmDashes(t), undefined, archetype);
    if (!gate.ok) {
      const labels = gate.blockedTerms.map(termLabel).join(", ");
      return new StagingBlockedError("forbidden_term", gate.blockedTerms, draft, `Not staged: the draft contains ${labels}. Edit the draft to remove it, then stage it again.`);
    }
  }
  for (const e of evaluations(action.payload)) {
    const c = e.criteria?.find(x => x.id === "confidentiality_clean");
    if (c && c.pass === false) {
      return new StagingBlockedError("reviewer_confidentiality_fail", [], draft, `Not staged: the reviewer failed the draft on confidentiality (${c.finding ?? "forbidden term"}). Edit the draft, then stage it again.`);
    }
  }
  return null;
}

/**
 * Keeps a refused draft on its application with the term, so the person can
 * edit it and re-stage it (app/api/approvals/restage). Never staged as is.
 */
export async function recordBlockedDraft(userEmail: string, applicationId: string, kind: string, stageKind: string, payload: Record<string, unknown>, err: StagingBlockedError): Promise<void> {
  const { applicationRepo } = await import("./repositories");
  const { draft: _draft, evaluation: _evaluation, ...rest } = payload;
  applicationRepo.update(userEmail, applicationId, {
    blockedDraft: { kind, stageKind, terms: err.terms, reason: err.message, text: err.draft, payload: rest, at: new Date().toISOString() },
    nextAction: `Edit the ${kind} draft: ${err.message.replace(/^Not staged: /, "")}`,
  });
  console.warn(`[CareerOS] ${kind} draft not staged for application ${applicationId}: ${err.message}`);
}
