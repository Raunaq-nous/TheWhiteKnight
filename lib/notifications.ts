// Notification/approval queue — reads from cache, writes through to server.
// Every high-stakes action (send DM, send outreach, follow up) queues here
// and waits for explicit user confirmation before anything is executed.

import { getCache, wt_addNotification, wt_updateNotification } from "./data-cache";
import { showToast } from "./toast";

export type NotifType =
  | "pending_dm"
  | "pending_referral_dm"
  | "pending_outreach"
  | "pending_ceo_email"
  | "followup_reminder"
  | "follow_up_scheduled"
  | "interview_reminder"
  | "offer_deadline"
  | "approval_pending"
  | "automation_run"
  | "info";

export type Notification = {
  id: string;
  type: NotifType;
  title: string;
  body: string;
  applicationSlug?: string;
  company?: string;
  role?: string;
  generatedContent?: string;
  generatedSubject?: string;
  contactName?: string;
  contactEmail?: string;
  contactLinkedIn?: string;
  contactId?: string;
  /** Warnings the draft came with. */
  toCheck?: string[];
  createdAt: string;
  dueAt?: string;
  dismissed: boolean;
  sent?: boolean;
  sentAt?: string;
};

export function getNotifications(): Notification[] {
  return getCache().notifications
    .filter(n => !n.dismissed)
    .sort((a, b) => ((a.dueAt ?? a.createdAt) < (b.dueAt ?? b.createdAt) ? -1 : 1));
}

export function addNotification(n: Omit<Notification, "id" | "createdAt" | "dismissed">): Promise<string> {
  return wt_addNotification(n);
}

export async function dismissNotification(id: string): Promise<boolean> {
  try {
    await wt_updateNotification(id, { dismissed: true });
    return true;
  } catch (e: any) {
    console.error("[CareerOS] dismissNotification failed:", e);
    showToast(e?.message ?? "Failed to dismiss notification", "error");
    return false;
  }
}

export async function updateNotification(id: string, changes: Partial<Notification>): Promise<boolean> {
  try {
    await wt_updateNotification(id, changes);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] updateNotification failed:", e);
    showToast(e?.message ?? "Failed to update notification", "error");
    return false;
  }
}

const waiting = (slug: string | undefined, text: string) => getCache().notifications.find(n => !n.dismissed && !n.sent && n.applicationSlug === slug && n.generatedContent === text);
/** A draft changed on another screen: its copy in the inbox changes too, so the two never differ. */
export function changeWaitingDraft(slug: string | undefined, before: string, after: string): void { const n = waiting(slug, before); if (n) void updateNotification(n.id, { generatedContent: after }); }
export function waitingDraftSent(slug: string | undefined, ...texts: string[]): void { const n = texts.map(t => waiting(slug, t)).find(Boolean); if (n) void updateNotification(n.id, { sent: true, sentAt: new Date().toISOString(), dismissed: true }); }

export function markSent(id: string): Promise<boolean> {
  return updateNotification(id, { sent: true, sentAt: new Date().toISOString() });
}

/** One reminder per job. After a message it names who was written to; after an application it says so. */
export function scheduleFollowUp(applicationSlug: string, company: string, role: string, daysFromNow = 7, wroteTo?: { name?: string }): void {
  const due = new Date(); due.setDate(due.getDate() + daysFromNow);
  for (const n of getCache().notifications.filter(n => n.type === "followup_reminder" && !n.dismissed && n.applicationSlug === applicationSlug)) void updateNotification(n.id, { dismissed: true });
  void addNotification({
    type: "followup_reminder",
    title: `Follow up: ${company}`,
    body: wroteTo ? `${daysFromNow} days ago you wrote to ${wroteTo.name?.trim() || "someone"} at ${company} about ${role}. No answer yet? One short, friendly line is fine.` : `${daysFromNow} days ago you applied to ${role} at ${company}. Time for a short note?`,
    applicationSlug, company, role, dueAt: due.toISOString(),
  }).catch(() => showToast("The reminder could not be saved.", "error"));
}

export function queueDM(
  applicationSlug: string,
  company: string,
  role: string,
  generatedContent: string,
  contact?: { name: string; linkedinUrl?: string; contactId?: string },
  toCheck?: string[]
): Promise<string> {
  return addNotification({
    type: "pending_dm",
    title: contact ? `Send LinkedIn DM to ${contact.name}, ${company}` : `Send LinkedIn DM, ${company}`,
    body: `Review and confirm before sending your DM for the ${role} role at ${company}.`,
    applicationSlug,
    company,
    role,
    generatedContent,
    ...(toCheck?.length ? { toCheck } : {}),
    contactName: contact?.name,
    contactLinkedIn: contact?.linkedinUrl,
    contactId: contact?.contactId,
  });
}

export function queueReferralDM(
  applicationSlug: string,
  company: string,
  role: string,
  generatedContent: string,
  contact: { name: string; linkedinUrl?: string; contactId?: string },
  toCheck?: string[]
): Promise<string> {
  return addNotification({
    type: "pending_referral_dm",
    title: `Referral DM to ${contact.name}, ${company}`,
    body: `Review and send a referral request to ${contact.name} for the ${role} role.`,
    applicationSlug,
    company,
    role,
    generatedContent,
    ...(toCheck?.length ? { toCheck } : {}),
    contactName: contact.name,
    contactLinkedIn: contact.linkedinUrl,
    contactId: contact.contactId,
  });
}

export function queueOutreach(
  applicationSlug: string,
  company: string,
  role: string,
  generatedContent: string,
  contact?: { name: string; email?: string; linkedinUrl?: string; contactId?: string },
  toCheck?: string[]
): Promise<string> {
  return addNotification({
    type: "pending_outreach",
    title: contact ? `Send HM Outreach to ${contact.name}, ${company}` : `Send HM Outreach, ${company}`,
    body: `Review and send your outreach email for the ${role} role.`,
    applicationSlug,
    company,
    role,
    generatedContent,
    ...(toCheck?.length ? { toCheck } : {}),
    contactName: contact?.name,
    contactEmail: contact?.email,
    contactLinkedIn: contact?.linkedinUrl,
    contactId: contact?.contactId,
  });
}

export function queueCEOEmail(
  applicationSlug: string,
  company: string,
  role: string,
  generatedContent: string,
  contact?: { name: string; email?: string; linkedinUrl?: string; contactId?: string },
  toCheck?: string[]
): Promise<string> {
  return addNotification({
    type: "pending_ceo_email",
    title: contact ? `CEO Cold Email to ${contact.name}, ${company}` : `CEO Cold Email, ${company}`,
    body: `Review and send your cold email to the CEO of ${company}.`,
    applicationSlug,
    company,
    role,
    generatedContent,
    ...(toCheck?.length ? { toCheck } : {}),
    contactName: contact?.name,
    contactEmail: contact?.email,
    contactLinkedIn: contact?.linkedinUrl,
    contactId: contact?.contactId,
  });
}

export function getUnreadCount(): number {
  const now = new Date().toISOString();
  return getCache().notifications.filter(
    n => !n.dismissed && !n.sent && (!n.dueAt || n.dueAt <= now)
  ).length;
}
