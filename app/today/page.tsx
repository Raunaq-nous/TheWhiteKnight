"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer } from "../components";
import { updateApplication } from "../../lib/store";
import { DAILY_LIMITS, type DailyPick, type DailyRun, type DailySettings } from "../../lib/daily-list";
import type { LimitState } from "../../lib/company-limits";

type Pick = { id: string; slug: string; company: string; role: string; location: string; score: number; url: string; hasResume: boolean; pick: DailyPick; limit: LimitState };
type View = { settings: DailySettings; run: DailyRun | null; running: boolean; budget: { spent: number; limit: number }; appliedThisWeek: number; picks: Pick[] };
const mono = { fontFamily: "var(--font-mono)", fontSize: "0.6875rem", color: "var(--text-tertiary)" } as const;
const box = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 20, marginBottom: 14 } as const;
const text = { fontSize: "0.8125rem", color: "var(--text-secondary)", lineHeight: 1.55 } as const;
const small = { fontSize: "0.625rem", padding: "4px 10px" } as const;
const KIND: Record<string, string> = { "outreach-hm": "Email to", "linkedin-dm": "LinkedIn message to", "referral-dm": "Referral message to" };

export default function TodayPage() {
  const [v, setV] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [set, setSet] = useState<DailySettings | null>(null);

  const load = useCallback(async (init?: RequestInit) => {
    try {
      const res = await fetch("/api/daily", init);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "Could not load your list");
      setV(d); setSet(s => s ?? d.settings); setError("");
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!v?.running) return; const t = setInterval(() => void load(), 5000); return () => clearInterval(t); }, [v?.running, load]);
  const post = (body: object) => load({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const done = async (p: Pick, changes: Parameters<typeof updateApplication>[1]) => { if (await updateApplication(p.id, changes)) void load(); };
  const copy = async (key: string, t: string) => { await navigator.clipboard.writeText(t); setCopied(key); setTimeout(() => setCopied(""), 1500); };

  const r = v?.run;
  return (
    <>
      <Header />
      <main className="container-narrow" style={{ paddingTop: 28, paddingBottom: 72, flex: 1 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <h1>Today</h1>
          <button className="btn btn-primary" onClick={() => post({ action: "run" })} disabled={!v || v.running}>{v?.running ? "WORKING..." : "RUN IT NOW"}</button>
        </div>
        {error && <div role="alert" style={{ ...box, borderColor: "var(--error)", color: "var(--error)" }}>{error}</div>}
        {v && <div style={box}>
          {v.running ? <p style={text} role="status">Now {r?.stage}. This can take 10 to 20 minutes. You can leave this page.</p>
            : r ? <p style={text}>{r.error ? `The last run failed: ${r.error}` : `${r.read.toLocaleString()} postings read, ${r.matching} your kind of role, ${r.local} where you would work. ${r.scored} newly scored${r.alreadyScored ? ` (${r.alreadyScored} scored before)` : ""}, ${r.worth} worth applying to, ${r.picked} put on your list.`}{!r.finishedAt ? ` It ${r.stage}.` : ""}</p>
              : <p style={text}>Nothing has run yet. It runs every morning, or press the button.</p>}
          {r && <div style={{ ...mono, marginTop: 6 }}>{new Date(r.startedAt).toLocaleString()} · AI today ${v.budget.spent.toFixed(2)} of ${v.budget.limit.toFixed(2)} · {v.appliedThisWeek} applied in the last 7 days</div>}
          {r?.notes.map(n => <div key={n} style={{ ...mono, marginTop: 6 }}>{n}</div>)}
        </div>}

        {v && !v.picks.length && !v.running && r && <div style={{ ...box, ...text }}>Nothing is waiting for you. A day with no good match gives an empty list on purpose.</div>}
        {v?.picks.map(p => (
          <article key={p.id} style={box}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
              <div style={{ minWidth: 0 }}><h2 style={{ fontSize: "1.0625rem", marginBottom: 2 }}>{p.company}: {p.role}</h2><div style={mono}>{p.location || "Location not stated"} · listed {p.pick.date}</div></div>
              <strong style={{ fontFamily: "var(--font-mono)" }}>{p.score.toFixed(1)}</strong>
            </div>
            <p style={{ ...text, margin: "10px 0 6px" }}>{p.pick.why}</p>
            {p.pick.gaps.length > 0 && <p style={{ ...text, marginBottom: 6 }}><strong>Weak spots:</strong> {p.pick.gaps.join("; ")}</p>}
            {p.limit.stated && <p style={{ ...text, marginBottom: 6 }}><strong>{p.company}&apos;s limit:</strong> {p.limit.used} of {p.limit.max} used in {p.limit.days} days. <a href={p.limit.stated.source} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>Where they say so</a></p>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0" }}>
              <a className="btn btn-primary" style={{ textDecoration: "none" }} href={p.url} target="_blank" rel="noopener noreferrer">OPEN THE POSTING</a>
              <Link className="btn" style={{ textDecoration: "none" }} href={`/application/?slug=${encodeURIComponent(p.slug)}`}>{p.hasResume ? "RESUME AND DETAILS" : "DETAILS"}</Link>
              <button className="btn" onClick={() => done(p, { status: "applied", nextAction: "Applied. Follow up in a week." })}>I APPLIED</button>
              <button className="btn" onClick={() => done(p, { dailyPick: null, nextAction: "Skipped from the daily list" })}>SKIP</button>
            </div>
            {p.pick.resume === "failed" && <div style={mono}>No resume yet: {p.pick.resumeNote}. Make one on the details page.</div>}
            {p.pick.resume === "ready" && p.pick.resumeNote && <div style={mono}>{p.pick.resumeNote}</div>}
            {p.pick.drafts.map((d, i) => (
              <details key={i} style={{ borderTop: "1px solid var(--border-light)", paddingTop: 10, marginTop: 10 }}>
                <summary style={{ cursor: "pointer", fontSize: "0.8125rem" }}>{KIND[d.kind]} {d.to.name}{d.to.title ? `, ${d.to.title}` : ""}</summary>
                <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: "0.8125rem", lineHeight: 1.55, margin: "10px 0" }}>{d.text}</div>
                {d.toCheck.length > 0 && <div style={{ ...mono, color: "var(--error)" }}>Fix before sending:<ul style={{ margin: "4px 0", paddingLeft: 16 }}>{d.toCheck.map(x => <li key={x}>{x}</li>)}</ul></div>}
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}><button className="btn" style={small} onClick={() => copy(`${p.id}${i}`, d.text)}>{copied === `${p.id}${i}` ? "COPIED" : "COPY"}</button>
                  {d.to.linkedinUrl && <a href={d.to.linkedinUrl} target="_blank" rel="noopener noreferrer" style={{ ...mono, color: "var(--accent)" }}>THEIR PROFILE</a>}{d.to.email && <span style={mono}>{d.to.email}</span>}</div>
              </details>
            ))}
            {p.pick.outreachNote && <div style={{ ...mono, marginTop: 8 }}>{p.pick.outreachNote}</div>}
          </article>
        ))}

        {!!r?.held.length && !v?.running && <details style={box}><summary style={{ cursor: "pointer" }}>{r.held.length} other good matches, held back</summary>{r.held.map(h => (
          <div key={h.url} style={{ padding: "8px 0", borderTop: "1px solid var(--border-light)" }}><a href={h.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.8125rem", color: "var(--accent)" }}>{h.company}: {h.title}</a><div style={mono}>{h.score.toFixed(1)} · {h.because}</div></div>))}</details>}

        {set && <details style={box}><summary style={{ cursor: "pointer" }}>How it works for you</summary>
          <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "12px 0", ...text }}><input type="checkbox" checked={set.on} onChange={e => setSet({ ...set, on: e.target.checked })} /> Make a list every morning</label>
          {([["score", "Jobs to score in a day, at most"], ["picks", "Jobs to put on the list"], ["outreach", "Of those, how many to research and write messages for"]] as const).map(([k, l]) => (
            <label key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", padding: "6px 0", ...text }}><span>{l}</span><input type="number" min={0} max={DAILY_LIMITS[k]} value={set[k]} onChange={e => setSet({ ...set, [k]: Number(e.target.value) })} style={{ width: 80, padding: "6px 8px", border: "1px solid var(--border)", borderRadius: "var(--radius)", background: "transparent" }} /></label>))}
          <button className="btn" style={{ marginTop: 10 }} onClick={() => post({ action: "settings", settings: set })}>SAVE</button>
          <p style={{ ...mono, marginTop: 10 }}>Nothing is ever sent or submitted from here. You apply on the company&apos;s site and send each message yourself.</p>
        </details>}
      </main>
      <Footer />
    </>
  );
}
