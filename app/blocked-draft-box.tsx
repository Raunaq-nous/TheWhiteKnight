"use client";

import { useState } from "react";
import type { Application } from "../lib/store";
import { showToast } from "../lib/toast";

/**
 * A draft that was NOT staged because it still contained a forbidden term
 * (or the reviewer failed it on confidentiality): the term, and the draft to
 * edit. RE-STAGE runs the same substitution and gate again; nothing is sent.
 */
export function BlockedDraftBox({ app, onChanged }: { app: Application; onChanged: (changes: Partial<Application>) => void }) {
  const blocked = app.blockedDraft;
  const [text, setText] = useState(blocked?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!blocked) return null;

  const restage = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/approvals/restage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ applicationId: app.id, text }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error ?? `Re-stage failed (${res.status})`); return; }
      showToast("Draft staged for your approval", "ok");
      onChanged({ blockedDraft: null, nextAction: "Review the staged draft and approve" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--error, #e55)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
      <div className="label" style={{ color: "var(--error, #e55)", marginBottom: 6 }}>{blocked.kind.toUpperCase()} NOT STAGED: CONFIDENTIALITY</div>
      <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", color: "var(--text-secondary)", marginBottom: 8 }}>
        {blocked.reason}{blocked.terms.length ? ` Term(s): ${blocked.terms.join(", ")}.` : ""}
      </div>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={10}
        style={{ width: "100%", padding: 10, background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.8125rem", borderRadius: 4 }} />
      {error && <div style={{ color: "var(--error, #e55)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", marginTop: 6 }}>{error}</div>}
      <button className="btn btn-primary" style={{ marginTop: 8, fontSize: "0.75rem", padding: "6px 14px" }} disabled={busy || !text.trim()} onClick={restage}>
        {busy ? "CHECKING..." : "RE-STAGE FOR APPROVAL"}
      </button>
    </div>
  );
}
