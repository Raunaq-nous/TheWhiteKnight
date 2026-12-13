import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { applicationRepo } from "../../../../lib/server/repositories";
import { queueApproval } from "../../../../lib/server/approval-gate";
import { StagingBlockedError, screenDraft } from "../../../../lib/server/draft-confidentiality";

export const runtime = "nodejs";

// Re-stage a draft that was refused for a forbidden term, after the person
// edited it: { applicationId, text }. The edited text goes through the same
// substitution and gate; if a term is still there it is refused again, with
// the term. Staging only: nothing is sent.
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { applicationId, text } = await req.json().catch(() => ({})) as { applicationId?: string; text?: string };
  if (!applicationId || !text?.trim()) return NextResponse.json({ error: "Missing applicationId or text" }, { status: 400 });
  const app = applicationRepo.getById(session.email, applicationId);
  const blocked = app?.blockedDraft;
  if (!app || !blocked) return NextResponse.json({ error: "No refused draft for this application" }, { status: 404 });

  const screened = screenDraft(text);
  try {
    const approvalId = queueApproval(session.email, {
      kind: blocked.stageKind,
      applicationId,
      payload: { ...blocked.payload, draft: { text: screened.text }, evaluation: null, editedAfterConfidentialityBlock: true },
    });
    applicationRepo.update(session.email, applicationId, { blockedDraft: null, nextAction: "Review the staged draft and approve" });
    return NextResponse.json({ ok: true, approvalId, substituted: screened.substituted });
  } catch (e) {
    if (e instanceof StagingBlockedError) return NextResponse.json({ error: e.message, terms: e.terms, draft: screened.text }, { status: 422 });
    throw e;
  }
}
