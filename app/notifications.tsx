"use client";

import { Thing } from "./components";
import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  getNotifications,
  dismissNotification,
  updateNotification,
  markSent,
  scheduleFollowUp,
  Notification,
} from "../lib/notifications";
import { getIntegrationSettings } from "../lib/integration-settings";
import { markContacted } from "../lib/contacts-store";
import { getApplication } from "../lib/store";
import { showToast } from "../lib/toast";
import { splitDraft } from "../lib/mail-message";
import { noteSent } from "../lib/results-client";
import type { MessageKind } from "../lib/results";
import { MailButtons } from "./mail-buttons";

const TYPE_LABELS: Record<string, string> = {
  pending_dm: "DM",
  pending_referral_dm: "Referral DM",
  pending_outreach: "Note to the hiring manager",
  pending_ceo_email: "CEO email",
  followup_reminder: "Follow up",
  interview_reminder: "Interview",
  offer_deadline: "Deadline",
  info: "Info",
};

const EMAIL_TYPES = new Set(["pending_outreach", "pending_ceo_email"]);
const LINKEDIN_TYPES = new Set(["pending_dm", "pending_referral_dm"]);

function textToHtml(text: string): string {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!DOCTYPE html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#222;max-width:600px">${escaped.split(/\n\n+/).map(p => `<p>${p.replace(/\n/g, "<br/>")}</p>`).join("")}</body></html>`;
}

