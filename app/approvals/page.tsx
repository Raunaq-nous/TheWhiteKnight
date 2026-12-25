"use client";
import { EvaluationPanel } from "../evaluation-panel";
import type { ArtifactEvaluation } from "../../lib/evaluation";

import { useEffect, useState, useCallback } from "react";
import { Header, Footer } from "../components";
import { MailButtons } from "../mail-buttons";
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
    return `Auto-staged: ${p.company ?? "Unknown"} — ${p.role ?? "Unknown role"} (score ${score}, ${p.recommendation})`;
  }
  if (item.action.kind === "recordSend" && p?.channel === "email") return `Email to ${p.to ?? "someone"}`;
  if (item.action.kind === "follow_up_draft" && p) {
    return `Follow-up draft ready${p.note ? `: ${p.note}` : ""}`;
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

  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    try {
      await onDecide(item.id, decision, reason);
    } finally {
      setBusy(false);
    }
  };

  const message = messageOf(item), job = getApplications().find(a => a.id === item.action.applicationId);
  const isPending = item.status === "pending" && !item.expired;

  return (
    <div
      className={`panel${item.expired ? " off" : ""}`}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div>
          <h3 style={{ marginBottom: 6 }}>
            {summaryFor(item) ?? item.action.kind}
          </h3>
          {item.action.applicationId && (
            <div className="card-role" style={{ fontSize: "0.9rem" }}>
              {job ? `${job.role}, ${job.company}` : "A job no longer on your wall"}
            </div>
          )}
          {/* The independent review of a staged draft, so a FAIL is seen before approving. */}
          <EvaluationPanel evaluation={item.action.payload?.evaluation as ArtifactEvaluation | null | undefined} compact />
          <div className="line" style={{ marginTop: 4 }}>
            <span className="label">
              {item.expired ? "Expired" : item.status === "pending" ? "Waiting for you" : item.status}
            </span>
            <span style={{ color: "var(--text-tertiary)", fontSize: "0.9rem" }}>
              {fmt(item.createdAt)}
            </span>
            {item.expiresAt && (
              <span style={{ color: "var(--text-tertiary)", fontSize: "0.9rem" }}>
                expires {fmt(item.expiresAt)}
              </span>
            )}
          </div>
        </div>
        {isPending && (
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            <button
              className="btn btn-primary"
              style={{ fontSize: "0.9rem", padding: "4px 10px" }}
              disabled={busy}
              onClick={() => decide("approve")}
            >
              Approve
            </button>
            <button
              className="btn"
              style={{ fontSize: "0.9rem", padding: "4px 10px" }}
              disabled={busy}
              onClick={() => decide("reject")}
            >
              Reject
            </button>
          </div>
        )}
      </div>
      {message && <div className="well stack tight" style={{ marginTop: 12 }}>{message.subject && <b>{message.subject}</b>}<pre>{message.text}</pre></div>}
      {isPending && message && item.action.kind === "follow_up_draft" && <div style={{ marginTop: 12 }}><MailButtons draft={message.text} appId={item.action.applicationId} hasResume={!!job?.resumeContent} onSent={() => { void noteSent(item.action.applicationId, "follow-up", job?.company); void decide("approve"); }} /></div>}
      {isPending && (
        <input
          className="input"
          data-testid="approval-reason"
          style={{ marginTop: 8, fontSize: "0.9rem", width: "100%" }}
          placeholder="Reason (optional): what made you approve or reject this? Feeds the playbook."
          maxLength={400}
          value={reason}
          onChange={e => setReason(e.target.value)}
        />
      )}
    </div>
  );
}

export default function ApprovalsPage() {
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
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
      alert(data.error ?? `Request failed (${res.status})`);
      return;
    }
    const done = await res.json().catch(() => ({})) as { note?: string };
    setNote(done.note ?? "");
    await load();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <Header />
      <main className="page">
        {note && <p className="say good" role="status" style={{ marginBottom: 18 }}>{note}</p>}
        <div className="section-header">
          <span className="section-title">Pending approvals</span>
          <button className="btn" style={{ fontSize: "0.9rem" }} onClick={load}>
            Refresh
          </button>
        </div>

        {loading && <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>Loading...</p>}
        {error && <p style={{ color: "var(--error, #e55)", fontSize: "0.9rem" }}>{error}</p>}

        {!loading && items.length === 0 && (
          <div className="empty-state">
            <p>No pending approvals</p>
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
          {items.map(item => (
            <ApprovalCard key={item.id} item={item} onDecide={handleDecide} />
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
