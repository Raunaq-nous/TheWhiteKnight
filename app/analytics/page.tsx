"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer, Hold } from "../components";
import { ENOUGH, JOB_WAIT_DAYS, type Comparison, type Results } from "../../lib/results";

const CHANNEL = { email: "email", linkedin: "LinkedIn message", referral: "referral request", ceo: "email", "follow-up": "follow-up" } as const;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export default function ResultsPage() {
  const [r, setR] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const load = async (key = "", body?: object) => {
    setBusy(key); setError("");
    try {
      const res = await fetch("/api/results", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "Could not load your results");
      setR(d);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  useEffect(() => { void load(); }, []);

  const all = r ? [...r.jobs, ...r.messages] : [], found = all.filter(c => c.finding);
  return (
    <>
      <Header />
      <main className="page stack">
        {error && <p className="say bad" role="alert">{error}</p>}

        {!!r?.ask.length && <section className="panel pad on stack">
          <div><h2>Any news?</h2><p className="fine" style={{ marginTop: 8 }}>The app does not read your mail, so it asks. Everything below depends on these answers.</p></div>
          <ul className="rows">{r.ask.map(a => {
            const key = a.kind === "job" ? a.appId : a.id, press = (label: string, news: string, main = false) => <button key={news} className={`btn small${main ? " main" : ""}`} disabled={!!busy} onClick={() => load(key, a.kind === "job" ? { action: "job", appId: a.appId, news } : { action: "message", appId: a.appId, id: a.id, news })}>{label}</button>;
            return <li key={key}><div className="grow stack tight">
              {a.kind === "job" ? <p><b><Link href={`/application/?slug=${encodeURIComponent(a.slug)}`}>{a.role}, {a.company}</Link></b><br /><small>You applied on {day(a.at)}</small></p> : <p><b>Your {CHANNEL[a.channel]} to {a.to} at {a.company}</b><br /><small>{day(a.at)}</small></p>}
              <div className="line">{a.kind === "job" ? [press("They want to talk", "talk", true), press("They said no", "no"), press("Nothing yet", "waiting")] : [press("They answered", "yes", true), press("Nothing yet", "waiting"), press("No answer, give up", "no"), press("I never sent it", "unsent")]}</div>
            </div></li>;
          })}</ul>
        </section>}

        {r && (r.funnel.sent === 0 ? (
          <div className="wallpaper empty"><img src="/wall/glasses.webp" alt="" /><div><h3>Nothing to measure yet</h3><p>Once you mark a job as applied, it counts here. After {ENOUGH} or more finished on each side, this page starts comparing what works.</p></div></div>
        ) : (
          <section className="panel pad stack">
            <dl className="facts">{([["Applied", r.funnel.sent], ["Talks", r.funnel.talks], ["Offers", r.funnel.offers], ["Said no", r.funnel.no], ["Still waiting", r.funnel.waiting], ["No answer", r.funnel.silent]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <p className="fine">Only jobs you applied to. &quot;No answer&quot; means {JOB_WAIT_DAYS} days or more without news.{r.daysToTalk !== null ? ` When a company does want to talk, it usually takes about ${r.daysToTalk} day${r.daysToTalk === 1 ? "" : "s"}.` : ""}</p>
            <p>In the last 7 days: {r.week.sent} applied, {r.week.messages} message{r.week.messages === 1 ? "" : "s"} sent, {r.week.talks} new talk{r.week.talks === 1 ? "" : "s"}.{r.messageCount.sent > 0 ? ` In all, ${r.messageCount.replies} of ${r.messageCount.sent} messages got an answer.` : ""}</p>
          </section>))}

        {found.length > 0 && <section className="panel pad stack"><h2>What the numbers say</h2>{found.map(c => <div key={c.id} className="grip"><Hold paint="mint" shape={2} /><div><h3>{c.question}</h3><p>{c.finding}</p></div></div>)}<p className="fine">Shown only when luck is an unlikely reason: it would fill this box about 3 times in 100. It is still a pattern, not proof of the cause.</p></section>}

        {r && (r.funnel.sent > 0 || r.messageCount.sent > 0) && <section className="stack"><h2>Every comparison</h2>
          <div className="two" style={{ alignItems: "start" }}>{all.filter(c => c.rows.length).map(c => <Card key={c.id} c={c} good={r.messages.includes(c) ? "answered" : "talks"} />)}</div></section>}
      </main>
      <Footer />
    </>
  );
}

function Card({ c, good }: { c: Comparison; good: string }) {
  return (
    <section className="panel stack tight">
      <h3>{c.question}</h3>
      <p className={c.finding ? "is-good" : "fine"}>{c.finding ? "A clear difference" : c.need}</p>
      <ul className="stack tight">{c.rows.map(r => (
        <li key={r.value}><div className="line apart"><span>{r.value}</span><small>{r.done ? `${r.good} of ${r.done} ${good}` : "none finished"}{r.sent > r.done ? `, ${r.sent - r.done} waiting` : ""}</small></div>
          <span className="fit" aria-hidden="true" style={{ width: "100%" }}><i style={{ "--w": `${r.done ? (r.good / r.done) * 100 : 0}%`, width: "100%" } as React.CSSProperties} /></span></li>))}</ul>
    </section>
  );
}
