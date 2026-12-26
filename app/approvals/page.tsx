"use client";
import { EvaluationPanel } from "../evaluation-panel";
import type { ArtifactEvaluation } from "../../lib/evaluation";

import { useEffect, useState, useCallback } from "react";
import { Header, Footer } from "../components";
import { MessageBox } from "../message-box";
import { joinDraft, splitDraft } from "../../lib/mail-message";
import { noteSent } from "../../lib/results-client";
import { getApplications } from "../../lib/store";

type ApprovalItem = {
  id: string;
  action: { kind: string; applicationId?: string; payload?: Record<string, unknown> };
  status: string;
  expiresAt: string | null;
  expired: boolean;
  createdAt: string;
  resolvedAt: string | null;
};

function fmt(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

// Known kinds get a human-readable summary line instead of the raw kind
// string; anything else falls back to showing the kind as-is.
function summaryFor(item: ApprovalItem): string | null {
  const p = item.action.payload;
  if (item.action.kind === "auto_staged_job" && p) {
    const score = typeof p.score === "number" ? p.score.toFixed(1) : p.score;
    return `A job prepared for you, fit ${score}`;
  }
  if (item.action.kind === "recordSend" && (p?.channel === "email" || p?.channel === "gmail_send")) return `Email to ${p.to ?? "someone"}`;
  if (item.action.kind === "follow_up_draft" && p) {
    return `A follow-up to send${p.note ? `: ${p.note}` : ""}`;
  }
  return null;
}

/** The words this approval is about. What is approved is always shown in full. */
function messageOf(item: ApprovalItem): { subject?: string; text: string } | null {
  const p = item.action.payload ?? {}, d = p.draft as { text?: unknown; content?: unknown } | string | undefined;
  const text = [p.text, typeof d === "string" ? d : d?.text ?? d?.content, p.coverLetter, p.message, p.content].find(x => typeof x === "string" && x.trim());
  return text ? { subject: typeof p.subject === "string" ? p.subject : undefined, text: text as string } : null;
}

function ApprovalCard({
  item,
  onDecide,
}: {
  item: ApprovalItem;
  onDecide: (id: string, decision: "approve" | "reject", reason: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [changed, setChanged] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);

  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    try {
      await onDecide(item.id, decision, reason);
    } finally {
      setBusy(false);
    }
  };

  const message = messageOf(item), job = getApplications().find(a => a.id === item.action.applicationId);
  const boss = job?.peopleSet?.hiringManager ?? undefined;
  const kind = item.action.kind, retry = item.status === "approved", open = (item.status === "pending" || retry) && !item.expired;
  const byHand = kind === "follow_up_draft", email = kind === "recordSend" && (item.action.payload?.channel === "email" || item.action.payload?.channel === "gmail_send");
  const sent = () => { void noteSent(item.action.applicationId, byHand ? "follow-up" : "email", job?.company); void decide("approve"); };

  return (
    <article className={`panel stack tight${item.expired ? " off" : ""}`}>
      <div>
        <h3>{summaryFor(item) ?? kind}</h3>
        {item.action.applicationId && <p>{job ? `${job.role}, ${job.company}` : "A job no longer on your wall"}</p>}
        <p className="fine">{item.expired ? "Expired" : retry ? "You approved this, but it did not go out" : "Waiting for you"}. Made {fmt(item.createdAt)}{item.expiresAt ? `, ${item.expired ? "ended" : "ends"} ${fmt(item.expiresAt)}` : ""}.</p>
      </div>
      {/* The independent review of a staged draft, so a FAIL is seen before approving. */}
      <EvaluationPanel evaluation={item.action.payload?.evaluation as ArtifactEvaluation | null | undefined} compact />
      {message && open && (byHand || email) ? <MessageBox kind="email" draft={joinDraft(message.subject || splitDraft(message.text).subject || (job ? `Following up: ${job.role}` : "Following up"), splitDraft(message.text).text)} to={email ? String(item.action.payload?.to ?? "") : boss?.email} name={typeof item.action.payload?.contactName === "string" ? item.action.payload.contactName : boss?.name} appId={item.action.applicationId} hasResume={!!job?.resumeContent} onChange={d => setChanged(d)} onTo={t => setTo(t)} onSent={() => { void noteSent(item.action.applicationId, byHand ? "follow-up" : "email", job?.company); void decide(byHand ? "approve" : "reject"); }} />
        : message && <div className="well stack tight">{message.subject && <b>{message.subject}</b>}<pre>{message.text}</pre></div>}
      {(changed !== null || to !== null) && email && <p className="say">You changed this message or its address. Approving would send the first version, so that is off. To send yours, open it in Gmail, then press I sent it myself.</p>}
      {open && <>
        <label className="field"><span>Why? <small>Optional. It learns from this.</small></span><input data-testid="approval-reason" maxLength={400} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <div className="line">
          {byHand ? <button className="btn main" disabled={busy} onClick={sent}>I have sent it</button> : <button className="btn main" disabled={busy || ((changed !== null || to !== null) && email)} onClick={() => decide("approve")}>{kind === "auto_staged_job" ? "Keep this job" : retry ? "Try again" : "Approve"}</button>}
          {(retry || changed !== null || to !== null) && email && <button className="btn" disabled={busy} onClick={() => { void noteSent(item.action.applicationId, "email", job?.company); void decide("reject"); }}>I sent it myself</button>}
          <button className="btn" disabled={busy} onClick={() => decide("reject")}>{byHand ? "Do not send" : kind === "auto_staged_job" ? "Skip it" : "Reject"}</button>
        </div>
      </>}
    </article>
  );
}

export default function ApprovalsPage() {
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/approvals?status=pending");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json() as { approvals: ApprovalItem[] };
      setItems(data.approvals);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleDecide = async (id: string, decision: "approve" | "reject", reason: string) => {
    const res = await fetch(`/api/approvals/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason: reason.trim() || undefined }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { error?: string };
      setNote(""); setError(data.error ?? `That did not work (${res.status}). Try again.`);
      await load(); window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const done = await res.json().catch(() => ({})) as { note?: string };
    setError(null); setNote(decision === "reject" ? "Taken off the list. Nothing was sent." : done.note ?? "");
    await load();
  };

  return (
    <>
      <Header />
      <main className="page slim stack">
        {note && <p className="say good" role="status">{note}</p>}
        {error && <p className="say bad" role="alert">{error}</p>}
        <div className="line apart"><h2>{items.length ? `${items.length} waiting` : loading ? "Looking..." : "Nothing is waiting"}</h2><button className="btn small" onClick={() => { setError(null); void load(); }}>Look again</button></div>
        {!loading && !items.length && <p>Drafts and prepared jobs appear here before anything happens with them.</p>}
        {items.map(item => <ApprovalCard key={item.id} item={item} onDecide={handleDecide} />)}
      </main>
      <Footer />
    </>
  );
}
