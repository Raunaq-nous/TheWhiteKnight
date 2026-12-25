"use client";

import { useEffect, useState } from "react";
import { splitDraft } from "../lib/mail-message";

let asked: Promise<boolean> | null = null;
/** Whether Gmail is connected, asked once per page. */
const connected = () => (asked ??= fetch("/api/mail/gmail").then(r => (r.ok ? r.json() : null)).then(d => !!d?.connected).catch(() => { asked = null; return false; }));

/** One email draft into the person's own Gmail: opened there ready to send, or saved in their drafts. The app never sends it. */
export function MailButtons({ to, draft, appId, hasResume, onSent }: { to?: string; draft: string; appId?: string; hasResume?: boolean; onSent?: () => void }) {
  const [canSave, setCanSave] = useState(false);
  const [resume, setResume] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { void connected().then(setCanSave); }, []);
  useEffect(() => { setNote(null); }, [draft, to]);

  const go = async (how: "opened" | "draft") => {
    setBusy(how); setNote(null);
    // Opened at once, so the browser sees it as this press and does not block it.
    const tab = how === "opened" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    try {
      const r = await fetch("/api/mail/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...splitDraft(draft), to: to ?? "", appId, resume: how === "draft" && resume, how }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "That did not work. Try again.");
      if (how === "opened") { if (tab) tab.location.href = d.link; else throw new Error("Your browser blocked the new tab. Allow it for this site and press again."); }
      const before = d.lastWrote ? ` You last wrote to them on ${new Date(d.lastWrote).toLocaleDateString()}.` : "";
      setNote({ ok: true, text: `${how === "opened" ? "Opened in Gmail. Read it there and press Send." : d.already ? "This one is already in your Gmail drafts." : "It is in your Gmail drafts. Read it there and press Send."}${to ? "" : " Add their address first."}${before}` });
    } catch (e) { tab?.close(); setNote({ ok: false, text: (e as Error).message }); } finally { setBusy(""); }
  };

  return (
    <div className="stack tight">
      <div className="line">
        {canSave && <button className="btn small main" onClick={() => go("draft")} disabled={!!busy}>{busy === "draft" ? "Saving..." : "Save to my Gmail drafts"}</button>}
        <button className={`btn small${canSave ? "" : " main"}`} onClick={() => go("opened")} disabled={!!busy}>{busy === "opened" ? "Opening..." : "Open in Gmail"}</button>
        {canSave && hasResume && <label className="check"><input type="checkbox" checked={resume} onChange={e => setResume(e.target.checked)} />Attach my resume to the draft</label>}
      </div>
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? "is-good" : "is-bad"}>{note.text}</p>}
      {note?.ok && onSent && <p><button className="btn small" onClick={onSent}>I have sent it</button></p>}
    </div>
  );
}
