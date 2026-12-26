"use client";

import { useState } from "react";
import { updateApplication, type Application } from "../lib/store";
import type { Profile } from "../lib/profile";
import { fetchOutreachBrief, fetchPeopleSet, type ManualSearch } from "../lib/outreach-client";
import { bestVideoLink } from "../lib/portfolio-catalog";
import { briefIsCurrent, type OutreachBrief } from "../lib/outreach-brief";
import { withAddress, type PeopleSet, type RankedPerson } from "../lib/people-set";
import { AddPerson } from "./add-person";
import { MessageBox } from "./message-box";
import { changeWaitingDraft, scheduleFollowUp, waitingDraftSent } from "../lib/notifications";
import { noteSent } from "../lib/results-client";

type Action = "dm" | "referral" | "outreach" | "ceo-email";
type As = "hiring_manager" | "referral_candidate" | "ceo";
const KIND = { dm: "linkedin", referral: "referral", outreach: "email", "ceo-email": "ceo" } as const;
const NOTE = { dm: "linkedin", referral: "referral", outreach: "email", "ceo-email": "ceo" } as const;
type Draft = { text: string; toCheck: string[] };
const mono = { fontFamily: "var(--font-mono)", fontSize: "0.9rem", color: "var(--text-tertiary)" } as const;
const card = { border: "1px solid var(--border-light)", borderRadius: "var(--radius)", padding: 12, background: "var(--bg-primary)" } as const;
const small = { fontSize: "0.9rem", padding: "4px 10px" } as const;