function isDue(n: Notification): boolean {
  if (n.sent || n.dismissed) return false;
  if (!n.dueAt) return true;
  return n.dueAt <= new Date().toISOString();
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [notifs, setNotifs] = useState<Notification[]>([]);
  const [count, setCount] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ id: string; text: string; kind: "ok" | "err" } | null>(null);

  const refresh = useCallback(() => {
    const all = getNotifications().filter(isDue);
    setNotifs(all);
    setCount(all.length);
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener("careeros-notif-change", refresh);
    const interval = setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener("careeros-notif-change", refresh);
      clearInterval(interval);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  const dismiss = (id: string) => { dismissNotification(id); refresh(); };

  const appOf = (n: Notification) => (n.applicationSlug ? getApplication(n.applicationSlug) : undefined);
  // The person sent it from their own Gmail: note it, and remind them in five days.
  const KIND_OF: Partial<Record<Notification["type"], MessageKind>> = { pending_outreach: "email", pending_ceo_email: "ceo", pending_dm: "linkedin", pending_referral_dm: "referral" };
  const note = (n: Notification) => { const kind = KIND_OF[n.type]; if (kind) void noteSent(appOf(n)?.id, kind, n.contactName ?? n.contactEmail); };
  const sentByHand = (n: Notification) => {
    note(n);
    markSent(n.id);
    if (n.contactId) markContacted(n.contactId);
    if (n.applicationSlug && n.company && n.role) scheduleFollowUp(n.applicationSlug, n.company, n.role, 5);
    refresh();
  };

  const startEdit = (n: Notification) => {
    setEditingId(n.id);
    setEditText(n.generatedContent ?? "");
  };

  const saveEdit = (id: string) => {
    updateNotification(id, { generatedContent: editText });
    setEditingId(null);
    refresh();
  };

  const copyAndOpenLinkedIn = async (n: Notification) => {
    if (!n.generatedContent) return;
    try {
      await navigator.clipboard.writeText(n.generatedContent);
      setStatusMsg({ id: n.id, text: "Copied. Opening LinkedIn...", kind: "ok" });
      if (n.contactLinkedIn) {
        window.open(n.contactLinkedIn, "_blank", "noopener,noreferrer");
      } else {
        window.open("https://www.linkedin.com/feed/", "_blank");
      }
      markSent(n.id);
      note(n);
      if (n.contactId) markContacted(n.contactId);
      setTimeout(() => { setStatusMsg(null); refresh(); }, 1500);
    } catch (e: any) {
      setStatusMsg({ id: n.id, text: `Copy failed: ${e.message}`, kind: "err" });
    }
  };

  // Stages the outreach email as a "recordSend" approval instead of sending it
  // directly. Nothing goes out until a human approves it on /approvals — same
  // gated path the MCP tools and follow-up service use.
  const stageEmailForApproval = async (n: Notification) => {
    if (!n.generatedContent) return;
    const integ = getIntegrationSettings();
    if (!integ.resendApiKey || !integ.senderEmail) {
      setStatusMsg({ id: n.id, text: "Configure Resend + sender email in Settings.", kind: "err" });
      return;
    }
    if (!n.contactEmail) {
      setStatusMsg({ id: n.id, text: "No recipient email on this contact.", kind: "err" });
      return;
    }
    const mail = splitDraft(n.generatedContent, n.generatedSubject);
    if (!mail.subject) {
      setStatusMsg({ id: n.id, text: "Give it a subject first: press Edit and start with \"Subject: ...\".", kind: "err" });
      return;
    }
    setSendingId(n.id);
    try {
      const application = n.applicationSlug ? getApplication(n.applicationSlug) : undefined;
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "recordSend",
          applicationId: application?.id,
          payload: {
            channel: "email",
            to: n.contactEmail,
            subject: mail.subject,
            html: textToHtml(mail.text),
            text: mail.text,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to stage for approval");
      dismissNotification(n.id);
      setStatusMsg({ id: n.id, text: "Ready. Approve it under The wall, To approve.", kind: "ok" });
      setTimeout(() => { setStatusMsg(null); refresh(); }, 2000);
    } catch (e: any) {
      setStatusMsg({ id: n.id, text: e.message, kind: "err" });
      showToast(e.message ?? "Failed to stage send for approval", "error");
    } finally {
      setSendingId(null);
    }
  };

  return (
    <>
      <button onClick={() => setOpen(o => !o)} className="round" aria-label={`Inbox, ${count} waiting`} title="Inbox" aria-expanded={open}>
        <svg viewBox="0 0 20 20" width="21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M2.500 11.500 5 4h10l2.500 7.500V16h-15zM2.500 11.500H7l1 2h4l1-2h4.500" /></svg>
        {count > 0 && <b>{count > 9 ? "9+" : count}</b>}
      </button>

      {open && createPortal(
        <>
          <div onClick={() => setOpen(false)} className="veil" />
          <section className="inbox stack" role="dialog" aria-label="Inbox">
            <div className="line apart">
              <h2>Inbox{count > 0 ? `, ${count} waiting` : ""}</h2>
              <button onClick={() => setOpen(false)} className="btn small" autoFocus>Close</button>
            </div>
            <p className="fine">Drafts and reminders wait here. Nothing goes out by itself: you send each one.</p>

            {notifs.length === 0 ? (
               <div className="wallpaper empty"><Thing name="rope" /><h3>Nothing is waiting</h3></div>
            ) : notifs.map(n => {
              const isLinkedIn = LINKEDIN_TYPES.has(n.type);
              const isEmail = EMAIL_TYPES.has(n.type);
              const editing = editingId === n.id;
              const status = statusMsg?.id === n.id ? statusMsg : null;
              return (
                <article key={n.id} className="panel stack tight">
                  <div className="line apart"><span className="tag">{TYPE_LABELS[n.type] ?? n.type}</span><button onClick={() => dismiss(n.id)} className="btn small plain">Dismiss</button></div>
                  <h3>{n.title}</h3>
                  {n.contactEmail && <small>To {n.contactEmail}</small>}
                  <p>{n.body}</p>
                  {n.generatedContent && !editing && <pre className="well scroll" style={{ maxHeight: 220 }}>{n.generatedContent}</pre>}
                  {editing && <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={10} aria-label="Edit the draft" />}
                  {status && <p role="status" className={status.kind === "ok" ? "is-good" : "is-bad"}>{status.text}</p>}
                  {isEmail && n.generatedContent && !editing && <MailButtons to={n.contactEmail} draft={n.generatedContent} appId={appOf(n)?.id} hasResume={!!appOf(n)?.resumeContent} onSent={() => sentByHand(n)} />}
                  <div className="line">
                    {editing ? (
                      <>
                        <button onClick={() => saveEdit(n.id)} className="btn small main">Save</button>
                        <button onClick={() => setEditingId(null)} className="btn small">Cancel</button>
                      </>
                    ) : (
                      <>
                        {isLinkedIn && n.generatedContent && <button onClick={() => copyAndOpenLinkedIn(n)} className="btn small main">Copy and open LinkedIn</button>}
                        {isEmail && n.generatedContent && getIntegrationSettings().resendApiKey && <button onClick={() => stageEmailForApproval(n)} disabled={sendingId === n.id} className="btn small">{sendingId === n.id ? "Moving..." : "Send for approval"}</button>}
                        {n.generatedContent && <button onClick={() => startEdit(n)} className="btn small">Edit</button>}
                        {n.applicationSlug && <Link href={`/application/?slug=${n.applicationSlug}`} onClick={() => setOpen(false)} className="btn small">Open the job</Link>}
                        <button onClick={() => dismiss(n.id)} className="btn small">Done</button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        </>, document.body)}
    </>
  );
}
