"use client";

import { useEffect, useState } from "react";

type Info = { email: string; owner: boolean; usage: { limited: boolean; aiUsd: number; aiLimit: number; searches: number; searchLimit: number } };

/** Where the data is, today's allowance, and deleting the account. */
export function AccountBox() {
  const [info, setInfo] = useState<Info | null>(null);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetch("/api/account").then(r => r.json()).then(d => setInfo(d.usage ? d : null)).catch(() => {}); }, []);
  const remove = async () => {
    setBusy(true); setError("");
    const res = await fetch("/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
    const d = await res.json().catch(() => ({}));
    if (res.ok) { window.location.href = "/login/"; return; }
    setError(d.error ?? "Could not delete the account"); setBusy(false);
  };
  const text = { fontSize: "1rem", color: "var(--text-secondary)", lineHeight: 1.55 } as const;
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 24 }}>
      <div className="label" style={{ marginBottom: 12 }}>Your data</div>
      <p style={text}>
        Your profile, jobs, contacts and messages are stored on the server this app runs on{info && !info.owner ? ", which belongs to the person who invited you. Nobody else using the app can see them, but whoever runs the server could" : ""}. Parts of them are sent to AI and search services to do what you ask, such as scoring a job or writing a message.
      </p>
      {info?.usage.limited && <p style={{ ...text, marginTop: 10 }}>Today: AI ${info.usage.aiUsd.toFixed(2)} of ${info.usage.aiLimit.toFixed(2)}, web searches {info.usage.searches} of {info.usage.searchLimit}.</p>}
      {info && <NewPassword />}
      {info && !info.owner && (asking ? (
        <div style={{ marginTop: 14 }}>
          <p style={{ ...text, marginBottom: 8 }}>This deletes your account and everything stored for you. It cannot be undone; safety copies of the whole server are overwritten within 14 days. Export your data first if you want a copy.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input type="password" aria-label="Your password" placeholder="Your password" value={password} onChange={e => setPassword(e.target.value)} style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: "var(--radius)", background: "transparent" }} />
            <button className="btn" style={{ borderColor: "var(--error)", color: "var(--error)" }} onClick={remove} disabled={busy || !password}>{busy ? "Deleting..." : "Delete everything"}</button>
            <button className="btn" onClick={() => { setAsking(false); setPassword(""); setError(""); }}>Cancel</button>
          </div>
          {error && <div role="alert" style={{ color: "var(--error)", fontSize: "0.9rem", marginTop: 8 }}>{error}</div>}
        </div>
      ) : <button className="btn" style={{ marginTop: 14 }} onClick={() => setAsking(true)}>Delete my account</button>)}
    </div>
  );
}

function NewPassword() {
  const [open, setOpen] = useState(false), [password, setPassword] = useState(""), [next, setNext] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setNote(null);
    try {
      const r = await fetch("/api/account", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, next }) }), d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "That did not work. Try again.");
      setNote({ ok: true, text: "Changed. Your other devices were signed out." }); setPassword(""); setNext(""); setOpen(false);
    } catch (x) { setNote({ ok: false, text: (x as Error).message }); } finally { setBusy(false); }
  };
  return <div className="stack tight" style={{ marginTop: 14 }}>
    {open ? <form className="stack tight" onSubmit={save}><div className="two"><label className="field"><span>Password now</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" /></label><label className="field"><span>New password</span><input type="password" value={next} onChange={e => setNext(e.target.value)} minLength={8} required autoComplete="new-password" /></label></div><div className="line"><button className="btn small main" disabled={busy}>{busy ? "Saving..." : "Save the new password"}</button><button type="button" className="btn small" onClick={() => setOpen(false)}>Cancel</button></div></form> : <p><button className="btn small" onClick={() => setOpen(true)}>Change my password</button></p>}
    {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? "is-good" : "is-bad"}>{note.text}</p>}
  </div>;
}
