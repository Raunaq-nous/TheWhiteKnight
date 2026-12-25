import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { resolveApproval } from "../../../../lib/server/approval-gate";
import { approvalRepo } from "../../../../lib/server/repositories/approval-repo";
import { executeApproval } from "../../../../lib/server/services/approval-executor";
import { feedbackRepo } from "../../../../lib/server/repositories/feedback-repo";
import { approvalDecisionEvent } from "../../../../lib/feedback";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { decision, reason } = await req.json() as { decision: "approve" | "reject"; reason?: string };
  if (decision !== "approve" && decision !== "reject") {
    return NextResponse.json({ error: "decision must be approve or reject" }, { status: 400 });
  }

  const { id } = await params;
  const existing = approvalRepo.get(session.email, id);

  if (!existing) {
    return NextResponse.json({ error: "Approval not found" }, { status: 404 });
  }

  // Expiry check.
  if (existing.expiresAt && existing.expiresAt < new Date().toISOString()) {
    return NextResponse.json({ error: "Approval has expired" }, { status: 410 });
  }

  if (decision === "reject") {
    const result = resolveApproval(session.email, id, decision);
    if (!result) {
      return NextResponse.json({ error: "Approval not found or already resolved" }, { status: 404 });
    }
    recordDecision(session.email, existing.action, "reject", reason);
    return NextResponse.json({ ok: true, status: result.status });
  }

  // decision === "approve"
  let token: string;

  if (existing.status === "approved" && existing.token) {
    // Retry path: already approved but execution previously failed — re-run executor.
    token = existing.token;
  } else if (existing.status === "pending") {
    // First approval: mint token server-side.
    const resolved = resolveApproval(session.email, id, "approve");
    if (!resolved?.token) {
      return NextResponse.json({ error: "Approval not found or already resolved" }, { status: 404 });
    }
    token = resolved.token;
    recordDecision(session.email, existing.action, "approve", reason);
  } else if (existing.status === "consumed") {
    return NextResponse.json({ error: "Already executed" }, { status: 409 });
  } else {
    return NextResponse.json({ error: "Approval already resolved" }, { status: 409 });
  }

  // Execute server-side. Token is never returned to the client.
  const execResult = await executeApproval(session.email, id, token);

  if (!execResult.ok) {
    const setup = /not configured|connect/i.test(execResult.error);
    const why = setup ? "Nothing was sent: no way to send email is set up. Open it in Gmail below, or connect Gmail in Settings and try again." : `Nothing was sent. ${execResult.error.replace(/^Execution failed: /, "")}`;
    return NextResponse.json({ ok: false, error: why, retryable: execResult.retryable }, { status: setup ? 422 : 500 });
  }

  const how = (execResult.detail as { channel?: string }).channel;
  const note = how === "gmail_draft" ? "It is in your Gmail drafts. Read it there and press Send." : how === "kept" ? "Kept. The job is now under Looked at, with the letter in its notes." : how === "by_hand" ? "Done. Nothing was sent from here." : how === "email" || how === "gmail_send" ? "Sent." : "Written down. Nothing was sent from here: send it yourself, by hand.";
  return NextResponse.json({ ok: true, status: "consumed", executed: true, note });
}

// Feedback for the playbook reflector. Recorded once, on the first resolution
// (not on an execution retry), and never allowed to fail the decision.
function recordDecision(userEmail: string, action: Parameters<typeof approvalDecisionEvent>[0], decision: "approve" | "reject", reason: unknown) {
  try {
    feedbackRepo.add(userEmail, approvalDecisionEvent(action, decision, typeof reason === "string" ? reason : undefined));
  } catch { /* feedback is best-effort */ }
}
