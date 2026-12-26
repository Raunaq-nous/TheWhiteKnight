"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Footer, Header, Hold, shapeOf } from "../components";
import { MessageBox } from "../message-box";
import { Examples, Words } from "../lines-field";
import { CHANGES, EXAMPLES, IN_THE_CALL, WAY_ADVICE } from "../../lib/aim-examples";
import { dutyLines, titleRow } from "../../lib/duty-lines";
import { CREDIT } from "../../lib/known";
import { getContacts, updateContact, type Contact } from "../../lib/contacts-store";
import { getApplications } from "../../lib/store";
import { getProfile } from "../../lib/profile";
import { blanks, EMPTY, EVERYWHERE, harsh, inList, KNOWS, leftOut, listText, MOST_GROUPS, MOST_OUT, NOTES, note, pageText, RATINGS, STAGES_AIM, versionOf, waysIn, WAYS, type Aim, type AimStage, type Group, type NoteKind, type OnePage, type Target, type Way } from "../../lib/aim";

const PAINT = ["orange", "blue", "mint"], today = () => new Date().toISOString();
const id = () => Math.random().toString(36).slice(2, 10);
const BLANK: OnePage = { line: "", strongest: [], jobs: [], proof: [], roles: [], notFor: [], blurb: "", headline: "", about: "", madeAt: "" };
const toLines = (s: string) => s.split("\n").map(x => x.trim()).filter(Boolean);
const PARTS = [["list", "The companies"], ["page", "Your page"], ["show", "Show it to someone"]] as const;

