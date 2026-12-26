"use client";

import { useState } from "react";
import Link from "next/link";
import { updateApplication, type Application } from "../lib/store";
import { getProfile, saveProfile } from "../lib/profile";
import { KIND_LABEL, SOLVER_KINDS, solverProblems, type ProblemSolver, type SolverTool } from "../lib/problem-solver";
import { scheduleFollowUp } from "../lib/notifications";
import { noteSent } from "../lib/results-client";
import { withAddress, type PeopleSet } from "../lib/people-set";
import { AddPerson } from "./add-person";
import { MessageBox } from "./message-box";

const STATE: Record<SolverTool["status"], string> = { idea: "An idea", building: "Building it", built: "Built" };

/** One job's hardest problem, what will get in the way, their answer, a small tool to build, and the message made of it. */
export function ProblemSolverPanel({ app, onChange, onPeople }: { app: Application; onChange: (s: ProblemSolver) => void; onPeople: (p: PeopleSet) => void }) {
  const s = app.solver ?? null, people = app.peopleSet, person = people?.hiringManager ?? people?.otherManagers?.[0] ?? people?.referrals?.[0], as = person && !people?.hiringManager && !people?.otherManagers?.[0] ? "referral" : "hiring";
  const [own, setOwn] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [link, setLink] = useState(s?.tool.link ?? "");
  const [found, setFound] = useState(s?.tool.found ?? "");
  const save = (next: ProblemSolver) => { onChange(next); void updateApplication(app.id, { solver: next }); };
  const call = async (what: string, body: object) => {
    setBusy(what); setError("");
    try { const r = await fetch("/api/solver", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appId: app.id, ...body }) }), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error ?? "That did not work. Try again."); save(d.solver); setOwn(""); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  // Messages already written stay; what they say about the tool is checked again below, as it now stands.
  const tool = (c: Partial<SolverTool>) => s && save({ ...s, tool: { ...s.tool, ...c } });
  const badLink = !!link.trim() && !/^https?:\/\/[^\s.]+\.\S+$/.test(link.trim());
  const addToProfile = async () => {
    const p = getProfile(); if (!p || !s) return;
    const t = s.tool, ok = await saveProfile({ ...p, projects: [...(p.projects ?? []), { id: `solver-${app.id}`, name: t.name, description: t.does, stack: t.learn.join(", "), outcomes: t.found ?? "", ...(t.link ? { repoUrl: t.link } : {}), kind: "side_build", kindConfirmed: true }] });
    if ((ok as unknown) !== false) save({ ...s, tool: { ...t, inProfile: true } });
  };
  return (
    <section className="panel pad stack" id="solve">
      <div><h2>Solve their problem first</h2><p style={{ marginTop: 8 }}>The problem behind this job, what will get in the way, your answer to it, and a small tool that shows you mean it.</p></div>
      {error && <p className="say bad" role="alert">{error}</p>}
      {!s && <><label className="field"><span>Do you already see their problem? <small>Leave empty to read it from the posting</small></span><input value={own} onChange={e => setOwn(e.target.value)} maxLength={600} /></label><p><button className="btn main" disabled={!!busy} onClick={() => void call("make", { action: "make", own })}>{busy ? "Thinking, about a minute..." : "Work out the problem"}</button></p></>}
      {s && <>
        <div className="well stack tight"><h3>{s.problem}</h3>{s.who && <p>Felt by {s.who.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}.</p>}{s.quote ? <p className="fine">The posting says: &ldquo;{s.quote}&rdquo;</p> : <p className="fine">This is your own reading. The posting does not say it.</p>}</div>
        <div><h3>What will get in the way</h3><ol className="stack" style={{ marginTop: 12, listStyle: "decimal", paddingLeft: 22 }}>{s.roadblocks.map(r => <li key={r.id}><b>{r.title}</b><br />{r.when}<br /><span className={`tag ${r.basis === "done" ? "is-good" : ""}`} style={{ margin: "6px 6px 6px 0", display: "inline-block" }}>{r.basis === "done" ? "You have done this" : "What you would try"}</span>{r.answer}{r.yours && <small style={{ display: "block" }}>From your profile: &ldquo;{r.yours}&rdquo;</small>}<small style={{ display: "block" }}>{r.quote ? <>The posting hints at it: &ldquo;{r.quote}&rdquo;</> : "Our own reasoning, not from the posting"}</small></li>)}</ol></div>
        <div className="well stack tight">
          <div className="line apart"><h3>Build this: {s.tool.name}</h3><span className="tag">{STATE[s.tool.status]}</span></div>
          <p>{s.tool.does} About {s.tool.hours} hours, on made-up or public data.</p>
          <p className="fine">Goes in: {s.tool.input}. Comes out: {s.tool.output}. What someone there sees in a minute: {s.tool.shows}.</p>
          <details open={s.tool.status !== "built"}><summary>Step by step</summary><ol style={{ listStyle: "decimal", paddingLeft: 22, marginTop: 8 }}>{s.tool.steps.map(x => <li key={x}>{x}</li>)}</ol></details>
          {s.tool.learn.length > 0 && <p>Study first: {s.tool.learn.map((l, i) => <span key={l}>{i > 0 && ", "}<Link href={`/learn/?skill=${encodeURIComponent(l)}`}>{l}</Link></span>)}</p>}
          {s.tool.status === "idea" && <p><button className="btn small main" onClick={() => tool({ status: "building" })}>I am building it</button></p>}
          {s.tool.status === "building" && <><div className="two"><label className="field"><span>Link to it <small>If it is online</small></span><input type="url" value={link} onChange={e => setLink(e.target.value)} placeholder="https://" aria-invalid={badLink} /></label><label className="field"><span>What did it show you?</span><input value={found} onChange={e => setFound(e.target.value)} maxLength={400} placeholder="In your own words, with the number if there is one" /></label></div>
            <div className="line"><button className="btn small main" disabled={badLink || (!link.trim() && !found.trim())} onClick={() => tool({ status: "built", builtAt: new Date().toISOString(), link: link.trim() || undefined, found: found.trim() || undefined })}>I have built it</button><button className="btn small plain" onClick={() => tool({ status: "idea" })}>Not yet after all</button></div></>}
          {s.tool.status === "built" && <><p>{s.tool.found && <>It showed: {s.tool.found}. </>}{s.tool.link && <a href={s.tool.link} target="_blank" rel="noopener noreferrer">Open it</a>}</p><div className="line">{!s.tool.inProfile ? <button className="btn small main" onClick={() => void addToProfile()}>Add it to what I have done</button> : <span className="is-good">It is in your profile now, so resumes can use it.</span>}<button className="btn small plain" onClick={() => tool({ status: "building" })}>Change this</button></div></>}
        </div>
        <div className="stack tight"><h3>The message</h3>
          <p>{s.tool.status === "built" ? "It says that you built the tool." : s.tool.status === "building" ? "It says that you are building the tool. It gets stronger once you have." : "It says what you would build. It gets much stronger once you have built it."}{s.kind !== "other" && " It ends by asking for a referral or, failing that, a good problem to work on."}</p>
          <div className="line"><span>This job is</span><div className="chips" role="group" aria-label="Kind of job">{SOLVER_KINDS.map(k => <button key={k} type="button" className="chip" aria-pressed={s.kind === k} onClick={() => { if (k !== s.kind) save({ ...s, kind: k }); }}>{KIND_LABEL[k]}</button>)}</div></div>
          <div className="line">{(["email", "linkedin"] as const).map(c => <button key={c} className={c === "email" ? "btn main" : "btn"} disabled={!!busy} onClick={() => void call(c, { action: "message", channel: c, as, ...(person ? { to: { name: person.name, title: person.title } } : {}) })}>{busy === c ? "Writing..." : `${s.messages?.some(m => m.channel === c) ? "Write again" : "Write"}: ${c === "email" ? "email" : "LinkedIn message"}`}</button>)}</div>
          {person ? <p className="fine">To {person.name}{person.title ? `, ${person.title}` : ""}.</p> : <p className="fine">Nobody is chosen yet, so it says [First Name].</p>}
          <details open={!person}><summary>{person ? "Write to someone else" : "Who are you writing to?"}</summary><div style={{ marginTop: 10 }}><AddPerson app={app} onAdd={set => { onPeople(set); void updateApplication(app.id, { peopleSet: set }); }} /></div></details>
        </div>
        {s.messages?.map(m => <div key={m.channel}><h4>{m.channel === "email" ? "Email" : "LinkedIn message"}{m.to ? ` to ${m.to}` : ""}</h4><MessageBox kind={m.channel === "email" ? "email" : "linkedin"} draft={m.draft} toCheck={[...m.toCheck, ...solverProblems(m.draft, s), ...(/\[First Name\]/i.test(m.draft) ? ["Put in the name of the person instead of [First Name]"] : [])]} to={m.to && person?.name === m.to ? person?.email : undefined} name={m.to} linkedinUrl={m.to && person?.name === m.to ? person?.linkedinUrl : undefined} appId={app.id} hasResume={!!app.resumeContent} subjectIdea={`${app.role} at ${app.company}`} onTo={t => { if (people && m.to) { const set = withAddress(people, m.to, t); onPeople(set); void updateApplication(app.id, { peopleSet: set }); } }} onChange={draft => save({ ...s, messages: s.messages!.map(x => (x.channel === m.channel ? { ...x, draft } : x)) })} onSent={() => { void noteSent(app.id, m.channel, m.to ?? "", person?.title); scheduleFollowUp(app.slug, app.company, app.role, 5, { name: m.to }); }} /></div>)}
        <details><summary>Start again with another problem</summary><div className="stack tight" style={{ marginTop: 10 }}><label className="field"><span>The problem, in your words <small>Or leave empty</small></span><input value={own} onChange={e => setOwn(e.target.value)} maxLength={600} /></label><p><button className="btn small" disabled={!!busy} onClick={() => void call("make", { action: "make", own })}>{busy === "make" ? "Thinking..." : "Work it out again"}</button></p></div></details>
      </>}
    </section>
  );
}
