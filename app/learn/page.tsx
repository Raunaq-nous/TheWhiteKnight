"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Header, Footer, Thing } from "../components";
import { AskMe } from "../ask";
import { getProfile, type Profile } from "../../lib/profile";
import { getApplications } from "../../lib/store";
import { getPlan } from "../../lib/skills-store";
import { getModelSettings } from "../../lib/model-settings";
import { cards as allCards, getBook, getLog, removeChapter, saveChapter, type Card, type Chapter } from "../../lib/learn-store";
import { forecast } from "../../lib/memory";

const provider = () => { const s = getModelSettings(); return s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined; };

/** Ink on the page: a line is as dark as you still know it. It never gets too light to read. */
const ink = (know: number) => Math.round(Math.max(0, Math.min(1, (know - 0.62) / 0.33)) * 100);
const inDays = (t: number) => { const d = Math.ceil((t - Date.now()) / 864e5); return d <= 0 ? "now" : d === 1 ? "tomorrow" : `in ${d} days`; };

function LineOf({ card, reading }: { card: Card; reading: boolean }) {
  const [open, setOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const i = card.text.indexOf(card.key), hidden = card.due && !peek;
  return (
    <li className={`ink${reading ? " reading" : ""}`} style={{ "--know": `${ink(card.know)}%` } as React.CSSProperties}>
      <p>
        {card.text.slice(0, i)}
        {hidden ? <button className="gap" onClick={() => setPeek(true)}>do you still know it?</button> : <b>{card.key}</b>}
        {card.text.slice(i + card.key.length)}
      </p>
      <div className="line">
        <small>{card.due ? "Fading. Ask me now" : `You know this. Next question ${inDays(card.next)}`}</small>
        <button className="btn plain small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "In plain words, and where it is from"}</button>
      </div>
      {open && (
        <div className="well stack tight">
          {card.plain && <p>{card.plain}</p>}
          {card.source
            ? <p><small>These exact words are on the page</small><br />“{card.source.quote}”<br /><a href={card.source.url} target="_blank" rel="noopener noreferrer">{card.source.title}</a></p>
            : <p className="fine">Not checked against a page. The model wrote this from what it knows, so look it up before you rely on it.</p>}
        </div>
      )}
    </li>
  );
}

function Learn() {
  const wanted = useSearchParams().get("skill");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [book, setBook] = useState<Chapter[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [ready, setReady] = useState(false);
  const [openId, setOpenId] = useState<string>();
  const [asking, setAsking] = useState<Card[] | null>(null);
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState<string | null>(null);

  const read = useCallback(() => { setBook(getBook()); setCards(allCards()); }, []);
  useEffect(() => {
    setProfile(getProfile()); read(); setReady(true);
    window.addEventListener("careeros-book-change", read);
    return () => { window.removeEventListener("careeros-book-change", read); window.speechSynthesis?.cancel(); };
  }, [read]);
  useEffect(() => { if (wanted) setSubject(wanted.slice(0, 100)); }, [wanted]);

  const gaps = useMemo(() => {
    const have = new Set(book.map(c => c.skill.toLowerCase()));
    return (ready ? getPlan()?.result.trackedSkills ?? [] : []).filter(s => !have.has(s.name.toLowerCase()));
  }, [book, ready]);
  const worlds = useMemo(() => [...(profile?.experience ?? []).map(e => e.company), ...(profile?.projects ?? []).map(p => p.name)].filter(Boolean).slice(0, 5), [profile]);
  const chapter = book.find(c => c.id === openId) ?? book[0];
  const mine = cards.filter(c => c.chapter.id === chapter?.id);
  const due = cards.filter(c => c.due).sort((a, b) => a.know - b.know);
  const month = useMemo(() => forecast(book.flatMap(c => c.lines.map(l => ({ id: l.id, learnedAt: l.learnedAt ?? c.learnedAt }))), getLog()), [book, cards]);
  const most = Math.max(1, ...month);

  const call = async (body: object) => {
    const res = await fetch("/api/learn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ providerSettings: provider(), ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "That did not work. Please try again.");
    return data;
  };

  const write = async (skill: string) => {
    if (!skill.trim() || busy) return;
    setBusy(skill.trim()); setError("");
    try {
      const plan = getPlan()?.result.trackedSkills.find(s => s.name.toLowerCase() === skill.trim().toLowerCase());
      const data = await call({ skill: skill.trim(), level: plan?.currentLevel, milestone: plan?.nextMilestone });
      const id = `c${Date.now()}`;
      saveChapter({ id, skill: skill.trim(), title: data.title, world: data.world, learnedAt: new Date().toISOString(), lines: data.lines.map((l: object, i: number) => ({ ...l, id: `${id}-${i}` })) });
      setOpenId(id); setSubject("");
      document.getElementById("page")?.scrollIntoView({ block: "start" });
    } catch (e: any) { setError(e.message); } finally { setBusy(""); }
  };

  const retell = async (world: string) => {
    if (!chapter || busy) return;
    setBusy(world); setError("");
    try {
      const data = await call({ skill: chapter.skill, world, lines: chapter.lines });
      saveChapter({ ...chapter, world, lines: chapter.lines.map(l => ({ ...l, ...data.lines.find((x: { id: string }) => x.id === l.id) })) });
    } catch (e: any) { setError(e.message); } finally { setBusy(""); }
  };

  const listen = () => {
    const voice = window.speechSynthesis;
    if (reading) { voice.cancel(); setReading(null); return; }
    voice.cancel();
    mine.forEach((l, i) => {
      const u = new SpeechSynthesisUtterance(l.text);
      u.onstart = () => setReading(l.id);
      u.onend = () => { if (i === mine.length - 1) setReading(null); };
      u.onerror = () => setReading(null);
      voice.speak(u);
    });
    setReading(mine[0].id);
  };

  if (!ready) return <main className="page">Loading...</main>;
  if (!profile) return (
    <main className="page"><div className="wallpaper empty"><Thing name="guide" /><div className="stack tight"><h2>It needs to know you first</h2><p>The book is written with examples from your own work.</p><p><Link href="/start/" className="btn main">Set up profile</Link></p></div></div></main>
  );

  return (
    <main className="page stack wide">
      <Building />
      {error && <p className="say bad" role="alert">{error}</p>}

      {asking ? <section className="panel pad on"><AskMe key={asking[0]?.id} cards={asking} onDone={() => setAsking(null)} /></section> : due.length > 0 && (
        <section className="panel pad on line apart">
          <div><h2>{due.length === 1 ? "One line is fading" : `${due.length} lines are fading`}</h2><p style={{ marginTop: 8 }}>Answer them today and each one can wait longer next time.</p></div>
          <button className="btn main big" onClick={() => setAsking(due)}>Ask me</button>
        </section>
      )}

      {chapter && (
        <section className="book" id="page">
          <article className="leaf">
            <small>{chapter.skill}{chapter.world && `, told through ${chapter.world}`}</small>
            <h2>{chapter.title}</h2>
            <ol>{mine.map(c => <LineOf key={c.id} card={c} reading={reading === c.id} />)}</ol>
            <div className="line">
              <button className="btn main" onClick={() => setAsking(mine)}>Test me on this page</button>
              {"speechSynthesis" in window && <button className="btn" onClick={listen}>{reading ? "Stop reading" : "Read it to me"}</button>}
              <button className="btn plain" onClick={() => { if (confirm(`Take out the chapter "${chapter.title}"? Your answers go with it.`)) removeChapter(chapter.id); }}>Take it out</button>
            </div>
          </article>
          <aside className="stack">
            {book.length > 1 && (
              <div className="stack tight"><h3>Chapters</h3>
                <ul className="stack tight">{book.map(c => {
                  const own = cards.filter(x => x.chapter.id === c.id), k = own.reduce((s, x) => s + x.know, 0) / Math.max(1, own.length);
                  return <li key={c.id}><button className={`spine${c === chapter ? " open" : ""}`} aria-pressed={c === chapter} onClick={() => setOpenId(c.id)}><b>{c.title}</b><small>{c.skill}, {Math.round(k * 100)}% still known</small></button></li>;
                })}</ul>
              </div>
            )}
            {worlds.length > 1 && (
              <div className="stack tight"><h3>Tell it another way</h3><p className="fine">The same ideas, through another part of your work. Nothing you learned is lost.</p>
                <div className="chips">{worlds.map(w => <button key={w} className="chip" aria-pressed={chapter.world === w} disabled={!!busy} onClick={() => retell(w)}>{busy === w ? "Writing..." : w}</button>)}</div>
              </div>
            )}
            <div className="stack tight"><h3>Your next four weeks</h3>
              <div className="month" role="img" aria-label={`Questions in the next 28 days: ${month.reduce((a, b) => a + b, 0)} in all, ${month[0]} today, never more than ${most} in a day.`}>
                {month.map((n, i) => <i key={i} className={n ? "" : "off"} style={{ "--h": n / most } as React.CSSProperties} title={`${new Date(Date.now() + i * 864e5).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}: ${n}`} />)}
              </div>
              <p className="fine">Each bar is a day, each step a question. If you answer on time, the gaps grow.</p>
            </div>
          </aside>
        </section>
      )}

      <section className="stack">
        <div><h2>{chapter ? "What is the next chapter?" : "What is the first chapter?"}</h2><p style={{ marginTop: 8 }}>Pick a gap from your plan, or type anything. It can take a minute to write.</p></div>
        <form className="line" onSubmit={e => { e.preventDefault(); write(subject); }}>
          <input className="grow" value={subject} onChange={e => setSubject(e.target.value)} maxLength={100} aria-label="What do you want to learn?" placeholder="Negotiating an offer" />
          <button className="btn main" disabled={!subject.trim() || !!busy}>{busy ? "Writing..." : "Write my chapter"}</button>
        </form>
        {gaps.length > 0 ? (
          <div className="cards">{gaps.map(s => (
            <button key={s.name} className="gapcard" disabled={!!busy} onClick={() => write(s.name)}>
              <h3>{s.name}</h3><span>{s.nextMilestone}</span><small>{busy === s.name ? "Writing your chapter..." : `Asked for by ${s.demandFromJDs} of your jobs`}</small>
            </button>
          ))}</div>
        ) : !getPlan() && <p>No plan yet. <Link href="/skills/">See what your saved jobs ask for</Link>, and pick from there.</p>}
      </section>
    </main>
  );
}

/** The small tools they are building to understand a job's problem: study and work in one place. */
function Building() {
  const apps = getApplications().filter(a => a.solver && a.solver.tool.status !== "idea");
  if (!apps.length) return null;
  return <section className="panel pad stack tight"><h2>What you are building</h2><ul className="rows">{apps.map(a => <li key={a.id} style={{ flexWrap: "wrap" }}><div style={{ flex: "1 1 220px", minWidth: 0 }}><Link href={`/application/?slug=${encodeURIComponent(a.slug)}#solve`}><b>{a.solver!.tool.name}</b></Link><br /><small>{a.solver!.tool.status === "built" ? "Built" : "Building it"}, for {a.role} at {a.company}</small></div>{a.solver!.tool.status === "building" && a.solver!.tool.learn[0] && <Link className="btn small" href={`/learn/?skill=${encodeURIComponent(a.solver!.tool.learn[0])}`}>Study {a.solver!.tool.learn[0]}</Link>}</li>)}</ul></section>;
}

export default function LearnPage() {
  return <><Header /><Suspense fallback={<main className="page">Loading...</main>}><Learn /></Suspense><Footer /></>;
}
