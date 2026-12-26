"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Footer, Header, Say, Thing } from "../components";
import { MessageBox } from "../message-box";
import { addContact, deleteContact, getContacts, searchContacts, updateContact, type Contact, type ContactRole } from "../../lib/contacts-store";
import { getProfile } from "../../lib/profile";
import { NOBODY_YET, reached, todos, type Known } from "../../lib/known";
import { blanks, EMPTY, inList, KNOWS, note, versionOf, week, type Aim, type Knows, type NoteKind, type Talk } from "../../lib/aim";

const ROLE_LABELS: Record<ContactRole, string> = { hiring_manager: "Hiring manager", referral_candidate: "Referral", ceo: "CEO", executive: "Executive", recruiter: "Recruiter", other: "Other" };
const HOW: Record<Talk["how"], string> = { call: "Call", met: "Met", email: "Wrote", event: "At an event" };
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }), names = (s: string) => s.split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
type Letter = { person: Contact; kind: NoteKind; talk?: Talk; added?: string[]; removed?: string[]; intro?: { name: string; company?: string } };

export default function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [aim, setAim] = useState<Aim>(EMPTY);
  const [known, setKnown] = useState<Known>(NOBODY_YET);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [talking, setTalking] = useState("");
  const [letter, setLetter] = useState<Letter | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Partial<Contact>>({ role: "hiring_manager", company: "", name: "" });
  useEffect(() => {
    const read = () => setContacts([...getContacts()]);
    read(); window.addEventListener("careeros-contacts-change", read);
    void fetch("/api/aim").then(r => (r.ok ? r.json() : null)).then(d => d && setAim(d.aim)).catch(() => {});
    void fetch("/api/known").then(r => (r.ok ? r.json() : null)).then(d => d && setKnown(d.known)).catch(() => {});
    return () => window.removeEventListener("careeros-contacts-change", read);
  }, []);
  useEffect(() => { if (letter) document.getElementById("letter")?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [letter]);

  const shown = query ? searchContacts(query) : contacts, w = week(contacts, aim, new Date(), reached(known)), more = todos(known, contacts), me = getProfile()?.name ?? "";
  const add = async () => { if (!draft.name?.trim() || !draft.company?.trim()) return; try { await addContact({ ...draft, name: draft.name.trim(), company: draft.company.trim(), role: draft.role ?? "other", source: "manual" }); setDraft({ role: "hiring_manager", company: "", name: "" }); setAdding(false); setError(""); } catch (e) { setError((e as Error).message); } };
  const field = (key: "name" | "company" | "title" | "linkedinUrl" | "email" | "location" | "notes", label: string) => <label className="field"><span>{label}</span><input value={draft[key] ?? ""} onChange={e => setDraft({ ...draft, [key]: e.target.value })} /></label>;
  const jobs = [
    ...w.due.map(p => ({ key: `d${p.id}`, p, say: `${p.name}: ${p.nextTouch! < inDays(0) ? "you meant to be in touch on" : "be in touch by"} ${day(p.nextTouch!)}`, kind: "link" as NoteKind, act: "Write" })),
    ...w.intros.map(p => ({ key: `i${p.id}`, p, say: `${p.introducedBy} offered to introduce you to ${p.name}, ${p.company}`, kind: "intro" as NoteKind, act: "Ask for it" })),
    ...w.showList.filter(p => !w.due.includes(p)).slice(0, 5).map(p => ({ key: `l${p.id}`, p, say: `${p.name} has not seen your ${versionOf(aim) > 1 ? "latest " : ""}list of companies`, kind: "list" as NoteKind, act: "Show it" })),
    ...w.drifting.slice(0, 5).map(p => ({ key: `n${p.id}`, p, say: `${p.name}: no next date, so this one will fade`, kind: null, act: "In 3 weeks" })),
  ];
  const go = (j: (typeof jobs)[number]) => {
    if (!j.kind) { void updateContact(j.p.id, { nextTouch: inDays(21) }); return; }
    const by = j.kind === "intro" ? contacts.find(c => c.name === j.p.introducedBy) : j.p;
    setLetter({ person: by ?? j.p, kind: j.kind, talk: j.p.talks?.at(-1), ...(j.kind === "intro" ? { intro: { name: j.p.name, company: j.p.company } } : {}) });
  };
  const text = letter ? note(letter.kind, aim, { me, to: letter.person.name, talk: letter.talk, added: letter.added, removed: letter.removed, intro: letter.intro, first: letter.kind === "thanks" ? inList(aim).filter(t => t.tier === "A").slice(0, 3).map(t => t.company) : undefined }) : "";

  return (
    <>
      <Header />
      <main className="page stack">
        {error && <p className="say bad" role="alert">{error}</p>}
        {contacts.length > 0 && <section className="panel pad on stack"><div><h2>This week</h2><p style={{ marginTop: 8 }}>{jobs.length || more.length || w.noWay.length ? "Half an hour, once a week. Small and regular beats a big push." : "Everyone has a next date and nobody is waiting. Come back next week."}</p></div>
          {more.length > 0 && <ul className="rows">{more.map(t => <li key={t.key + t.say} style={{ flexWrap: "wrap" }}><span style={{ flex: "1 1 220px", minWidth: 0 }}>{t.say}</span><Link className="btn small" href={`/known/?part=${t.part}`}>Open</Link></li>)}</ul>}
          {jobs.length > 0 && <ul className="rows">{jobs.slice(0, 12).map(j => <li key={j.key} style={{ flexWrap: "wrap" }}><span style={{ flex: "1 1 220px", minWidth: 0 }}>{j.say}</span><button className="btn small" onClick={() => go(j)}>{j.act}</button></li>)}</ul>}
          {w.noWay.length > 0 && <p>No way in yet at {w.noWay.map(t => t.company).join(", ")}. Ask someone who knows the field, or <Link href="/aim/">open your list</Link>.</p>}</section>}

        {letter && <section className="panel pad stack" id="letter" style={{ scrollMarginTop: 90 }}><div className="line apart"><h2>To {letter.person.name}</h2><button className="btn small" onClick={() => setLetter(null)}>Close</button></div>
          <MessageBox key={`${letter.person.id}${letter.kind}`} kind="email" draft={text} toCheck={blanks(text)} to={letter.person.email} name={letter.person.name} linkedinUrl={letter.person.linkedinUrl} channel={!letter.person.email && letter.person.linkedinUrl ? "linkedin" : "email"} about="A short personal note" onTo={email => void updateContact(letter.person.id, { email })}
            onSent={() => void updateContact(letter.person.id, { lastContactedAt: new Date().toISOString(), nextTouch: inDays(letter.kind === "link" ? 30 : 14), ...(letter.kind === "list" ? { sawList: versionOf(aim) } : {}) })} /></section>}

        <div className="line"><input className="grow" type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search people" placeholder="Search by name, company, title, email or tag" /><button className="btn main" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Add a person"}</button></div>
        {adding && <section className="panel pad on stack"><h2>Who is it?</h2><div className="two">{field("name", "Full name")}{field("company", "Company")}{field("title", "Title")}
          <label className="field"><span>They are a</span><select value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value as ContactRole })}>{(Object.keys(ROLE_LABELS) as ContactRole[]).map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></label>
          <label className="field"><span>What they can do for you</span><select value={draft.knows ?? ""} onChange={e => setDraft({ ...draft, knows: (e.target.value || undefined) as Knows | undefined })}><option value="">Not sure yet</option>{(Object.keys(KNOWS) as Knows[]).map(k => <option key={k} value={k}>{KNOWS[k]}</option>)}</select></label>
          {field("linkedinUrl", "LinkedIn link")}{field("email", "Email")}{field("location", "Location")}{field("notes", "How you know them, and what matters")}</div><p><button className="btn main" onClick={() => void add()} disabled={!draft.name?.trim() || !draft.company?.trim()}>Save this person</button></p></section>}

        {shown.length === 0 ? <div className="wallpaper empty"><Thing name="rope" /><div>{contacts.length === 0 ? <><h3><Say climb="Nobody on your rope yet" chess="Nobody here yet" /></h3><p>Start with five people who know the field you want. Then show them <Link href="/aim/">your list of companies</Link> and ask what they think.</p></> : <><h3>Nobody by that name</h3><p>Try a shorter word.</p></>}</div></div>
          : <div className="cards">{shown.map(c => <article key={c.id} className="panel stack tight">
            <div><h3>{c.name}</h3>{c.title && <p>{c.title}</p>}<p>{c.company}{c.location ? `, ${c.location}` : ""}</p></div>
            <p className="tags"><span className="tag">{c.knows ? KNOWS[c.knows] : ROLE_LABELS[c.role] ?? "Other"}</span>{c.nextTouch && <span className={`tag ${c.nextTouch < inDays(0) ? "is-bad" : ""}`}>Next: {day(c.nextTouch)}</span>}{!!c.sawList && <span className="tag">Saw list {c.sawList}</span>}</p>
            {c.introducedBy && <p className="fine">Through {c.introducedBy}</p>}{!!c.opens?.length && <p>Can open: {c.opens.join(", ")}</p>}{c.notes && <p>{c.notes}</p>}
            {!!c.talks?.length && <details><summary>{c.talks.length} {c.talks.length === 1 ? "talk" : "talks"}, last {day(c.talks.at(-1)!.at)}</summary><ul className="dots" style={{ marginTop: 8 }}>{[...c.talks].reverse().map(t => <li key={t.at}><b>{HOW[t.how]}, {day(t.at)}.</b> {t.learned}{t.promised && <><br /><small>You promised: {t.promised}</small></>}</li>)}</ul></details>}
            <div className="line"><button className="btn small main" aria-expanded={talking === c.id} onClick={() => setTalking(talking === c.id ? "" : c.id)}>We talked</button><button className="btn small" onClick={() => setLetter({ person: c, kind: "list" })}>Show my list</button>{c.linkedinUrl && <a href={c.linkedinUrl} target="_blank" rel="noopener noreferrer" className="btn small">LinkedIn</a>}</div>
            {talking === c.id && <Talked c={c} aim={aim} onDone={(l, a) => { setTalking(""); if (a) setAim(a); setLetter(l); }} onError={setError} />}
            <details><summary>Change</summary><div className="stack tight" style={{ marginTop: 10 }}>
              <label className="field"><span>What they can do for you</span><select value={c.knows ?? ""} onChange={e => void updateContact(c.id, { knows: (e.target.value || null) as Knows })}><option value="">Not sure yet</option>{(Object.keys(KNOWS) as Knows[]).map(k => <option key={k} value={k}>{KNOWS[k]}</option>)}</select></label>
              <label className="field"><span>Next time to be in touch</span><input type="date" value={c.nextTouch ?? ""} onChange={e => void updateContact(c.id, { nextTouch: e.target.value })} /></label>
              <label className="field"><span>Your short note <small>Only for people who said yes</small></span><select value={c.letter ?? ""} onChange={e => void updateContact(c.id, { letter: (e.target.value || null) as Contact["letter"] })}><option value="">Not asked</option><option value="asked">Asked, no answer yet</option><option value="yes">They said yes</option><option value="no">They said no, or stopped</option></select></label>
              <label className="check"><input type="checkbox" checked={!!c.done} onChange={e => void updateContact(c.id, { done: e.target.checked, ...(e.target.checked ? { nextTouch: "" } : {}) })} /><span>Do not remind me about them</span></label>
              {c.email && <a href={`mailto:${c.email}`} style={{ wordBreak: "break-all" }}>{c.email}</a>}<p><button className="btn small plain" onClick={() => { if (confirm(`Delete ${c.name}?`)) void deleteContact(c.id); }} aria-label={`Delete ${c.name}`}>Delete</button></p></div></details>
          </article>)}</div>}
      </main>
      <Footer />
    </>
  );
}

