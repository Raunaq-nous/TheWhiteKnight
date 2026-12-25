"use client";

import { useEffect, useState } from "react";
import { MessageBox } from "../message-box";
import { inviteLink } from "../../lib/invite";
import type { Waiting as Person } from "../../lib/server/waitlist";

/** Who asked for an invite on the front page. The owner lets in the next few, and sends each invite. */
export function Waiting({ from }: { from: string }) {
  const [v, setV] = useState<{ waiting: number; invited: Person[]; next: Person[] } | null>(null);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const call = async (body?: object) => {
    setBusy(true); setError("");
    try { const r = await fetch("/api/admin/waitlist", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined); if (r.ok) setV(await r.json()); else if (r.status !== 403) throw new Error(); } catch { setError("That did not work. Try again."); } finally { setBusy(false); }
  };
  useEffect(() => { void call(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  if (!v) return error ? <p className="say bad" role="alert">{error}</p> : null;
  const draft = (code: string) => `Subject: Your invite is ready\n\nHello,\n\nYou asked for an invite. Here it is:\n\n${inviteLink(window.location.origin, code, "", from)}\n\nThe link works once and is only for you. Setup takes about 10 minutes; have your resume ready.\n\n${from}`;
  return (
    <section className="panel pad stack">
      <div className="line apart"><div><h2>Waiting for an invite</h2><p style={{ marginTop: 8 }}>{v.waiting ? `${v.waiting.toLocaleString()} ${v.waiting === 1 ? "person" : "people"} asked on the front page and ${v.waiting === 1 ? "has" : "have"} no invite yet. The longest waiting go first.` : "Nobody is waiting. People can ask on the front page."}</p></div>
        {v.waiting > 0 && <div className="line">{[1, 5, 10].filter((n, i) => !i || v.waiting >= n).map(n => <button key={n} className={n === 5 ? "btn main" : "btn"} disabled={busy} onClick={() => void call({ action: "invite", count: n })}>Let in {n}</button>)}</div>}</div>
      {error && <p className="is-bad" role="alert">{error}</p>}
      {v.invited.length > 0 && <><h3>Let in, not joined yet</h3><ul className="rows">{v.invited.map(p => <li key={p.email} className="stack tight" style={{ display: "block" }}>
        <div className="line apart"><div style={{ flex: "1 1 220px", minWidth: 0 }}><b style={{ overflowWrap: "anywhere" }}>{p.email}</b><br /><small>{sent.includes(p.email) ? "Marked as sent" : `Place made ${p.invitedAt?.slice(0, 10)}`}</small></div><div className="line"><button className="btn small" onClick={() => setOpen(open === p.email ? "" : p.email)}>{open === p.email ? "Close" : "Write to them"}</button><button className="btn small plain" disabled={busy} onClick={() => void call({ action: "remove", email: p.email })}>Remove</button></div></div>
        {open === p.email && <div style={{ marginTop: 12 }}><MessageBox kind="email" draft={draft(p.code!)} to={p.email} about="An invite to someone who asked for one" onSent={() => setSent(s => [...s, p.email])} /></div>}</li>)}</ul></>}
      {v.next.length > 0 && <details><summary>Who is next</summary><ul className="rows" style={{ marginTop: 10 }}>{v.next.slice(0, 50).map(p => <li key={p.email}><span className="grow" style={{ overflowWrap: "anywhere" }}>{p.email}<br /><small>Asked {p.createdAt.slice(0, 10)}</small></span><button className="btn small plain" disabled={busy} onClick={() => void call({ action: "remove", email: p.email })}>Remove</button></li>)}</ul></details>}
    </section>
  );
}
