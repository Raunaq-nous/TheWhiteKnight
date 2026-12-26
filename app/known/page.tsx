"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Footer, Header } from "../components";
import { Words } from "../lines-field";
import { MessageBox } from "../message-box";
import { addContact, getContacts, updateContact, type Contact } from "../../lib/contacts-store";
import { getProfile } from "../../lib/profile";
import { blanks } from "../../lib/aim";
import { ask, CREDIT, EPISODE, EVERY, FITS, FORMATS, NO_DRAFT, nextNote, noteFaults, noteText, openNote, questions, readers, showLine, subjects, type AskKind, type Draft, type Episode, type EpisodeStage, type Every, type Format, type Gathering, type Known, type Meet } from "../../lib/known";

const PARTS = [["note", "A useful link"], ["talks", "Recorded talks"], ["events", "Events"]] as const;
type Part = (typeof PARTS)[number][0];
const id = () => Math.random().toString(36).slice(2, 10), inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const find = (people: Contact[], name: string, company = "") => people.find(p => p.name.toLowerCase() === name.trim().toLowerCase() && (!company.trim() || p.company.toLowerCase() === company.trim().toLowerCase()));
type Props = { k: Known; save: (k: Known) => void; people: Contact[]; me: string };

export default function KnownPage() {
  const [k, setK] = useState<Known | null>(null), [people, setPeople] = useState<Contact[]>([]), [part, setPart] = useState<Part>("note"), [error, setError] = useState("");
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("part"); if (PARTS.some(([p]) => p === q)) setPart(q as Part);
    void fetch("/api/known").then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "It could not be loaded. Try again."); setK(d.known); }).catch(e => setError((e as Error).message));
    const read = () => setPeople([...getContacts()]); read(); window.addEventListener("careeros-contacts-change", read); return () => window.removeEventListener("careeros-contacts-change", read);
  }, []);
  // One save after another, so an older one can never land last.
  const save = (next: Known) => { setK(next); saving.current = saving.current.then(async () => { const r = await fetch("/api/known", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ known: next }) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Try again."); setError(""); }).catch(e => setError(`Not saved: ${(e as Error).message}`)); };
  const props = k && { k, save, people, me: getProfile()?.name ?? "" };
  return <><Header /><main className="page stack">
    {error && <p className="say bad" role="alert">{error}</p>}
    {!props ? !error && <p>Loading...</p> : <>
      <div className="chips" role="tablist">{PARTS.map(([p, n]) => <button key={p} role="tab" type="button" className="chip" aria-selected={part === p} aria-pressed={part === p} onClick={() => setPart(p)}>{n}</button>)}</div>
      {part === "note" ? <Note {...props} /> : part === "talks" ? <Talks {...props} /> : <Events {...props} />}
      <p className="fine">{CREDIT}</p></>}
  </main><Footer /></>;
}

/** One message to one person. */
function To({ kind, k, me, person, name, event, link, onSent }: { kind: AskKind; k: Known; me: string; person?: Contact; name?: string; event?: Gathering; link?: string; onSent?: () => void }) {
  const text = ask(kind, k, { me, to: person?.name ?? name, event, link });
  return <MessageBox key={`${kind}${person?.id ?? name}${event?.id}${text.length}`} kind="email" draft={text} toCheck={blanks(text)} to={person?.email} name={person?.name ?? name} linkedinUrl={person?.linkedinUrl} channel={person && !person.email && person.linkedinUrl ? "linkedin" : "email"} about="A short personal note" onTo={email => { if (person) void updateContact(person.id, { email }); }} onSent={() => { if (person) void updateContact(person.id, { lastContactedAt: new Date().toISOString(), nextTouch: inDays(14), ...(kind === "letter" ? { letter: "asked" as const } : {}) }); onSent?.(); }} />;
}

function Note({ k, save, people, me }: Props) {
  const l = k.letter, d = l.draft, to = readers(people), due = nextNote(k), faults = noteFaults(d), text = noteText(d, me), [from, setFrom] = useState(""), [said, setSaid] = useState(""), [opened, setOpened] = useState(false), [asking, setAsking] = useState("");
  useEffect(() => { void fetch("/api/mail/gmail").then(r => (r.ok ? r.json() : null)).then(x => setFrom(x?.from ?? "")).catch(() => {}); }, []);
  const set = (c: Partial<Known["letter"]>) => save({ ...k, letter: { ...l, ...c } }), draft = (c: Partial<Draft>) => set({ draft: { ...d, ...c } }), noAddress = people.filter(p => p.letter === "yes" && !to.includes(p) && !p.email), others = people.filter(p => p.letter !== "yes" && p.letter !== "no");
  const open = () => { const o = openNote({ me: from, bcc: to.map(p => p.email!.trim()), subject: d.subject, text }, { ua: navigator.userAgent, touchMac: /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 }); if (!o) { setSaid("There are too many people to open it at once. Copy the addresses into Bcc and the note into the message instead."); return; } setOpened(true); if (o.how === "app") window.location.href = o.url; else window.open(o.url, "_blank", "noopener"); };
  const sent = () => { set({ draft: NO_DRAFT, issues: [...l.issues, { id: id(), at: new Date().toISOString(), subject: d.subject, text, to: to.map(p => p.id) }] }); setOpened(false); setSaid(`Kept. ${to.length} ${to.length === 1 ? "person" : "people"} heard from you. The next one is due ${day(inDays(l.every))}.`); };
  const copy = (t: string, what: string) => void navigator.clipboard.writeText(t).then(() => { setOpened(true); setSaid(`${what} copied.`); }), who = people.find(p => p.id === asking);
  return <>
    {said && <p className="say" role="status">{said}</p>}
    <section className="panel pad stack"><div><h2>One link, two sentences</h2><p style={{ marginTop: 8 }}>Send people in your field one thing worth reading. It gives you a reason to turn up without asking for anything. If it takes over 20 minutes, it is too big.</p></div>
      <div className="two"><Words label="What is it about?" hint="Narrow is remembered" value={l.topic} onSave={topic => set({ topic })} max={140} placeholder="running small hospitals well" /><Words label="Who is it for?" value={l.readers} onSave={readers => set({ readers })} max={200} placeholder="people who lead small hospitals" /></div>
      {l.topic && l.topic.split(/\s+/).length < 2 && <p className="fine">One word is usually too wide. Which part of {l.topic}, for whom?</p>}
      <div className="field"><span>How often <small>The one you can keep up</small></span><div className="chips">{([7, 14, 30] as Every[]).map(n => <button key={n} type="button" className="chip" aria-pressed={l.every === n} onClick={() => set({ every: n })}>{EVERY[n]}</button>)}</div></div></section>

    <section className="panel pad on stack"><div className="line apart"><h2>{l.issues.length ? "The next one" : "The first one"}</h2>{due && <span className={`tag ${due <= inDays(0) ? "is-bad" : ""}`}>{due <= inDays(0) ? "Due now" : `Due ${day(due)}`}</span>}</div>
      <div className="chips" role="group" aria-label="Shape">{(Object.keys(FORMATS) as Format[]).map(f => <button key={f} type="button" className="chip" aria-pressed={d.format === f} onClick={() => draft({ format: f })}>{FORMATS[f]}</button>)}</div>
      {d.format === "quote" && <Words label="The quote or number" value={d.quote} onSave={quote => draft({ quote })} rows={2} max={600} />}
      <Words label="The link" value={d.link} onSave={link => draft({ link })} max={500} placeholder="https://" />
      <Words label="Why it matters" hint="What it means, who it matters to, or the pattern it belongs to" value={d.why} onSave={why => draft({ why })} rows={3} max={2000} />
      {d.format === "two" && <Words label="Also worth seeing" value={d.link2} onSave={link2 => draft({ link2 })} max={500} placeholder="https://" />}
      <Words label="Subject" value={d.subject} onSave={subject => draft({ subject })} max={200} />
      <div className="chips" role="group" aria-label="Subjects to choose from">{subjects(l.topic).map(s => <button key={s} type="button" className="chip" aria-pressed={d.subject === s} onClick={() => draft({ subject: s })}>{s}</button>)}</div>
      <pre className="paper" tabIndex={0} aria-label="How it will look">{text}</pre>
      {(faults.stop.length > 0 || faults.better.length > 0) && <div className="say"><ul className="dots">{[...faults.stop, ...faults.better].map(f => <li key={f}>{f}</li>)}</ul></div>}
      <p>{to.length ? <>Goes to {to.length} {to.length === 1 ? "person" : "people"} who said yes: {to.slice(0, 6).map(p => p.name).join(", ")}{to.length > 6 ? ` and ${to.length - 6} more` : ""}. They cannot see each other.</> : "Nobody has said yes yet. Ask a few people below."}{noAddress.length > 0 && ` No address yet for ${noAddress.map(p => p.name).join(", ")}.`}</p>
      {to.length > 50 && <p className="fine">Over 50 people, a newsletter service handles this better: it takes people off by itself.</p>}
      <div className="line"><button className="btn main" disabled={!to.length || faults.stop.length > 0 || !from} onClick={open}>Open in Gmail, ready to send</button><button className="btn" disabled={!to.length} onClick={() => copy(to.map(p => p.email!.trim()).join(", "), "Addresses")}>Copy addresses</button><button className="btn" disabled={faults.stop.length > 0} onClick={() => copy(text, "Note")}>Copy the note</button></div>
      {opened && <div className="well line apart"><span>Did you send it?</span><div className="line"><button className="btn small main" disabled={!to.length || faults.stop.length > 0} onClick={sent}>I sent it</button><button className="btn small" onClick={() => setOpened(false)}>Not yet</button></div></div>}
      <p className="fine">Put addresses in Bcc, never in To. The app does not send this by itself.</p></section>

    <section className="panel pad stack"><div><h2>Who gets it</h2><p style={{ marginTop: 8 }}>Ask first, always. Twenty of the right people is plenty. When someone answers stop, take them off here.</p></div>
      {people.some(p => p.letter === "yes" || p.letter === "asked") && <ul className="rows">{people.filter(p => p.letter === "yes" || p.letter === "asked").map(p => <li key={p.id} style={{ flexWrap: "wrap" }}><span style={{ flex: "1 1 200px", minWidth: 0 }}><b>{p.name}</b>, {p.company}<br /><small>{p.letter === "yes" ? "Said yes" : "Asked, no answer yet"}</small></span><div className="line">{p.letter === "asked" && <button className="btn small" onClick={() => void updateContact(p.id, { letter: "yes" })}>They said yes</button>}<button className="btn small plain" onClick={() => void updateContact(p.id, { letter: "no" })}>{p.letter === "yes" ? "Take off" : "They said no"}</button></div></li>)}</ul>}
      {others.length ? <label className="field"><span>Ask someone</span><select value={asking} onChange={e => setAsking(e.target.value)}><option value="">Choose a person</option>{others.map(p => <option key={p.id} value={p.id}>{p.name}, {p.company}{p.letter === "asked" ? " (asked)" : ""}</option>)}</select></label> : <p>Add people first, under <Link href="/contacts/">People</Link>.</p>}
      {who && <To kind="letter" k={k} me={me} person={who} />}</section>

    {l.issues.length > 0 && <section className="panel pad stack"><h2>Sent so far: {l.issues.length}</h2><p className="fine">The first does little. The tenth does.</p><ul className="rows">{[...l.issues].reverse().slice(0, 12).map(i => <li key={i.id} style={{ display: "block" }}><details><summary>{i.subject}, {day(i.at)}, to {i.to.length}</summary><pre className="paper" style={{ marginTop: 10 }}>{i.text}</pre></details></li>)}</ul></section>}
  </>;
}

function Talks({ k, save, people, me }: Props) {
  const s = k.show, [who, setWho] = useState(""), [name, setName] = useState(""), [company, setCompany] = useState(""), [open, setOpen] = useState(""), [error, setError] = useState(""), done = s.episodes.filter(e => e.stage === "recorded" || e.stage === "out").length, agreed = s.episodes.filter(e => e.stage !== "idea" && e.stage !== "asked").length;
  const set = (c: Partial<Known["show"]>) => save({ ...k, show: { ...s, ...c } }), change = (e: Episode, c: Partial<Episode>) => set({ episodes: s.episodes.map(x => (x.id === e.id ? { ...x, ...c } : x)) });
  const add = async () => { const p = people.find(x => x.id === who); if (!p && !name.trim()) return; try { const c = p ?? find(people, name, company) ?? await addContact({ name: name.trim(), company: company.trim() || "Not known", role: "other", source: "manual" }); if (s.episodes.some(e => e.contactId === c.id)) { setError(`${c.name} is on the list already.`); return; } set({ episodes: [...s.episodes, { id: id(), name: c.name, company: c.company, contactId: c.id, stage: "idea" }] }); setWho(""); setName(""); setCompany(""); setError(""); } catch (e) { setError((e as Error).message); } };
  const ready = !!(s.who.trim() && s.problem.trim() && s.field.trim());
  return <>
    <section className="panel pad stack"><div><h2>Ask people about their work, and record it</h2><p style={{ marginTop: 8 }}>&ldquo;May I interview you?&rdquo; gets a yes where &ldquo;can you help me?&rdquo; does not. It works even if nobody listens: ten talks are ten people who know you.</p></div>
      <div className="stack tight"><b>Is it for you?</b>{FITS.map(([f, t]) => <label key={f} className="check"><input type="checkbox" checked={s.fits.includes(f)} onChange={e => set({ fits: e.target.checked ? [...s.fits, f] : s.fits.filter(x => x !== f) })} /><span>{t}</span></label>)}<p>{s.fits.length >= 3 ? "It suits you. Keep it simple: a call, a quiet room, no editing." : "With fewer than three of these, leave it and send a useful link instead. It is much less work."}</p></div>
      <div className="two"><Words label="You talk with" value={s.who} onSave={who => set({ who })} max={120} placeholder="people who run small hospitals" /><Words label="About one problem" value={s.problem} onSave={problem => set({ problem })} max={160} placeholder="keeping good nurses" /></div>
      <Words label="In which field" value={s.field} onSave={field => set({ field })} max={120} placeholder="healthcare in smaller cities" /><p><b>{showLine(s)}</b></p>
      <details><summary>The questions, the same every time</summary><ol className="dots" style={{ marginTop: 8 }}>{questions(s).map(q => <li key={q}>{q}</li>)}</ol><p style={{ marginTop: 8 }}>The last one is the one that matters: each person leads you to the next. Never ask for a job in the recording. Ask before you record, and before you publish.</p></details></section>
    <section className="panel pad on stack"><div><h2>Who to talk with</h2><p style={{ marginTop: 8 }}>{done ? `${done} recorded. ${done < 10 ? "Around ten, people start to have heard of you." : "Now ask some of them back, or introduce them to each other."}` : `Start with people you can reach, not your dream company. Have five who said yes before you publish anything${agreed ? `: ${agreed} so far` : ""}.`}</p></div>
      {error && <p className="is-bad" role="alert">{error}</p>}
      {s.episodes.length > 0 && <ul className="rows">{s.episodes.map(e => { const p = people.find(x => x.id === e.contactId), kind: AskKind = e.stage === "recorded" || e.stage === "out" ? "thanks" : "guest"; return <li key={e.id} style={{ display: "block" }}><div className="line apart"><span style={{ flex: "1 1 200px", minWidth: 0 }}><b>{e.name}</b>, {e.company}<br /><small>{EPISODE[e.stage]}{e.when ? `, ${day(e.when)}` : ""}{e.thanked ? ", thanked" : ""}</small></span><button className="btn small" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? "" : e.id)}>{open === e.id ? "Close" : "Open"}</button></div>
        {open === e.id && <div className="well stack tight" style={{ marginTop: 10 }}><div className="two"><label className="field"><span>Where it stands</span><select value={e.stage} onChange={x => change(e, { stage: x.target.value as EpisodeStage })}>{(Object.keys(EPISODE) as EpisodeStage[]).map(x => <option key={x} value={x}>{EPISODE[x]}</option>)}</select></label><label className="field"><span>Day of the talk</span><input type="date" value={e.when ?? ""} onChange={x => change(e, { when: x.target.value || undefined })} /></label></div>
          {(e.stage === "recorded" || e.stage === "out") && <><Words label="Where it can be heard" value={e.link ?? ""} onSave={link => change(e, { link: /^https?:\/\//i.test(link) ? link : link ? `https://${link}` : undefined })} max={500} placeholder="https://" /><Named by={e.name} people={people} onAdded={c => { if (!s.episodes.some(x => x.contactId === c.id)) set({ episodes: [...s.episodes, { id: id(), name: c.name, company: c.company, contactId: c.id, stage: "idea" }] }); }} /></>}
          {kind === "guest" && !ready ? <p>Fill in who, what problem and which field above, and the invitation is ready.</p> : (e.stage === "idea" || e.stage === "asked" || kind === "thanks") && <To kind={kind} k={k} me={me} person={p} name={e.name} link={e.link} onSent={() => change(e, kind === "thanks" ? { thanked: true } : { stage: "asked" })} />}
          <p><button className="btn small plain" onClick={() => set({ episodes: s.episodes.filter(x => x.id !== e.id) })}>Take off</button></p></div>}</li>; })}</ul>}
      <div className="stack tight">{people.length > 0 && <label className="field"><span>Someone you know</span><select value={who} onChange={e => setWho(e.target.value)}><option value="">Choose a person</option>{people.filter(p => !s.episodes.some(e => e.contactId === p.id)).map(p => <option key={p.id} value={p.id}>{p.name}, {p.company}</option>)}</select></label>}
        {!who && <div className="two"><label className="field"><span>{people.length ? "Or someone new" : "Their name"}</span><input value={name} onChange={e => setName(e.target.value)} maxLength={120} /></label><label className="field"><span>Where they work</span><input value={company} onChange={e => setCompany(e.target.value)} maxLength={120} /></label></div>}<p><button className="btn" disabled={!who && !name.trim()} onClick={() => void add()}>Add them</button></p></div></section>
  </>;
}
/** Someone a guest named: kept as a person, with who led to them. */
function Named({ by, people, onAdded }: { by: string; people: Contact[]; onAdded: (c: Contact) => void }) {
  const [t, setT] = useState(""), [said, setSaid] = useState("");
  const add = async () => { const [n, at] = t.split(/\s+at\s+|,\s*/); if (!n?.trim()) return; try { const had = find(people, n, at), c = had ?? await addContact({ name: n.trim(), company: at?.trim() || "Not known", role: "other", source: "manual", introducedBy: by }); if (had) await updateContact(had.id, { introducedBy: by }); onAdded(c); setSaid(`${c.name} is on both lists.`); setT(""); } catch (e) { setSaid((e as Error).message); } };
  return <form className="line" onSubmit={e => { e.preventDefault(); void add(); }}><input className="grow" value={t} onChange={e => setT(e.target.value)} maxLength={200} aria-label={`Someone ${by} named`} placeholder="Who did they name? Priya Shah at Acme" /><button className="btn small" disabled={!t.trim()}>Add</button>{said && <small role="status">{said}</small>}</form>;
}

function Events({ k, save, people, me }: Props) {
  const [name, setName] = useState(""), [date, setDate] = useState(""), set = (events: Gathering[]) => save({ ...k, events }), sorted = [...k.events].sort((a, b) => a.date.localeCompare(b.date)), ahead = sorted.filter(g => g.date >= inDays(-14)), past = sorted.filter(g => g.date < inDays(-14)).reverse();
  const row = (g: Gathering) => <Event key={g.id} g={g} k={k} people={people} me={me} onChange={c => set(k.events.map(x => (x.id === g.id ? { ...x, ...c } : x)))} onDrop={() => { if (confirm(`Take off ${g.name}?`)) set(k.events.filter(x => x.id !== g.id)); }} />;
  return <>
    <section className="panel pad stack"><div><h2>One or two, with a plan</h2><p style={{ marginTop: 8 }}>Choose events where people from your list go again and again. A few real talks beat a pocket full of cards. Better still, help run something: people remember who did.</p></div>
      <form className="line" onSubmit={e => { e.preventDefault(); if (name.trim() && date) { set([...k.events, { id: id(), name: name.trim(), date, meet: [] }]); setName(""); setDate(""); } }}><input className="grow" value={name} onChange={e => setName(e.target.value)} maxLength={160} aria-label="Name of the event" placeholder="Name of the event" /><input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Day of the event" /><button className="btn main" disabled={!name.trim() || !date}>Add</button></form></section>
    {ahead.map(row)}{past.length > 0 && <details><summary>Earlier events: {past.length}</summary><div className="stack" style={{ marginTop: 14 }}>{past.map(row)}</div></details>}
  </>;
}
function Event({ g, k, people, me, onChange, onDrop }: { g: Gathering; k: Known; people: Contact[]; me: string; onChange: (c: Partial<Gathering>) => void; onDrop: () => void }) {
  const over = g.date <= inDays(0), [t, setT] = useState(""), [writing, setWriting] = useState(""), [helper, setHelper] = useState(""), [error, setError] = useState(""), p = people.find(x => x.id === helper), change = (m: Meet, c: Partial<Meet>) => onChange({ meet: g.meet.map(x => (x === m ? { ...x, ...c } : x)) });
  const met = async (m: Meet) => { change(m, { met: !m.met }); if (m.met) return; try { const talk = { at: new Date().toISOString(), how: "event" as const, learned: `Met at ${g.name}`, promised: "" }, had = find(people, m.name, m.company), c = had ?? await addContact({ name: m.name, company: m.company || "Not known", role: "other", source: "manual" }); await updateContact(c.id, { talks: [...(c.talks ?? []), talk].slice(-50), lastContactedAt: talk.at, nextTouch: inDays(2) }); setError(""); } catch (e) { setError((e as Error).message); } };
  return <section className="panel pad stack"><div className="line apart"><div><h2>{g.name}</h2><p>{day(g.date)}</p></div><button className="btn small plain" onClick={onDrop}>Take off</button></div>
    {error && <p className="is-bad" role="alert">{error}</p>}
    <Words label="What you want from it" value={g.why ?? ""} onSave={why => onChange({ why })} placeholder="Meet three people who run small hospitals" />
    <div className="stack tight"><b>{over ? "Who did you meet?" : "Who do you want to meet?"}</b>{!over && <p className="fine">Speakers, organisers and sponsors are listed on the event&apos;s page. Ten names are enough.</p>}
      {g.meet.length > 0 && <ul className="rows">{g.meet.map(m => <li key={m.name + m.company} style={{ display: "block" }}><div className="line apart"><span style={{ flex: "1 1 180px", minWidth: 0 }}><b>{m.name}</b>{m.company && `, ${m.company}`}{m.followed && <small> written to</small>}</span><div className="line">{over && <button className="chip" type="button" aria-pressed={!!m.met} onClick={() => void met(m)}>{m.met ? "Met" : "We met"}</button>}{m.met && !m.followed && <button className="btn small" onClick={() => setWriting(writing === m.name ? "" : m.name)}>Follow up</button>}{!m.met && <button className="btn small plain" aria-label={`Take ${m.name} off`} onClick={() => onChange({ meet: g.meet.filter(x => x !== m) })}>Take off</button>}</div></div>
        {writing === m.name && <div style={{ marginTop: 10 }}><To kind="after" k={k} me={me} event={g} person={find(people, m.name, m.company)} name={m.name} onSent={() => { change(m, { followed: true }); }} /></div>}</li>)}</ul>}
      <form className="line" onSubmit={e => { e.preventDefault(); const [n, at] = t.split(/\s+at\s+|,\s*/); if (n?.trim() && !g.meet.some(m => m.name.toLowerCase() === n.trim().toLowerCase())) onChange({ meet: [...g.meet, { name: n.trim(), company: at?.trim() ?? "" }].slice(0, 40) }); setT(""); }}><input className="grow" value={t} onChange={e => setT(e.target.value)} maxLength={200} aria-label={`Add a person for ${g.name}`} placeholder="Name at company" /><button className="btn" disabled={!t.trim()}>Add</button></form></div>
    {!over && people.length > 0 && <details><summary>Ask someone you know who to meet there</summary><div className="stack tight" style={{ marginTop: 10 }}><label className="field"><span>To</span><select value={helper} onChange={e => setHelper(e.target.value)}><option value="">Choose a person</option>{people.map(x => <option key={x.id} value={x.id}>{x.name}, {x.company}</option>)}</select></label>{p && <To kind="before" k={k} me={me} event={g} person={p} />}</div></details>}
    {over && g.meet.some(m => m.met && !m.followed) && <p>Write within two days, while they still know who you are. Give them something useful, not your resume.</p>}
  </section>;
}