/** Two minutes after a talk: what was learned, what was promised, who they named, and what changes on the list. */
function Talked({ c, aim, onDone, onError }: { c: Contact; aim: Aim; onDone: (l: Letter, a?: Aim) => void; onError: (m: string) => void }) {
  const [how, setHow] = useState<Talk["how"]>("call"), [learned, setLearned] = useState(""), [promised, setPromised] = useState(""), [plus, setPlus] = useState(""), [minus, setMinus] = useState<string[]>([]), [intro, setIntro] = useState(""), [opens, setOpens] = useState(""), [next, setNext] = useState(inDays(21)), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const talk: Talk = { at: new Date().toISOString(), how, learned: learned.trim(), promised: promised.trim() }, added = names(plus).filter(n => !aim.list.some(t => t.company.toLowerCase() === n.toLowerCase()));
      let a: Aim | undefined;
      if (added.length || minus.length) {
        const list = [...aim.list.map(t => (minus.includes(t.id) ? { ...t, out: { reason: "Not the right time, from someone who knows them" } } : t)), ...added.map((company, i) => ({ id: `p${Date.now().toString(36)}${i}`, company, group: aim.groups[0]?.id ?? "", why: "", tier: "B" as const, stage: "new" as const, from: c.name, addedAt: talk.at }))];
        const r = await fetch("/api/aim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save", aim: { ...aim, list } }) }), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "The list could not be saved. Try again."); a = d.aim;
      }
      const [who, at] = intro.split(/\s+at\s+|,\s*/), named = who?.trim() ? { name: who.trim(), company: at?.trim() || c.company } : undefined;
      const known = named && getContacts().find(p => p.name.toLowerCase() === named.name.toLowerCase() && p.company.toLowerCase() === named.company.toLowerCase());
      if (known) await updateContact(known.id, { introducedBy: c.name }); else if (named) await addContact({ ...named, role: "other", source: "manual", introducedBy: c.name });
      if (!await updateContact(c.id, { talks: [...(c.talks ?? []), talk].slice(-50), lastContactedAt: talk.at, nextTouch: next, ...(opens.trim() ? { opens: [...new Set([...(c.opens ?? []), ...names(opens)])] } : {}) })) throw new Error("It could not be saved. Try again.");
      onError(""); onDone({ person: c, kind: "thanks", talk, added, removed: aim.list.filter(t => minus.includes(t.id)).map(t => t.company), intro: named }, a);
    } catch (e) { onError((e as Error).message); setBusy(false); }
  };
  return <div className="well stack tight">
    <div className="chips" role="group" aria-label="How">{(Object.keys(HOW) as Talk["how"][]).map(h => <button key={h} type="button" className="chip" aria-pressed={how === h} onClick={() => setHow(h)}>{HOW[h]}</button>)}</div>
    <label className="field"><span>What did you learn?</span><textarea rows={2} value={learned} onChange={e => setLearned(e.target.value)} maxLength={600} /></label>
    <label className="field"><span>What did you promise?</span><input value={promised} onChange={e => setPromised(e.target.value)} maxLength={300} placeholder="send them my page" /></label>
    <label className="field"><span>Companies they would add <small>With commas between</small></span><input value={plus} onChange={e => setPlus(e.target.value)} maxLength={400} /></label>
    {inList(aim).length > 0 && <details><summary>Any they would cross off?{minus.length ? ` ${minus.length} chosen` : ""}</summary><div className="chips" style={{ marginTop: 8 }}>{inList(aim).map(t => <button key={t.id} type="button" className="chip" aria-pressed={minus.includes(t.id)} onClick={() => setMinus(m => (m.includes(t.id) ? m.filter(x => x !== t.id) : [...m, t.id]))}>{t.company}</button>)}</div></details>}
    <label className="field"><span>Someone they will introduce you to <small>Name at company</small></span><input value={intro} onChange={e => setIntro(e.target.value)} maxLength={200} placeholder="Priya Shah at Acme" /></label>
    <label className="field"><span>Companies they can open a door to</span><input value={opens} onChange={e => setOpens(e.target.value)} maxLength={300} /></label>
    <label className="field"><span>Next time to be in touch</span><input type="date" value={next} min={inDays(0)} onChange={e => setNext(e.target.value)} /></label>
    <p><button className="btn main" disabled={busy || (!learned.trim() && !promised.trim() && !plus.trim() && !intro.trim())} onClick={() => void save()}>{busy ? "Saving..." : "Keep it, and write a thank you"}</button></p>
  </div>;
}
