"use client";

import { useEffect, useState } from "react";

/** Connects the person's own Gmail with an app password, so messages can be saved to their drafts. */
export function GmailBox() {
  const [v, setV] = useState<{ connected: boolean; address: string | null } | null>(null);
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { fetch("/api/mail/gmail").then(r => (r.ok ? r.json() : null)).then(setV).catch(() => {}); }, []);
  const send = async (init: RequestInit) => {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/mail/gmail", init), d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "That did not work");
      setV(d); setPassword("");
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  if (!v) return null;
  return (
    <section className="panel pad stack" id="gmail" style={{ scrollMarginTop: 90 }}>
      <div className="line apart"><h2>Your Gmail</h2><span className={`tag ${v.connected ? "is-good" : ""}`}>{v.connected ? `Connected: ${v.address}` : "Not connected"}</span></div>
      <p>You can press <b>Open in Gmail</b> on any email without connecting anything. Connecting adds two buttons: <b>Send now</b>, which sends that one email from your Gmail when you press it, and <b>Save to my drafts</b>. Both can attach your resume. The app never sends anything by itself.</p>
      {error && <p className="say bad" role="alert">{error}</p>}
      {v.connected ? <p><button className="btn" disabled={busy} onClick={() => send({ method: "DELETE" })}>Disconnect Gmail</button></p> : (
        <form className="stack tight" onSubmit={e => { e.preventDefault(); void send({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address, password }) }); }}>
          <ol className="stack tight" style={{ listStyle: "decimal", paddingLeft: 22 }}>
            <li>Turn on 2-Step Verification in your Google account, if it is off.</li>
            <li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">Google&apos;s app passwords page</a> and make one called Career OS. Google shows 16 letters, once.</li>
            <li>Put them here. A work or college account may not allow this; then use Open in Gmail.</li>
          </ol>
          <div className="two">
            <label className="field"><span>Gmail address</span><input type="email" value={address} onChange={e => setAddress(e.target.value)} autoComplete="off" required /></label>
            <label className="field"><span>App password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" required /></label>
          </div>
          <p className="fine">An app password can open your whole mailbox, so this matters: it is stored locked on the server this app runs on, this app uses it only to add drafts and to send what you press Send on, and you can cancel it at any time on that same Google page.</p>
          <p><button className="btn main" disabled={busy || !address || !password}>{busy ? "Checking with Gmail..." : "Connect"}</button></p>
        </form>)}
    </section>
  );
}
