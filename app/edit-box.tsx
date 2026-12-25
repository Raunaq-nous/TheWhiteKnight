"use client";

import { useState } from "react";
import { getModelSettings } from "../lib/model-settings";
import { recordFeedback } from "../lib/feedback";
import type { RefineKind, Refined } from "../lib/server/services/refine-service";

const provider = () => { const s = getModelSettings(); return s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined; };
export async function changeDraft(x: { kind: RefineKind; text: string; instruction: string; appId?: string; about?: string }): Promise<Refined> {
  const r = await fetch("/api/refine", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...x, providerSettings: provider() }) }), d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Could not make that change. Try again.");
  recordFeedback({ kind: "draft_edit", artifact: x.kind, instruction: x.instruction });
  return d;
}

const IDEAS = ["Make it shorter", "Less formal", "Say why this company", "Stronger first line"];

/**
 * "What should change?": say it in your own words and the draft changes.
 * `change` does the work and returns a line to show, if any. The parent keeps
 * the draft and its older versions.
 */
export function EditBox({ change, undo, ideas = IDEAS, busy: locked }: { change: (instruction: string) => Promise<string | void>; undo?: () => void; ideas?: string[]; busy?: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const go = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); setNote(null);
    try { const said = await change(text.trim()); setText(""); setNote({ ok: true, text: said || "Changed. Read it again." }); } catch (e) { setNote({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div className="well stack tight edit-box">
      <div className="line apart"><h4>What should change?</h4>{undo && <button type="button" className="btn small" onClick={() => { undo(); setNote({ ok: true, text: "The version before is back." }); }} disabled={busy}>Undo</button>}</div>
      <textarea rows={2} value={text} onChange={e => setText(e.target.value)} disabled={busy || locked} maxLength={2000} aria-label="What should change?" placeholder="Say it in your own words"
        onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void go(); } }} />
      <div className="line">{ideas.map(i => <button key={i} type="button" className="chip" disabled={busy || locked} onClick={() => setText(t => (t.trim() ? `${t.trim().replace(/[.,;]$/, "")}. ${i}` : i))}>{i}</button>)}</div>
      <p><button type="button" className="btn small main" onClick={go} disabled={!text.trim() || busy || locked}>{busy ? "Changing..." : "Change it"}</button></p>
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? "is-good" : "is-bad"}>{note.text}</p>}
    </div>
  );
}
