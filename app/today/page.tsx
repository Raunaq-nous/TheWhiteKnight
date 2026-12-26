"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer, Hold, ScoreBar, shapeOf, Thing } from "../components";
import { MessageBox } from "../message-box";
import { noteSent } from "../../lib/results-client";
import { scheduleFollowUp } from "../../lib/notifications";
import { updateApplication } from "../../lib/store";
import { jobSitesFor } from "../../lib/job-sites";
import { KIND_LABEL, REACH_LABEL } from "../../lib/work-kinds";
import { getProfile } from "../../lib/profile";
import { DAILY_LIMITS, type DailyPick, type DailyRun, type DailySettings } from "../../lib/daily-list";
import type { LimitState } from "../../lib/company-limits";

type Pick = { via?: string | null; id: string; slug: string; company: string; role: string; location: string; score: number; url: string; hasResume: boolean; pick: DailyPick; limit: LimitState };
type View = { settings: DailySettings; run: DailyRun | null; running: boolean; ahead?: number | null; needsPlan?: boolean; budget: { spent: number; limit: number }; appliedThisWeek: number; picks: Pick[] };
const KIND: Record<string, string> = { "outreach-hm": "Email to", "linkedin-dm": "LinkedIn message to", "referral-dm": "Referral message to" };

export default function TodayPage() {
  const [v, setV] = useState<View | null>(null);
  const [error, setError] = useState("");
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

  const r = v?.run;
  return (
    <>
      <Header />
      <main className="page stack">
        {error && <p className="say bad" role="alert">{error}</p>}
        {v && <section className="panel pad line apart">
          <div className="grow stack tight" style={{ minWidth: 240 }}>
            {v.running ? <p role="status"><b>{v.ahead ? `Waiting for a turn: ${v.ahead === 1 ? "one list goes" : `${v.ahead} lists go`} before yours.` : `Now ${r?.stage}.`}</b> This can take 10 to 20 minutes. You can leave this page and come back.</p>
              : v.needsPlan && r && !r.error ? <p><b>{r.matching.toLocaleString()} jobs of your kind</b> were found in {r.read.toLocaleString()} postings.{r.matching > 0 && " They are waiting for you to look through."}</p>
              : r ? <p>{r.error ? `The last search failed: ${r.error}` : `${r.read.toLocaleString()} postings read, ${r.matching} your kind of work, ${r.local} looked at closely. ${r.scored} newly scored${r.alreadyScored ? ` (${r.alreadyScored} scored before)` : ""}, ${r.worth} worth applying to, ${r.picked} put on your list.`}{!r.finishedAt ? ` It ${r.stage}.` : ""}</p>
                : <p>Nothing has run yet. It runs every morning, or you can start it now.</p>}
            {r && !v.needsPlan && <small>{new Date(r.startedAt).toLocaleString()}. AI today ${v.budget.spent.toFixed(2)} of ${v.budget.limit.toFixed(2)}. {v.appliedThisWeek} applied in the last 7 days.</small>}
            {!v.needsPlan && r?.notes.map(n => <small key={n}>{n}</small>)}
          </div>
          <button className="btn main big" onClick={() => post({ action: "run" })} disabled={v.running}>{v.running ? "Working..." : "Run it now"}</button>
        </section>}

        {v?.needsPlan && r && !v.running && <section className="panel pad stack on"><div><h2>Let it choose the best few</h2><p style={{ marginTop: 8 }}>On the free plan you look through the jobs yourself. With Plus each one is scored against your own experience, and the best come here each morning with a resume.</p></div><div className="line"><Link className="btn main" href="/batch/">See the jobs</Link><Link className="btn" href="/plans/">See the plans</Link></div></section>}

        {v && !v.needsPlan && !v.picks.length && !v.running && r && <div className="wallpaper empty"><Thing name="mat" /><div><h3>{r.local ? "Nothing is waiting for you" : "No job in your places today"}</h3><p>{r.local ? "A day with no good match gives an empty list on purpose." : r.matching ? `${r.matching} jobs of your kind are open, all of them somewhere else.` : "None of the boards we read has one of your job titles today."}</p></div></div>}

        {v && !v.running && r && !r.local && <section className="panel pad stack">
          <div><h2>Where to look instead</h2><p style={{ marginTop: 10 }}>These sites are more likely to have jobs near you. We cannot read them for you. When you find one you like, bring its link here and you get the same score, resume and messages.</p></div>
          <div className="line"><Link className="btn main" href="/ingest/">Bring in a job</Link>{r.matching > 0 && <Link className="btn" href="/batch/">See the {r.matching} elsewhere</Link>}<Link className="btn" href="/grow/">Opportunities for you</Link><Link className="btn" href="/start/">Change my plan</Link></div>
          <ul className="rows">{jobSitesFor(getProfile()).filter(s => s.url.startsWith("http")).slice(0, 6).map(s => <li key={s.name}><div className="grow"><a href={s.url} target="_blank" rel="noopener noreferrer"><b>{s.name}</b></a><br />{s.why}<br /><small>{s.apply}</small></div></li>)}</ul>
        </section>}

        {v?.picks.map(p => (
          <article key={p.id} className="panel pad stack">
            <div className="line apart start turn" style={{ gap: 18 }}>
              <div className="line start grow" style={{ gap: 18 }}><Hold paint="chalk" shape={shapeOf(p.id)} w={64} h={52} /><div className="grow"><h2>{p.role}</h2><p>{p.company}{p.location ? `, ${p.location}` : ""}{p.via && <small> via <a href={p.url} target="_blank" rel="noopener">{p.via}</a></small>}</p><small>{p.pick.reach ? `${REACH_LABEL[p.pick.reach]}. ` : ""}On your list since {p.pick.date}{p.pick.closes ? `. Closes ${p.pick.closes}` : ""}</small></div></div>
              <ScoreBar score={p.score} />
            </div>
            <p>{p.pick.why}</p>
            {p.pick.gaps.length > 0 && <div><h4>Where you are weaker</h4><ul className="dots" style={{ marginTop: 8 }}>{p.pick.gaps.map(g => <li key={g}>{g}</li>)}</ul></div>}
            {p.limit.stated && <p className="fine">{p.company} limits applications: {p.limit.used} of {p.limit.max} used in {p.limit.days} days. <a href={p.limit.stated.source} target="_blank" rel="noopener noreferrer">Where they say so</a></p>}
            <div className="line">
              <a className="btn main" href={p.url} target="_blank" rel="noopener noreferrer">Open the posting</a>
              {/greenhouse\.io|gh_jid=|jobs\.ashbyhq\.com/.test(p.url) && <Link className="btn" href={`/application/?slug=${encodeURIComponent(p.slug)}&tab=form`}>Prepare the form</Link>}
              <Link className="btn" href={`/application/?slug=${encodeURIComponent(p.slug)}`}>{p.hasResume ? "See the resume" : "Open this job"}</Link>
              <button className="btn" onClick={() => done(p, { status: "applied", nextAction: "Applied. Follow up in a week." }).then(() => scheduleFollowUp(p.slug, p.company, p.role, 7))}>I have applied</button>
              <button className="btn plain" onClick={() => done(p, { dailyPick: null, nextAction: "Skipped from the daily list" })}>Skip</button>
            </div>
            {p.pick.resume === "failed" && !p.hasResume && <p className="fine">No resume yet: {p.pick.resumeNote}. You can make one on the job&apos;s page.</p>}
            {p.pick.resume === "ready" && p.pick.resumeNote && <p className="fine">{p.pick.resumeNote}</p>}
            {p.pick.drafts.map((d, i) => (
              <details key={i} className="well"><summary>{KIND[d.kind]} {d.to.name}{d.to.title ? `, ${d.to.title}` : ""}</summary>
                <div className="stack tight" style={{ marginTop: 14 }}>
                  <MessageBox kind={d.kind === "outreach-hm" ? "email" : d.kind === "referral-dm" ? "referral" : "linkedin"} draft={d.text} toCheck={d.toCheck} to={d.to.email} name={d.to.name} linkedinUrl={d.to.linkedinUrl} appId={p.id} hasResume={p.hasResume} subjectIdea={`${p.role} at ${p.company}`}
                    onChange={text => { const drafts = p.pick.drafts.map((x, k) => (k === i ? { ...x, text } : x)); setV(w => w && { ...w, picks: w.picks.map(q => (q.id === p.id ? { ...q, pick: { ...q.pick, drafts } } : q)) }); updateApplication(p.id, { dailyPick: { ...p.pick, drafts } }); }}
                    onSent={() => { void noteSent(p.id, d.kind === "outreach-hm" ? "email" : d.kind === "referral-dm" ? "referral" : "linkedin", d.to.name, d.to.title); scheduleFollowUp(p.slug, p.company, p.role, 5, { name: d.to.name }); }} />
                </div>
              </details>
            ))}
            {p.pick.outreachNote && <p className="fine">{p.pick.outreachNote}</p>}
          </article>
        ))}

        {!!r?.unread?.length && !v?.running && <section className="panel pad stack"><div><h2>Also open for you</h2><p className="fine" style={{ marginTop: 8 }}>The right kind of work and place, but the posting has to be opened by hand, so it has no score yet. Like one? Bring its text in and you get a score, resume and messages.</p></div>
          <ul className="rows">{r.unread.map(c => <li key={c.url}><div className="grow"><a href={c.url} target="_blank" rel="noopener noreferrer"><b>{c.title}, {c.company}</b></a><br /><small>{[c.location, c.kinds?.map(k => KIND_LABEL[k]).join(", "), c.closes && `Closes ${c.closes}`].filter(Boolean).join(". ")}</small></div></li>)}</ul><p><Link className="btn" href="/ingest/">Bring in a job</Link></p></section>}

        {!!r?.closest?.length && !v?.running && <section className="panel pad stack"><div><h2>Closest matches</h2><p className="fine" style={{ marginTop: 8 }}>Not strong enough to put on your list, but the nearest there are today. Worth a look, and the gaps show what to work on.</p></div>
          <ul className="rows">{r.closest.map(c => <li key={c.url}><div className="grow stack tight"><p><a href={c.url} target="_blank" rel="noopener noreferrer"><b>{c.title}, {c.company}</b></a><br /><small>{c.location ?? ""}{c.reach ? `${c.location ? ". " : ""}${REACH_LABEL[c.reach]}` : ""}</small></p>{c.gaps.length > 0 && <p className="fine">Missing: {c.gaps.join("; ")}</p>}</div><ScoreBar score={c.score} /></li>)}</ul></section>}

        {!!r?.held.length && !v?.running && <details className="panel"><summary>{r.held.length} other good matches, held back</summary><ul className="rows" style={{ marginTop: 16 }}>{r.held.map(h => (
          <li key={h.url}><div className="grow"><a href={h.url} target="_blank" rel="noopener noreferrer">{h.title}, {h.company}</a><br /><small>{h.because}</small></div><ScoreBar score={h.score} /></li>))}</ul></details>}

        {set && <details className="panel"><summary>How it works for you</summary>
          <div className="stack tight" style={{ marginTop: 16 }}>
            <label className="check"><input type="checkbox" checked={set.on} onChange={e => setSet({ ...set, on: e.target.checked })} />Make a list every morning</label>
            <div className="three">{([["score", "Jobs to score in a day, at most"], ["picks", "Jobs to put on the list"], ["outreach", "How many of those to write messages for"]] as const).map(([k, l]) => (
              <label key={k} className="field"><span>{l}</span><input type="number" min={0} max={DAILY_LIMITS[k]} value={set[k]} onChange={e => setSet({ ...set, [k]: Number(e.target.value) })} /></label>))}</div>
            <div className="line"><button className="btn main" onClick={() => post({ action: "settings", settings: set })}>Save</button><small>Nothing is ever sent or submitted from here. You apply on the company&apos;s site and send each message yourself.</small></div>
          </div>
        </details>}
      </main>
      <Footer />
    </>
  );
}
