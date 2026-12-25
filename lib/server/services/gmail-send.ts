import "server-only";
// "Send now": the person's press on one message they can see is the approval.
// It is written down as one, like every other send, and used up by it.
import { approvalRepo } from "../repositories/approval-repo";
import { StagingBlockedError } from "../draft-confidentiality";
import { executeApproval } from "./approval-executor";
import { gmailStatus, MailError } from "./gmail-service";

export async function sendNow(email: string, m: { to: string; subject: string; text: string; appId?: string; resume?: boolean }): Promise<void> {
  if (!gmailStatus(email).connected) throw new MailError("Connect Gmail in Settings first.", 409);
  let id: string;
  try { id = approvalRepo.create(email, { kind: "recordSend", applicationId: m.appId, payload: { channel: "gmail_send", to: m.to.trim(), subject: m.subject, text: m.text, ...(m.resume ? { resume: true } : {}) } }); } catch (e) {
    if (e instanceof StagingBlockedError) throw new MailError(e.message, 422);
    throw e;
  }
  const token = approvalRepo.resolve(email, id, "approve")?.token;
  if (!token) throw new MailError("That could not be sent. Try again.", 500);
  const r = await executeApproval(email, id, token);
  if (r.ok) return;
  // They are looking at the message and see why: it is not left waiting anywhere to go out later.
  approvalRepo.resolve(email, id, "reject");
  throw new MailError(r.error.replace(/^Execution failed: /, ""), 422);
}