/** One job's outreach in order: the company's problem and your tool for it, the people, then a message for each. Drafts only. */
export function OutreachStudio({ app, profile, onDraft, onApp }: {
  app: Application; profile: Profile; onApp?: (changes: Partial<Application>) => void;
  onDraft: (p: RankedPerson, action: Action, as: As, forApp: Application) => Promise<Draft | null>;
}) {
  const [brief, setBrief] = useState<OutreachBrief | null>(app.outreachBrief ?? null);
  const [people, setPeople] = useState<PeopleSet | null>(app.peopleSet ?? null);
  const [manual, setManual] = useState<ManualSearch[]>([]);
  const [own, setOwn] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const ready = briefIsCurrent(brief);
  const savePeople = (peopleSet: PeopleSet) => { setPeople(peopleSet); updateApplication(app.id, { peopleSet }); onApp?.({ peopleSet }); };
  const saveBrief = (b: OutreachBrief) => { setBrief(b); onApp?.({ outreachBrief: b }); updateApplication(app.id, { outreachBrief: b }); };
  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label); setError("");
    try { await f(); } catch (e) {
      setError((e as Error).message);
      const links = (e as { data?: { manual?: ManualSearch[] } }).data?.manual;
      if (links) setManual(links);
    } finally { setBusy(""); }
  };
  const findProblems = (ownProblem?: string) => run("brief", async () => { saveBrief(await fetchOutreachBrief(app, ownProblem)); setOwn(""); });
  const findPeople = () => run("people", async () => {
    const r = await fetchPeopleSet(app);
    savePeople(r.set); setManual(r.manual);
  });
  const key = (p: RankedPerson, a: Action) => `${p.linkedinUrl ?? p.name}|${a}`;
  const draft = async (p: RankedPerson, a: Action, as: As) => {
    const d1 = await onDraft(p, a, as, { ...app, ...(brief ? { outreachBrief: brief } : {}) });
    if (d1) setDrafts(d => ({ ...d, [key(p, a)]: d1 }));
  };
  const everyone: [RankedPerson, Action, As][] = people ? [
    ...(people.hiringManager ? [[people.hiringManager, people.hiringManager.email ? "outreach" : "dm", "hiring_manager"] as [RankedPerson, Action, As]] : []),
    ...people.otherManagers.map(m => [m, m.email ? "outreach" : "dm", "hiring_manager"] as [RankedPerson, Action, As]),
    ...(people.founders ?? []).slice(0, 1).map(f => [f, "ceo-email", "ceo"] as [RankedPerson, Action, As]),
    ...people.referrals.map(r => [r, "referral", "referral_candidate"] as [RankedPerson, Action, As]),
  ] : [];
  const draftAll = () => run("all", async () => { for (const [p, a, as] of everyone) await draft(p, a, as); });

  const person = (p: RankedPerson, as: As, label: string) => (
    <div key={`${label}${p.linkedinUrl ?? p.name}`} style={card}>
      <div style={mono}>{label}</div>
      <div style={{ fontSize: "1rem", fontWeight: 500 }}>{p.name}</div>
      <div style={{ fontSize: "0.9rem", color: "var(--text-secondary)" }}>{p.title ?? "Title not known"}{p.location ? `, ${p.location}` : ""}</div>
      <ul style={{ ...mono, margin: "6px 0", paddingLeft: 16 }}>{p.reasons.map(r => <li key={r}>{r}</li>)}</ul>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {(as === "hiring_manager" ? (["outreach", "dm"] as Action[]) : as === "ceo" ? (["ceo-email"] as Action[]) : (["referral"] as Action[])).map(a => (
          <button key={a} className="btn" style={small} disabled={!!busy} onClick={() => run(key(p, a), () => draft(p, a, as))}>
            {busy === key(p, a) ? "Writing..." : a === "outreach" ? "Write email" : a === "dm" ? "Write LinkedIn message" : a === "ceo-email" ? "Write founder pitch" : "Write referral message"}
          </button>
        ))}
        {p.linkedinUrl && <a href={p.linkedinUrl} target="_blank" rel="noopener noreferrer" style={{ ...mono, color: "var(--accent)" }}>Profile</a>}
      </div>
      {(["outreach", "dm", "ceo-email", "referral"] as Action[]).map(a => drafts[key(p, a)] ? (
        <div key={a} style={{ marginTop: 10, borderTop: "1px solid var(--border-light)", paddingTop: 10 }}>
          <MessageBox kind={KIND[a]} draft={drafts[key(p, a)].text} toCheck={drafts[key(p, a)].toCheck} to={p.email} name={p.name} linkedinUrl={p.linkedinUrl} channel={a === "referral" && !p.linkedinUrl && p.email ? "email" : undefined} appId={app.id} hasResume={!!app.resumeContent} subjectIdea={a === "ceo-email" ? `An idea for ${app.company}` : `${app.role} at ${app.company}`}
            onChange={text => { changeWaitingDraft(app.slug, drafts[key(p, a)].text, text); setDrafts(d => ({ ...d, [key(p, a)]: { ...d[key(p, a)], text } })); }}
            onTo={t => people && savePeople(withAddress(people, p.name, t))}
            onSent={final => { waitingDraftSent(app.slug, final, drafts[key(p, a)].text); void noteSent(app.id, NOTE[a], p.name, p.title); scheduleFollowUp(app.slug, app.company, app.role, 5, { name: p.name }); }} />
        </div>
      ) : null)}
    </div>
  );

  return (
    <div>
      <div className="label" style={{ marginBottom: 6 }}>1. A problem worth their time</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <button className="btn btn-primary" onClick={() => findProblems()} disabled={!!busy}>{busy === "brief" ? "Researching, a few minutes..." : ready ? "Research again" : "Research their problems"}</button>
        <input aria-label="Or write the problem yourself" placeholder="Or write the problem yourself" value={own} onChange={e => setOwn(e.target.value)} style={{ flex: "1 1 220px", minWidth: 0, padding: "6px 10px", border: "1px solid var(--border)", borderRadius: "var(--radius)", background: "transparent" }} />
        {own.trim() && <button className="btn" onClick={() => findProblems(own)} disabled={!!busy}>Use mine</button>}
      </div>
      {error && <div role="alert" style={{ ...mono, color: "var(--error)", marginBottom: 8 }}>{error}</div>}
      {brief?.angles.map((a, i) => (
        <label key={i} style={{ ...card, display: "flex", gap: 10, marginBottom: 8, cursor: "pointer", borderColor: i === brief.chosen ? "var(--accent)" : "var(--border-light)" }}>
          <input type="radio" name="angle" checked={i === brief.chosen} onChange={() => saveBrief({ ...brief, chosen: i })} style={{ marginTop: 3 }} />
          <span style={{ minWidth: 0 }}>
            <span style={{ fontSize: "1rem", display: "block" }}>{a.problem}</span>
            {a.who && <span style={{ fontSize: "0.9rem", color: "var(--text-secondary)", display: "block", marginTop: 4 }}>{a.who}: {a.step}. {a.whyItMatters}</span>}
            {(a.evidence?.length ? a.evidence : [{ quote: a.quote, ...a.source }]).map(e => <span key={e.quote} style={{ ...mono, display: "block", margin: "6px 0" }}>&ldquo;{e.quote}&rdquo; {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>{e.title}</a> : e.title}{e.date ? `, ${e.date.slice(0, 10)}` : ""}</span>)}
            <span style={{ fontSize: "0.9rem", color: "var(--text-secondary)", display: "block" }}><strong>{a.tool.name}</strong>: {a.bridge} {a.adapt} <a href={bestVideoLink(a.tool)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>Watch the video</a></span>
            {a.demo && <span style={{ fontSize: "0.9rem", color: "var(--text-secondary)", display: "block", marginTop: 6 }}><strong>Demo to build, {a.demo.days} days:</strong> run it on {a.demo.input}; it gives {a.demo.output}; it ends with {a.demo.number}.</span>}
            {a.wrongIf && <span style={{ ...mono, display: "block", marginTop: 6 }}>Check first. This is wrong if: {a.wrongIf}</span>}
          </span>
        </label>
      ))}
      {brief && !brief.angles.length && <div style={{ fontSize: "1rem", marginBottom: 8 }}>Nothing found is worth sending to {app.company}. Better no message than a generic one.</div>}
      {brief?.notes.map(n => <div key={n} style={mono}>{n}</div>)}
      {!!brief?.rejected?.length && <details style={{ ...mono, marginTop: 8 }}><summary>{brief.rejected.length} considered and turned down</summary>
        {brief.rejected.map(x => <div key={x.problem} style={{ padding: "8px 0", borderTop: "1px solid var(--border-light)" }}>
          <div style={{ color: "var(--text-secondary)" }}>{x.problem}</div>
          <ul style={{ margin: "4px 0", paddingLeft: 16 }}>{x.why.map(w => <li key={w}>{w}</li>)}</ul>
          {x.angle && <button className="btn" style={small} onClick={() => saveBrief({ ...brief, angles: [...brief.angles, x.angle!], chosen: brief.angles.length, rejected: brief.rejected!.filter(y => y !== x) })}>Use it anyway</button>}
        </div>)}
      </details>}

      <div className="label" style={{ margin: "18px 0 6px" }}>2. Hiring managers, a founder, then referrals</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <button className="btn btn-primary" onClick={findPeople} disabled={!!busy}>{busy === "people" ? "Searching..." : people ? "Search again" : "Find the people"}</button>
        {everyone.length > 0 && <button className="btn" onClick={draftAll} disabled={!!busy}>{busy === "all" ? "Writing..." : `Write all ${everyone.length} messages`}</button>}
      </div>
      <AddPerson app={{ ...app, peopleSet: people ?? app.peopleSet }} onAdd={savePeople} />
      {people && (
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>
          {people.hiringManager && person(people.hiringManager, "hiring_manager", "Likely hiring manager")}
          {people.otherManagers.map((m, i) => person(m, "hiring_manager", `Hiring manager ${i + 2}`))}
          {people.recruiter && person(people.recruiter, "hiring_manager", "Recruiter")}
          {(people.founders ?? []).slice(0, 1).map(f => person(f, "ceo", "Founder"))}
          {people.referrals.map((r, i) => person(r, "referral_candidate", `Referral ${i + 1}`))}
        </div>
      )}
      {people?.notes.map(n => <div key={n} style={{ ...mono, marginTop: 6 }}>{n}</div>)}
      {manual.length > 0 && <div style={{ ...mono, marginTop: 8 }}>Look yourself on LinkedIn: {manual.map(m => <a key={m.url} href={m.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", marginRight: 12 }}>{m.label}</a>)}</div>}
      <div style={{ ...mono, marginTop: 8 }}>Each message is also in your inbox. You send each one yourself{profile.name ? `, ${profile.name.split(" ")[0]}` : ""}.</div>
    </div>
  );
}
