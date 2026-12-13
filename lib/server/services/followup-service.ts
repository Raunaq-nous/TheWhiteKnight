import "server-only";
import { approvalRepo, markApprovalConsumed } from "../repositories/approval-repo";
import { applicationRepo } from "../repositories/application-repo";
import { profileRepo } from "../repositories/profile-repo";
import { settingsRepo } from "../repositories/settings-repo";
import { queueApproval } from "../approval-gate";
import { StagingBlockedError, recordBlockedDraft } from "../draft-confidentiality";
import { generateDraft } from "./draft-service";
import { playbookForGeneration } from "./playbook-service";

export type FollowUpResult = {
  processed: number;
  skipped: number;
};

/**
 * Find all due follow_up approvals (payload.when <= now), generate a draft,
 * stage a follow_up_draft approval, and mark the original consumed.
 *
 * Idempotent: the original follow_up is marked consumed after processing, so a
 * second call finds nothing due and returns { processed: 0, skipped: 0 }.
 *
 * NEVER sends anything — only stages approvals for human review.
 */
export async function runDueFollowUps(
  userEmail: string,
  now: Date,
): Promise<FollowUpResult> {
  const nowIso = now.toISOString();

  const dueFollowUps = approvalRepo
    .list(userEmail, "pending")
    .filter(a => {
      if (a.action.kind !== "follow_up") return false;
      const when = a.action.payload?.when as string | undefined;
      return !!when && when <= nowIso;
    });

  let processed = 0;
  let skipped = 0;

  for (const fu of dueFollowUps) {
    const { applicationId } = fu.action;
    if (!applicationId) { skipped++; continue; }

    const app = applicationRepo.getById(userEmail, applicationId);
    if (!app) { skipped++; continue; }

    const profile = profileRepo.get(userEmail);
    if (!profile) { skipped++; continue; }

    const modelSettings = settingsRepo.getModelSettings(userEmail);
    // Same rule as everywhere else: only a BYO provider (with its key) is
    // passed; Together and the OpenRouter gateway use the server's own keys.
    const providerSettings = modelSettings.provider !== "together"
      ? { provider: modelSettings.provider, model: modelSettings.model, apiKey: modelSettings.apiKey }
      : undefined;

    let draft: unknown;
    try {
      draft = await generateDraft({ action: "outreach-hm", profile, app, providerSettings, playbook: playbookForGeneration(userEmail) });
    } catch {
      skipped++;
      continue;
    }

    // Stage the draft for human review — never execute. A draft that still
    // contains a forbidden term is never staged: it is kept on the
    // application, with the term, to edit and re-stage.
    const payload = {
      sourceApprovalId: fu.id,
      note: (fu.action.payload?.note as string) ?? "",
      draft,
      evaluation: (draft as { evaluation?: unknown } | null)?.evaluation ?? null,
    };
    try {
      queueApproval(userEmail, { kind: "follow_up_draft", applicationId, payload });
    } catch (e) {
      if (!(e instanceof StagingBlockedError)) throw e;
      await recordBlockedDraft(userEmail, applicationId, "follow-up", "follow_up_draft", payload, e);
      // The draft now waits on the application for the person's edit: not regenerated every run.
      markApprovalConsumed(fu.id);
      skipped++;
      continue;
    }

    // Mark the original follow_up consumed so this run is never re-processed.
    markApprovalConsumed(fu.id);
    processed++;
  }

  return { processed, skipped };
}
