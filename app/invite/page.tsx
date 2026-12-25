"use client";

import { useEffect, useState } from "react";
import { Header, Footer } from "../components";
import { MoneyBox, useMoney } from "./money";
import { Waiting } from "./waiting";
import { inviteLink } from "../../lib/invite";
import { LOOKS, type Look } from "../../lib/look";
import { getProfile } from "../../lib/profile";

type PersonRow = { email: string; joined: string; lastSeen: string | null; ready: boolean; aiMonthUsd: number };
type Invite = { code: string; used: boolean; usedBy: string | null; createdAt: string; gift: string | null };

export default function InvitePage() {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [to, setTo] = useState("");
  const [look, setLook] = useState<Look>("climb");
  const load = async (init?: RequestInit) => {
    const r = await fetch("/api/admin/invite", init).catch(() => null), d = await r?.json().catch(() => null);
    if (!r?.ok) { setError(r?.status === 403 ? "Only the owner's account can invite people. Sign in with that account." : "That did not work. Try again."); return null; }
    setError(""); return d;
  };
  const refresh = async () => { const d = await load(); if (d) setInvites(d.codes ?? []); };
  useEffect(() => { void refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [limit, setLimit] = useState(0);
  const [free, setFree] = useState(true);
  const [money, setMoney] = useMoney();
  const [reset, setReset] = useState<{ email: string; link: string } | null>(null);
  useEffect(() => { void fetch("/api/admin/people").then(r => (r.ok ? r.json() : null)).then(d => { if (d) { setPeople(d.people); setLimit(d.dailyLimitUsd); } }).catch(() => {}); }, []);
  const makeReset = async (email: string) => { const r = await fetch("/api/admin/people", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => null), d = await r?.json().catch(() => null); if (r?.ok) setReset({ email, link: `${window.location.origin}${d.path}` }); else setError("That did not work. Try again."); };
  const make = async () => { setBusy(true); if (await load({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ free }) })) await refresh(); setBusy(false); };
  const link = (code: string) => inviteLink(window.location.origin, code, to, getProfile()?.name.split(" ")[0] ?? "", look);
  const message = (code: string) => `This finds jobs that fit you and drafts your resume for each one. Setup takes about 10 minutes: have your resume, GitHub name and website ready, whichever you have.\n\n${link(code)}\n\nThe link works once and is only for you.`;
  const copy = async (id: string, t: string) => { await navigator.clipboard.writeText(t); setCopied(id); setTimeout(() => setCopied(""), 1500); };
  const open = invites?.filter(i => !i.used) ?? [];

  return (
    <>
      <Header />
      <main className="page slim stack">
        {error && <p className="say bad" role="alert">{error}</p>}
        {invites && <section className="panel pad stack">
          <div className="line apart"><div><h2>Invite someone</h2><p style={{ marginTop: 8 }}>Make a link and send it yourself. Each link works for one person.</p></div><button className="btn main big" onClick={make} disabled={busy}>{busy ? "Making..." : "Make an invite link"}</button></div>
          <div className="field"><span>What they pay <small>For the next link you make</small></span><div className="chips"><button type="button" className="chip" aria-pressed={free} onClick={() => setFree(true)}>Nothing, they are my guest</button><button type="button" className="chip" aria-pressed={!free} onClick={() => setFree(false)}>They choose a plan</button></div></div>
          {open.length > 0 && <div className="two"><label className="field"><span>Their first name <small>The page greets them by it</small></span><input value={to} onChange={e => setTo(e.target.value)} maxLength={30} /></label><div className="field"><span>The look they start with <small>They can change it</small></span><div className="chips">{LOOKS.map(l => <button key={l.id} type="button" className="chip" aria-pressed={look === l.id} onClick={() => setLook(l.id)}>{l.name}</button>)}</div></div></div>}
          {open.length > 0 ? <ul className="rows">{open.map(i => (
            <li key={i.code}><div className="grow stack tight"><p style={{ overflowWrap: "anywhere" }}><code>{link(i.code)}</code></p>
              <div className="line"><button className="btn small main" onClick={() => copy(i.code, link(i.code))}>{copied === i.code ? "Copied" : "Copy the link"}</button><button className="btn small" onClick={() => copy(`${i.code}m`, message(i.code))}>{copied === `${i.code}m` ? "Copied" : "Copy a message with it"}</button><small>{i.gift ? "Free for them" : "They choose a plan"}. Not used yet. Made {new Date(i.createdAt).toLocaleDateString()}</small></div></div></li>))}</ul>
            : <p className="fine">No link is waiting to be used.</p>}
        </section>}
        {money && <MoneyBox m={money} call={setMoney} />}
        {invites && <Waiting from={getProfile()?.name.split(" ")[0] ?? ""} />}
        {people.length > 0 && <section className="panel pad"><h2>Who has joined</h2><p style={{ marginTop: 8 }}>{money?.on ? "What each may use follows their plan." : `Each may use $${limit.toFixed(2)} of AI a day.`} This page never shows what they write.</p><ul className="rows" style={{ marginTop: 18 }}>{people.map(p => <li key={p.email} style={{ flexWrap: "wrap" }}><div style={{ flex: "1 1 220px", minWidth: 0 }}><b style={{ overflowWrap: "anywhere" }}>{p.email}</b><br /><small>Joined {p.joined}. {p.ready ? "Setup done" : "Setup not finished"}. {p.lastSeen ? `Last signed in ${p.lastSeen}` : "Not signed in now"}. AI this month ${p.aiMonthUsd.toFixed(2)}{money?.on && `. ${money.plans[p.email]?.plan ?? "Free"}${money.plans[p.email]?.guest ? ", free as your guest" : money.plans[p.email]?.until ? ` until ${money.plans[p.email].until!.slice(0, 10)}` : ""}`}</small>{money?.on && <span className="line" style={{ marginTop: 6 }}><button className="btn small plain" onClick={() => void setMoney({ action: "guest", email: p.email, on: !money.plans[p.email]?.guest })}>{money.plans[p.email]?.guest ? "Stop free access" : "Make it free for them"}</button></span>}{reset?.email === p.email && <p style={{ overflowWrap: "anywhere", marginTop: 8 }}><code>{reset.link}</code><br /><small>Send it to them yourself. It works once, for two days.</small></p>}</div>{reset?.email === p.email ? <button className="btn small main" onClick={() => copy("reset", reset.link)}>{copied === "reset" ? "Copied" : "Copy the link"}</button> : <button className="btn small" onClick={() => void makeReset(p.email)}>New password link</button>}</li>)}</ul></section>}
      </main>
      <Footer />
    </>
  );
}
