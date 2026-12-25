"use client";

import { useState } from "react";

/** Asks for an invite. Shown on the front page to people who came without one. */
export function WaitForm() {
  const [email, setEmail] = useState("");
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await fetch("/api/waitlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, site }) }), d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "That did not work. Try again.");
      setDone(true);
    } catch (x) { setError(x instanceof TypeError ? "Could not reach the server. Try again." : (x as Error).message); } finally { setBusy(false); }
  };
  if (done) return <p role="status"><b>You are on the list.</b> We will write to {email} when there is a place.</p>;
  return (
    <form className="stack tight wait-form" onSubmit={send}>
      <label className="field"><span>Your email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={200} autoComplete="email" /></label>
      <input className="unseen" type="text" name="site" value={site} onChange={e => setSite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <button className="btn main big" disabled={busy}>{busy ? "One moment..." : "Ask for an invite"}</button>
      {error && <p className="is-bad" role="alert">{error}</p>}
      <small>Used only to send you an invite. It leaves this list when you join.</small>
    </form>
  );
}
