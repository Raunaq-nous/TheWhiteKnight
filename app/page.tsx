"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Header, Footer, Hold, STAGE, STATUSES, Thing, ageOf, shapeOf } from "./components";
import { Range } from "./range";
import { useLook } from "./use-look";
import { AskMe } from "./ask";
import { getApplications, type Application } from "../lib/store";
import { getContacts, markContacted, type Contact } from "../lib/contacts-store";
import { getProfile, type Profile } from "../lib/profile";
import { getPlan } from "../lib/skills-store";
import { cards as allCards, dueCards, type Card } from "../lib/learn-store";
import { getPlays, range } from "../lib/play-store";
import { addWin, getGoal, getWins, saveGoal, type Win } from "../lib/wins-store";

/** What needs you first: an offer, then talks, then the jobs nearest to being sent. */
const URGENT: Application["status"][] = ["offer", "interview", "reviewed", "sourced", "applied"];
const hello = () => { const h = new Date().getHours(); return h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

/** Someone whose day it is, then someone you have never written to, then the one you left the longest. */
const nextPerson = (all: Contact[]) => all.filter(p => p.nextTouch && p.nextTouch <= new Date().toISOString().slice(0, 10)).sort((a, b) => a.nextTouch!.localeCompare(b.nextTouch!))[0] ?? all.filter(p => !p.done && !p.nextTouch).sort((a, b) => (a.lastContactedAt ?? "").localeCompare(b.lastContactedAt ?? ""))[0];

export default function Today() {
  const chess = useLook() === "chess";
  const [profile, setProfile] = useState<Profile | null>(null);
  const [apps, setApps] = useState<Application[]>([]);
  const [due, setDue] = useState<Card[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [people, setPeople] = useState<Contact[]>([]);
  const [wins, setWins] = useState<Win[]>([]);
  const [faced, setFaced] = useState<ReturnType<typeof range>>([]);
  const [goal, setGoal] = useState("");
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<Card[] | null>(null);
  const [win, setWin] = useState("");

  useEffect(() => {
    const p = getProfile();
    if (!p) { window.location.href = "/start"; return; }
    setProfile(p); setGoal(getGoal());
    const read = () => { setApps(getApplications()); setDue(dueCards()); setCards(allCards()); setPeople(getContacts()); setWins(getWins()); setFaced(range(getPlays(), getWins())); };
    read();
    const on = ["careeros-data-change", "careeros-book-change", "careeros-contacts-change", "careeros-wins-change", "careeros-play-change"];
    on.forEach(e => window.addEventListener(e, read));
    return () => on.forEach(e => window.removeEventListener(e, read));
  }, []);

  useEffect(() => { if (asking) document.getElementById("ask")?.scrollIntoView({ block: "center" }); }, [asking]);

  if (!profile) return <><Header /><main className="page">Loading...</main></>;

  const live = apps.filter(a => a.status !== "rejected");
  const job = live.filter(a => a.nextAction).sort((a, b) => URGENT.indexOf(a.status) - URGENT.indexOf(b.status) || b.score - a.score)[0];
  const person = nextPerson(people);
  const fresh = person?.lastContactedAt && Date.now() - new Date(person.lastContactedAt).getTime() < 7 * 864e5;
  const gap = getPlan()?.result.trackedSkills[0];
  const known = cards.length ? Math.round(cards.reduce((s, c) => s + c.know, 0) / cards.length * 100) : 0;
  const top = [...STATUSES].reverse().find(s => s !== "rejected" && apps.some(a => a.status === s));
  const met = faced.filter(k => k.lived || k.played).length;
  const untried = faced.find(k => !k.lived && !k.played) ?? faced[0];
  const jobsAt = (s: Application["status"]) => apps.filter(a => a.status === s).length;


  return (
    <>
      <Header />
      <main>
        <section className="today">
          <div className="today-in">
            <h1>{hello()}{profile.name.trim() ? `, ${profile.name.trim().split(" ")[0]}` : ""}</h1>
            {editing ? (
              <form className="goal line" onSubmit={e => { e.preventDefault(); saveGoal(goal); setEditing(false); }}>
                <input autoFocus className="grow" value={goal} onChange={e => setGoal(e.target.value)} maxLength={140} aria-label="Where do you want to be in a year?" placeholder="Leading a product team at a company that feeds cities" />
                <button className="btn main">Keep it</button>
              </form>
            ) : (
              <p className="goal">{goal ? <>Heading for: <b>{goal}</b></> : "Where do you want to be in a year?"} <button className="btn small" onClick={() => setEditing(true)}>{goal ? "Change" : "Write it down"}</button></p>
            )}
            <div className="moves">
              <article className="move t-rook">
                <Thing name="shoes" />
                <div><small>One move at work</small>
                  {job ? <><h2>{job.nextAction}</h2><p>{job.role}, {job.company}</p></> : <><h2>See what was found for you</h2><p>The best few of this morning&apos;s jobs, with why each one fits.</p></>}</div>
                {job ? <Link className="btn main" href={`/application/?slug=${job.slug}`}>Open this job</Link> : <Link className="btn main" href="/today/">See today&apos;s picks</Link>}
              </article>
              <article className="move t-bishop">
                <Thing name="guide" />
                <div><small>One thing to keep</small>
                  {due.length ? <><h2>{due.length === 1 ? "One line is fading" : `${due.length} lines are fading`}</h2><p>{due[0].chapter.title}. {due.length === 1 ? "One question." : `${due.length} short questions.`}</p></>
                    : cards.length ? <><h2>You still know it all</h2><p>Nothing to ask today. Read on, or start a new chapter.</p></>
                    : <><h2>{gap ? `Start with ${gap.name}` : "Start your own book"}</h2><p>{gap ? `${gap.demandFromJDs} of your jobs ask for it.` : "A page a day, written with examples from your work."}</p></>}</div>
                {due.length ? <button className="btn main" onClick={() => setAsking(due)}>Ask me</button> : <Link className="btn main" href={gap && !cards.length ? `/learn/?skill=${encodeURIComponent(gap.name)}` : "/learn/"}>Open your book</Link>}
              </article>
              <article className="move t-knight">
                <Thing name="sign" />
                <div><small>One moment to try</small><h2>{untried?.name}</h2><p>{met === 0 ? "Practise it once before it is real." : met === faced.length ? "You have met every kind. Try it another way." : "You have not met this kind yet."}</p></div>
                <Link className="btn main" href={`/play/?kind=${untried?.id}`}>Play it</Link>
              </article>
              <article className="move t-queen">
                <Thing name="rope" />
                <div><small>One person to write to</small>
                  {person && !fresh ? <><h2>{person.name}</h2><p>{person.title ? `${person.title}, ` : ""}{person.company}. {person.lastContactedAt ? `Last written to ${ageOf(Math.floor((Date.now() - new Date(person.lastContactedAt).getTime()) / 864e5))} ago.` : "You have not written yet."}</p></>
                    : person ? <><h2>You are up to date</h2><p>You wrote to everyone this week.</p></>
                    : <><h2>Add one person you trust</h2><p>One introduction can beat fifty forms.</p></>}</div>
                {person && !fresh ? <div className="line"><Link className="btn main" href="/contacts/">Reach them</Link><button className="btn" onClick={() => markContacted(person.id)}>I wrote</button></div> : <Link className="btn main" href="/contacts/">Open people</Link>}
              </article>
            </div>
          </div>
        </section>

        <div className="page stack wide">
          {asking && <section className="panel pad on" id="ask"><AskMe cards={asking} onDone={() => setAsking(null)} /></section>}

          <section className="stack">
            <h2>Where you stand</h2>
            <div className="stand">
              <Link href="/jobs/"><Hold paint={top ? STAGE[top].paint : "chalk"} shape={1} w={76} h={62} piece="rook" /><h3>Jobs</h3><b>{live.length}</b><span>{jobsAt("offer") ? `${jobsAt("offer")} ${jobsAt("offer") === 1 ? "offer" : "offers"}, ` : ""}{jobsAt("interview")} in interviews, {jobsAt("applied")} sent</span></Link>
              <Link href="/learn/"><Hold paint="orange" shape={3} w={76} h={62} piece="bishop" /><h3>Learning</h3><b>{cards.length ? `${known}%` : "0"}</b><span>{cards.length ? `of ${cards.length} lines still known` : "chapters. Your book is empty"}</span></Link>
              <Link href="/contacts/"><Hold paint="blue" shape={5} w={76} h={62} piece="queen" /><h3>People</h3><b>{people.length}</b><span>{people.filter(p => p.lastContactedAt).length} written to</span></Link>
              {!chess && <Link href="/play/"><Hold paint="mint" shape={6} w={76} h={62} /><h3>Range</h3><b>{met}/{faced.length}</b><span>kinds of moment met, {faced.filter(k => k.lived).length} for real</span></Link>}
              <Link href="/wins/"><Hold paint="yellow" shape={7} w={76} h={62} piece="king" /><h3>Wins</h3><b>{wins.length}</b><span>{wins.filter(w => w.inProfile).length} in your profile</span></Link>
            </div>
          </section>

          {chess && <section className="stack">
            <div><h2>Your range: {met} of {faced.length}</h2><p style={{ marginTop: 8 }}>A pawn that crosses eight squares becomes a queen. Each square is one kind of moment met, {faced.filter(k => k.lived).length} for real so far.</p></div>
            <Range map={faced} />
          </section>}

          <section className="cols">
            <form className="panel pad stack tight" onSubmit={e => { e.preventDefault(); if (win.trim()) { addWin(win); setWin(""); } }}>
              <h2>What went well this week?</h2>
              <p>One line now saves an evening when a review or a new resume is due.</p>
              <div className="line"><input className="grow" value={win} onChange={e => setWin(e.target.value)} aria-label="What went well?" placeholder="Late trucks fell from 9 to 3 a week" /><button className="btn main" disabled={!win.trim()}>Keep it</button></div>
              {wins[0] && <p className="line start" style={{ marginTop: 10 }}><Hold paint="orange" shape={shapeOf(wins[0].id)} w={34} h={28} /><span className="grow"><small>Last one</small><br />{wins[0].text}</span></p>}
            </form>
            <div className="panel pad stack tight">
              <h2>What does the market want?</h2>
              {gap ? <><p>{getPlan()?.result.recommendedFocus}</p><p><Link className="btn" href="/skills/">See the plan</Link></p></> : <><p>Your saved jobs, read together, show which skill to build next.</p><p><Link className="btn" href="/skills/">Make my plan</Link></p></>}
              <p>Competitions, open source, research and paid projects that suit you: <Link href="/grow/">see your opportunities</Link>.</p>
            </div>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