/** Text of several lines, kept as typed until the field is left. */
function Lines({ label, hint, value, onSave, rows = 3 }: { label: string; hint?: string; value: string[]; onSave: (v: string[]) => void; rows?: number }) {
  const [t, setT] = useState(value.join("\n"));
  useEffect(() => { setT(value.join("\n")); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [value.join("\n")]);
  return <label className="field"><span>{label} {hint && <small>{hint}</small>}</span><textarea rows={rows} value={t} onChange={e => setT(e.target.value)} onBlur={() => { const v = toLines(t); if (v.join("\n") !== value.join("\n")) onSave(v); }} /></label>;
}
export default function AimPage() {
  const [a, setA] = useState<Aim | null>(null);
  const [people, setPeople] = useState<Contact[]>([]);
  const [part, setPart] = useState<(typeof PARTS)[number][0]>("list");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  const call = async (body?: object) => { const r = await fetch("/api/aim", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "That did not work. Try again."); return d; };
  useEffect(() => { void call().then(d => setA(d.aim)).catch(e => setError((e as Error).message)); const read = () => setPeople([...getContacts()]); read(); window.addEventListener("careeros-contacts-change", read); return () => window.removeEventListener("careeros-contacts-change", read); }, []);
  // One save after another, so an older one can never land last.
  const save = (next: Aim) => { setA(next); saving.current = saving.current.then(() => call({ action: "save", aim: next })).then(() => setError(""), e => setError(`Not saved: ${(e as Error).message}`)); };
  const ai = async (what: string, body: object, then?: (d: { aim: Aim; added?: number; dropped?: string[] }) => void) => { setBusy(what); setError(""); setSaid(""); try { await saving.current; const d = await call(body); setA(d.aim); then?.(d); } catch (e) { setError((e as Error).message); } finally { setBusy(""); } };
  if (!a) return <><Header /><main className="page">{error ? <p className="say bad" role="alert">{error}</p> : "Loading..."}</main></>;

  const groups = (next: Group[]) => save({ ...a, groups: next }), list = (next: Target[]) => save({ ...a, list: next }), page = a.page ?? BLANK, setPage = (c: Partial<OnePage>) => save({ ...a, page: { ...page, ...c, madeAt: page.madeAt || today() } });
  const change = (t: Target, c: Partial<Target>) => list(a.list.map(x => (x.id === t.id ? { ...x, ...c } : x)));
  const empty = !a.groups.length && !a.list.length && !a.page;
  return (
    <>
      <Header />
      <main className="page stack">
        {error && <p className="say bad" role="alert">{error}</p>}
        {said && <p className="say" role="status">{said}</p>}
        {empty ? <section className="panel pad on stack"><div><h2>Start with who needs you</h2><p style={{ marginTop: 8 }}>It reads your profile and writes a first version: what you are good for, and two or three kinds of company that need it. You change it until it is true.</p></div>
          <div className="line"><button className="btn main big" disabled={!!busy} onClick={() => void ai("both", { action: "propose", what: "both" }, () => setSaid("A first version is ready. Read it critically: it is yours to change."))}>{busy ? "Thinking, about a minute..." : "Write a first version"}</button><button className="btn big" disabled={!!busy} onClick={() => save({ ...a, groups: [{ id: id(), name: "My first kind of company", role: "", why: [], mustHave: [], filters: "", ways: [], rate: {} }] })}>I will write it myself</button></div></section>
          : <div className="chips" role="tablist">{PARTS.map(([k, n]) => <button key={k} role="tab" type="button" className="chip" aria-selected={part === k} aria-pressed={part === k} onClick={() => setPart(k)}>{n}</button>)}</div>}

        {!empty && part === "list" && <>
          {a.groups.map((g, i) => <GroupBox key={g.id} g={g} i={i} a={a} people={people} busy={busy} onGroup={c => groups(a.groups.map(x => (x.id === g.id ? { ...x, ...c } : x)))} onRemove={() => { if (confirm(`Take off "${g.name}"? Its companies stay, under Others.`)) groups(a.groups.filter(x => x.id !== g.id)); }} onChange={change} onDrop={t => list(a.list.filter(x => x.id !== t.id))}
            onAdd={(company, website) => { if (a.list.some(t => t.company.toLowerCase() === company.toLowerCase())) { setError(`${company} is on your list already.`); return; } setError(""); list([...a.list, { id: id(), company, website: website || undefined, group: g.id, why: "", tier: "B", stage: "new", from: "you", addedAt: today() }]); }}
            onSuggest={() => void ai(g.id, { action: "companies", group: g.id }, d => setSaid(`${d.added} added, marked as suggested. Take off what does not fit.${d.dropped?.length ? ` Left out because their website could not be confirmed: ${d.dropped.join(", ")}.` : ""}`))} />)}
          <Others a={a} people={people} onChange={change} onDrop={t => list(a.list.filter(x => x.id !== t.id))} />
          {a.groups.length < MOST_GROUPS ? <p><button className="btn" onClick={() => groups([...a.groups, { id: id(), name: "Another kind of company", role: "", why: [], mustHave: [], filters: "", ways: [], rate: {} }])}>Add a kind of company</button></p> : <p className="fine">Three kinds is the most. With more, nobody can tell what you are looking for.</p>}
          <LeftOut a={a} onChange={change} />
        </>}

        {!empty && part === "page" && <>
          <section className="panel pad stack"><div className="line apart"><div style={{ flex: "1 1 260px" }}><h2>What you are good for</h2><p style={{ marginTop: 8 }}>One page. It decides which companies belong on your list, and what people say when they introduce you.</p></div><button className="btn" disabled={!!busy} onClick={() => { if (!a.page || confirm("Write your page again? What is there now is replaced.")) void ai("page", { action: "propose", what: "page" }); }}>{busy === "page" ? "Thinking..." : a.page ? "Write it again" : "Write it from my profile"}</button></div>
            <Words label="In one sentence" hint="Who you help, to get what, and how" value={page.line} onSave={line => setPage({ line })} rows={2} />
            <Examples items={EXAMPLES.line} />
            <div className="two"><Lines label="Where you are strongest" hint="One a line" value={page.strongest} onSave={strongest => setPage({ strongest })} /><Lines label="What gets done when you are there" hint="One a line" value={page.jobs} onSave={jobs => setPage({ jobs })} /></div>
            <Lines label="Proof" hint="What was wrong, what you did, what changed. One a line" rows={6} value={page.proof.map(p => p.text)} onSave={v => setPage({ proof: v.map(text => page.proof.find(p => p.text === text) ?? { text, from: "" }) })} />
            <Examples items={EXAMPLES.proof} label="See examples of proof" />
            {page.proof.some(p => p.from) && <details><summary>Where each comes from in your profile</summary><ul className="dots" style={{ marginTop: 8 }}>{page.proof.filter(p => p.from).map(p => <li key={p.text}>{p.text}<br /><small>&ldquo;{p.from}&rdquo;</small></li>)}</ul></details>}
            <div className="two"><Lines label="Roles that fit" hint="One a line" value={page.roles} onSave={roles => setPage({ roles })} /><Lines label="Not for you" hint="Saying no makes the rest believable" value={page.notFor} onSave={notFor => setPage({ notFor })} /></div>
            {a.page && <p className="line"><CopyText text={pageText(a)} label="Copy the page" /></p>}</section>
          <section className="panel pad stack"><div><h2>Say the same everywhere</h2><p style={{ marginTop: 8 }}>People look you up before they answer. If your resume, LinkedIn and what a friend says differ, they stop there.</p></div>
            <Copyable label="Two lines a friend can forward" value={page.blurb} onSave={blurb => setPage({ blurb })} rows={3} max={600} />
            <Copyable label="LinkedIn: the line under your name" value={page.headline} onSave={headline => setPage({ headline })} rows={2} max={220} />
            {titleRow(page.headline) && <p className="is-bad">This is a row of titles. Say what you do, and for whom.</p>}<Examples items={EXAMPLES.headline} label="See examples of this line" />
            <Copyable label="LinkedIn: About" value={page.about} onSave={about => setPage({ about })} rows={9} max={2600} />
            <fieldset className="stack tight" style={{ border: 0, padding: 0, margin: 0 }}><legend><h3>On your LinkedIn page</h3></legend>{EVERYWHERE.map(([k, t]) => <label key={k} className="check"><input type="checkbox" checked={a.done.includes(k)} onChange={e => save({ ...a, done: e.target.checked ? [...a.done, k] : a.done.filter(x => x !== k) })} /><span>{t}</span></label>)}</fieldset></section>
          <Duties />
        </>}

        {!empty && part === "show" && <Show a={a} people={people} onVersion={async () => { await saving.current; const d = await call({ action: "version" }); setA(d.aim); return versionOf(d.aim); }} />}
      </main>
      <Footer />
    </>
  );
}

function GroupBox({ g, i, a, people, busy, onGroup, onRemove, onAdd, onSuggest, onChange, onDrop }: { g: Group; i: number; a: Aim; people: Contact[]; busy: string; onGroup: (c: Partial<Group>) => void; onRemove: () => void; onAdd: (company: string, website: string) => void; onSuggest: () => void; onChange: (t: Target, c: Partial<Target>) => void; onDrop: (t: Target) => void }) {
  const mine = inList(a).filter(t => t.group === g.id).sort((x, y) => x.tier.localeCompare(y.tier) || x.company.localeCompare(y.company)), [name, setName] = useState(""), rates = Object.values(g.rate), add = () => { const m = name.match(/^(.*?)[\s,]+((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+\S*)$/); onAdd((m ? m[1] : name).trim(), m ? m[2] : ""); setName(""); };
  return <section className="panel pad stack">
    <div className="line start" style={{ gap: 16 }}><Hold paint={PAINT[i % 3]} shape={i + 2} w={56} h={46} /><div className="grow"><h2>{g.name}</h2><p style={{ marginTop: 4 }}>{g.role || "Which role there?"}</p>{g.why.length > 0 && <ul className="dots" style={{ marginTop: 8 }}>{g.why.map(w => <li key={w}>{w}</li>)}</ul>}</div></div>
    <details><summary>Change this kind{rates.length ? `, you gave it ${rates.reduce((s, n) => s + n, 0)} of ${RATINGS.length * 5}` : ""}</summary><div className="stack" style={{ marginTop: 14 }}>
      <Words label="The kind of company" hint="Three to five features together, not just an industry" value={g.name} onSave={v => v && onGroup({ name: v })} max={140} /><Examples items={EXAMPLES.kind} /><Words label="Your role there" value={g.role} onSave={role => onGroup({ role })} max={160} />
      <div className="two"><Lines label="Why they need you" hint="Problems they usually have" value={g.why} onSave={why => onGroup({ why })} /><Lines label="Must be true for you" value={g.mustHave} onSave={mustHave => onGroup({ mustHave })} /></div>
      <Words label="How to recognise one" hint="Industry, size, owner, place, what is going on there" value={g.filters} onSave={filters => onGroup({ filters })} />
      <div className="field"><span>Best ways in <small>Two or three</small></span><div className="chips">{(Object.keys(WAYS) as Way[]).map(w => <button key={w} type="button" className="chip" aria-pressed={g.ways.includes(w)} disabled={!g.ways.includes(w) && g.ways.length >= 3} onClick={() => onGroup({ ways: g.ways.includes(w) ? g.ways.filter(x => x !== w) : [...g.ways, w] })}>{WAYS[w]}</button>)}</div>{g.ways.length > 0 && <ul className="dots">{g.ways.map((w, n) => <li key={w}><b>{WAYS[w]}{n === 2 ? ", as a spare" : ""}.</b> {WAY_ADVICE[w]}{w === "events" || w === "public" ? <> <Link href={`/known/?part=${w === "events" ? "events" : "note"}`}>Plan it</Link></> : null}</li>)}</ul>}</div>
      <div className="stack tight"><b>How good a fit is it?</b>{RATINGS.map(([k, l]) => <div key={k} className="line apart"><span style={{ flex: "1 1 200px" }}>{l}</span><div className="chips" role="group" aria-label={l}>{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" className="chip" aria-pressed={g.rate[k] === n} aria-label={`${n} of 5`} onClick={() => onGroup({ rate: { ...g.rate, [k]: n } })}>{n}</button>)}</div></div>)}</div>
      <p><button className="btn small plain" onClick={onRemove}>Take this kind off</button></p></div></details>
    {mine.length > 0 ? <ul className="rows">{mine.map(t => <Row key={t.id} t={t} people={people} onChange={c => onChange(t, c)} onDrop={() => onDrop(t)} out={leftOut(a).length} />)}</ul> : <p className="fine">No companies yet. Write down the ones you can think of first: ten from memory is a good start.</p>}
    <form className="line" onSubmit={e => { e.preventDefault(); if (name.trim()) add(); }}><input className="grow" value={name} onChange={e => setName(e.target.value)} maxLength={160} aria-label={`Add a company to ${g.name}`} placeholder="Add a company, and its website if you like" /><button className="btn" disabled={!name.trim()}>Add</button><button type="button" className="btn" disabled={!!busy} onClick={onSuggest}>{busy === g.id ? "Looking..." : "Suggest some"}</button></form>
  </section>;
}

function Row({ t, people, onChange, onDrop, out }: { t: Target; people: Contact[]; onChange: (c: Partial<Target>) => void; onDrop: () => void; out: number }) {
  const [open, setOpen] = useState(false), [leaving, setLeaving] = useState(false), [reason, setReason] = useState(""), ways = waysIn(t, people), jobs = getApplications().filter(j => j.company.toLowerCase() === t.company.toLowerCase());
  return <li style={{ display: "block" }}><div className="line apart start"><div style={{ flex: "1 1 220px", minWidth: 0 }}><b>{t.company}</b> <span className="tag">{t.tier}</span>{t.hiring && <span className="tag is-good">Hiring now</span>}{t.from !== "you" && <small> {t.from === "suggested" ? "suggested" : `from ${t.from}`}</small>}<br />{t.why && <span>{t.why}<br /></span>}<small>{STAGES_AIM[t.stage]}. {ways.length ? `Way in: ${ways.slice(0, 3).map(p => p.name).join(", ")}` : "No way in yet"}{t.news ? `. News: ${t.news}` : ""}</small></div><button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : "Open"}</button></div>
    {open && <div className="well stack tight" style={{ marginTop: 10 }}>
      <Words label="Why this one" value={t.why} onSave={why => onChange({ why })} max={240} />
      <Words label="What changed there lately" hint="A new leader, money raised, a launch, a problem in the news: your reason to write" value={t.news ?? ""} onSave={news => onChange({ news: news || undefined })} />
      {!t.news && <div className="chips" role="group" aria-label="Common changes">{CHANGES.map(x => <button key={x} type="button" className="chip" onClick={() => onChange({ news: x })}>{x}</button>)}</div>}
      <p><a href={`https://news.google.com/search?q=${encodeURIComponent(`"${t.company}"`)}`} target="_blank" rel="noopener noreferrer">Look for news about {t.company}</a></p>
      <div className="line"><div className="chips" role="group" aria-label="How much you want it">{(["A", "B", "C"] as const).map(x => <button key={x} type="button" className="chip" aria-pressed={t.tier === x} onClick={() => onChange({ tier: x })}>{x === "A" ? "A: the best few" : x === "B" ? "B: good" : "C: possible"}</button>)}</div></div>
      <label className="field"><span>Where it stands</span><select value={t.stage} onChange={e => onChange({ stage: e.target.value as AimStage })}>{(Object.keys(STAGES_AIM) as AimStage[]).map(s => <option key={s} value={s}>{STAGES_AIM[s]}</option>)}</select></label>
      {ways.length > 0 ? <p>{ways.map(p => `${p.name}${p.title ? `, ${p.title}` : ""}`).join("; ")}. <Link href="/contacts/">Open People</Link></p> : <p className="fine">Nobody yet. Look at <a href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(t.company)}`} target="_blank" rel="noopener noreferrer">who works there on LinkedIn</a>, or ask someone who knows the field.</p>}
      <div className="line">{t.website && <a className="btn small" href={t.website} target="_blank" rel="noopener noreferrer">Their website</a>}{jobs.map(j => <Link key={j.id} className="btn small" href={`/application/?slug=${encodeURIComponent(j.slug)}`}>Your saved job: {j.role}</Link>)}<button className="btn small" onClick={() => setLeaving(!leaving)}>Not for now</button><button className="btn small plain" onClick={onDrop}>Take it off</button></div>
      {leaving && <form className="stack tight" onSubmit={e => { e.preventDefault(); if (reason.trim()) onChange({ out: { reason: reason.trim() } }); }}><label className="field"><span>Why not now? <small>Others will see this: fit, scope, place or time</small></span><input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="They filled this role last month" /></label><Examples items={EXAMPLES.out} label="See fair reasons" />{harsh(reason) && <p className="is-bad" role="alert">This sounds like gossip. Say it as fit, scope, place or time, or it reflects on you.</p>}{out >= MOST_OUT && <p className="fine">You have left out {out} already. A few show judgement; many look hard to please.</p>}<p><button className="btn small main" disabled={!reason.trim() || harsh(reason)}>Leave it out for now</button></p></form>}
    </div>}</li>;
}
function Others({ a, people, onChange, onDrop }: { a: Aim; people: Contact[]; onChange: (t: Target, c: Partial<Target>) => void; onDrop: (t: Target) => void }) {
  const l = inList(a).filter(t => !a.groups.some(g => g.id === t.group));
  return l.length ? <section className="panel pad"><h2>Others</h2><ul className="rows" style={{ marginTop: 14 }}>{l.map(t => <Row key={t.id} t={t} people={people} onChange={c => onChange(t, c)} onDrop={() => onDrop(t)} out={leftOut(a).length} />)}</ul></section> : null;
}
function LeftOut({ a, onChange }: { a: Aim; onChange: (t: Target, c: Partial<Target>) => void }) {
  const l = leftOut(a);
  return <section className="panel pad stack"><div><h2>Looked at, not for now</h2><p style={{ marginTop: 8 }}>{l.length ? "Show these too. People love to say why you are right, or wrong, and that is how you learn what is going on." : "A few companies that seem to fit but that you leave out, with a fair reason. It shows you looked closely. Open a company and choose Not for now."}</p></div>{l.length > 0 && <ul className="rows">{l.map(t => <li key={t.id} style={{ flexWrap: "wrap" }}><div style={{ flex: "1 1 220px", minWidth: 0 }}><b>{t.company}</b>: {t.out!.reason}<Words label="I would look again if" value={t.out!.unless ?? ""} onSave={unless => onChange(t, { out: { ...t.out!, unless: unless || undefined } })} max={200} /></div><button className="btn small" onClick={() => onChange(t, { out: undefined })}>Back on the list</button></li>)}</ul>}</section>;
}
function CopyText({ text, label }: { text: string; label: string }) { const [ok, setOk] = useState(false); return <button className="btn small" disabled={!text} onClick={() => void navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}>{ok ? "Copied" : label}</button>; }
/** Lines in the profile that say a duty and not a result. */
function Duties() {
  const l = dutyLines(getProfile());
  return l.length ? <section className="panel pad stack"><div><h2>Say what changed</h2><p style={{ marginTop: 8 }}>These lines in your profile say what you were responsible for. What was different because you were there? A number helps, but only a true one.</p></div><ul className="dots">{l.map(x => <li key={x.company + x.line}>{x.line} <small>{x.company}</small></li>)}</ul><Examples items={EXAMPLES.proof} label="See how others say it" /><p><Link className="btn" href="/profile/edit/?tab=Experience">Change them in my profile</Link></p></section> : null;
}
function Copyable({ label, value, onSave, rows, max }: { label: string; value: string; onSave: (v: string) => void; rows: number; max: number }) {
  const [ok, setOk] = useState(false);
  return <div className="stack tight"><Words label={label} hint={`${value.length} of ${max} characters`} value={value} onSave={onSave} rows={rows} max={max} /><p><button className="btn small" disabled={!value} onClick={() => void navigator.clipboard.writeText(value).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}>{ok ? "Copied" : "Copy"}</button></p></div>;
}

function Show({ a, people, onVersion }: { a: Aim; people: Contact[]; onVersion: () => Promise<number> }) {
  const me = getProfile()?.name ?? "", [out, setOut] = useState(true), [kind, setKind] = useState<NoteKind>("list"), [who, setWho] = useState(""), [target, setTarget] = useState(""), [busy, setBusy] = useState(false), [ok, setOk] = useState("");
  const p = people.find(x => x.id === who), t = inList(a).find(x => x.id === target), text = listText(a, me, { out }), n = inList(a).length, start = kind === "start", helpers = [...people].sort((x, y) => Number(!!y.knows) - Number(!!x.knows) || x.name.localeCompare(y.name));
  const draft = note(kind, a, { me, to: p?.name, target: t }), shown = async (then: () => void) => { setBusy(true); try { const v = await onVersion(); if (p) void updateContact(p.id, { sawList: v }); then(); } finally { setBusy(false); } };
  return <>
    <section className="panel pad stack"><div className="line apart"><div style={{ flex: "1 1 260px" }}><h2>Your list on one page</h2><p style={{ marginTop: 8 }}>Send it, or share your screen, and ask one question: what do you think of this list? It is easier to answer than a favour, and it brings names, warnings and introductions.</p></div></div>
      {n ? <><pre className="paper" id="sheet" tabIndex={0}>{text}</pre>{leftOut(a).length > 0 && <label className="check"><input type="checkbox" checked={out} onChange={e => setOut(e.target.checked)} /><span>Show the ones I leave out as well</span></label>}
        <div className="line"><button className="btn main" disabled={busy} onClick={() => void navigator.clipboard.writeText(text).then(() => shown(() => { setOk("Copied"); setTimeout(() => setOk(""), 1500); }))}>{ok || "Copy the page"}</button><button className="btn" disabled={busy} onClick={() => void shown(() => setTimeout(() => window.print(), 100))}>Print or save as PDF</button></div>
        {a.versions.length > 0 && <p className="fine">Version {versionOf(a)}. {a.versions.at(-1)!.n > 1 && `Since the one before: ${a.versions.at(-1)!.added.length} added, ${a.versions.at(-1)!.removed.length} taken off.`}</p>}</> : <p>Put some companies on your list first.</p>}</section>
    <section className="panel pad stack"><h2>In the call</h2><ol className="dots">{IN_THE_CALL.map(x => <li key={x}>{x}</li>)}</ol><p className="fine">{CREDIT} Afterwards, open People and press We talked.</p></section>
    <section className="panel pad stack"><div><h2>Write to someone</h2><p style={{ marginTop: 8 }}>These are starting points in your own words. Nothing is sent by itself.</p></div>
      <div className="chips" role="group" aria-label="What to write">{(["list", "recruiter", "start", "page"] as NoteKind[]).map(k => <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{NOTES[k]}</button>)}</div>
      <div className="two"><label className="field"><span>To</span><select value={who} onChange={e => setWho(e.target.value)}><option value="">Someone not in People yet</option>{helpers.map(x => <option key={x.id} value={x.id}>{x.name}, {x.knows ? KNOWS[x.knows] : x.company}</option>)}</select></label>
        {start && <label className="field"><span>About which company</span><select value={target} onChange={e => setTarget(e.target.value)}><option value="">Choose one</option>{inList(a).map(x => <option key={x.id} value={x.id}>{x.company}{x.news ? ", with news" : ""}</option>)}</select></label>}</div>
      {start && t && !t.news && <p className="fine">Write what changed at {t.company} first: open it under The companies. A reason to write now is what gets an answer.</p>}
      <MessageBox key={`${kind}${who}${target}${versionOf(a)}`} kind="email" draft={draft} toCheck={blanks(draft)} to={p?.email} name={p?.name} linkedinUrl={p?.linkedinUrl} channel={p && !p.email && p.linkedinUrl ? "linkedin" : "email"} about="A person choosing companies to work for" onSent={() => { if (!p) return; void onVersion().then(v => updateContact(p.id, { lastContactedAt: today(), nextTouch: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10), ...(kind === "list" ? { sawList: v } : {}) })); }} /></section>
  </>;
}
