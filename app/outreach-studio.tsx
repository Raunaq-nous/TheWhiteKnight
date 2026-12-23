"use client";

import { useState } from "react";
import { updateApplication, type Application } from "../lib/store";
import type { Profile } from "../lib/profile";
import { fetchOutreachBrief, fetchPeopleSet, type ManualSearch } from "../lib/outreach-client";
import { bestVideoLink } from "../lib/portfolio-catalog";
import type { OutreachBrief } from "../lib/outreach-brief";
import type { PeopleSet, RankedPerson } from "../lib/people-set";

type Action = "dm" | "referral" | "outreach";
type As = "hiring_manager" | "referral_candidate";
const mono = { fontFamily: "var(--font-mono)", fontSize: "0.6875rem", color: "var(--text-tertiary)" } as const;
const card = { border: "1px solid var(--border-light)", borderRadius: "var(--radius)", padding: 12, background: "var(--bg-primary)" } as const;
const small = { fontSize: "0.625rem", padding: "4px 10px" } as const;

/** One job's outreach in order: the company's problem and your tool for it, the people, then a message for each. Drafts only. */
export function OutreachStudio({ app, profile, onDraft }: {
  app: Application; profile: Profile;
  onDraft: (p: RankedPerson, action: Action, as: As, forApp: Application) => Promise<string | null>;
}) {
  const [brief, setBrief] = useState<OutreachBrief | null>(app.outreachBrief ?? null);
  const [people, setPeople] = useState<PeopleSet | null>(app.peopleSet ?? null);
  const [manual, setManual] = useState<ManualSearch[]>([]);
  const [own, setOwn] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const saveBrief = (b: OutreachBrief) => { setBrief(b); updateApplication(app.id, { outreachBrief: b }); };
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
    setPeople(r.set); setManual(r.manual); updateApplication(app.id, { peopleSet: r.set });
  });
  const key = (p: RankedPerson, a: Action) => `${p.linkedinUrl ?? p.name}|${a}`;
  const draft = async (p: RankedPerson, a: Action, as: As) => {
    const text = await onDraft(p, a, as, { ...app, ...(brief ? { outreachBrief: brief } : {}) });
    if (text) setDrafts(d => ({ ...d, [key(p, a)]: text }));
  };
  const everyone: [RankedPerson, Action, As][] = people ? [
    ...(people.hiringManager ? [[people.hiringManager, people.hiringManager.email ? "outreach" : "dm", "hiring_manager"] as [RankedPerson, Action, As]] : []),
    ...people.referrals.map(r => [r, "referral", "referral_candidate"] as [RankedPerson, Action, As]),
  ] : [];
  const draftAll = () => run("all", async () => { for (const [p, a, as] of everyone) await draft(p, a, as); });

  const person = (p: RankedPerson, as: As, label: string) => (
    <div key={`${label}${p.linkedinUrl ?? p.name}`} style={card}>
      <div style={mono}>{label}</div>
      <div style={{ fontSize: "0.8125rem", fontWeight: 500 }}>{p.name}</div>
      <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>{p.title ?? "Title not known"}{p.location ? `, ${p.location}` : ""}</div>
      <ul style={{ ...mono, margin: "6px 0", paddingLeft: 16 }}>{p.reasons.map(r => <li key={r}>{r}</li>)}</ul>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {(as === "hiring_manager" ? (["outreach", "dm"] as Action[]) : (["referral"] as Action[])).map(a => (
          <button key={a} className="btn" style={small} disabled={!!busy} onClick={() => run(key(p, a), () => draft(p, a, as))}>
            {busy === key(p, a) ? "WRITING..." : a === "outreach" ? "WRITE EMAIL" : a === "dm" ? "WRITE LINKEDIN MESSAGE" : "WRITE REFERRAL MESSAGE"}
          </button>
        ))}
        {p.linkedinUrl && <a href={p.linkedinUrl} target="_blank" rel="noopener noreferrer" style={{ ...mono, color: "var(--accent)" }}>PROFILE</a>}
      </div>
      {(["outreach", "dm", "referral"] as Action[]).map(a => drafts[key(p, a)] ? (
        <div key={a} style={{ marginTop: 10, borderTop: "1px solid var(--border-light)", paddingTop: 10 }}>
          <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: "0.8125rem", lineHeight: 1.55 }}>{drafts[key(p, a)]}</div>
          <button className="btn" style={{ ...small, marginTop: 8 }} onClick={() => navigator.clipboard.writeText(drafts[key(p, a)])}>COPY</button>
        </div>
      ) : null)}
    </div>
  );

  return (
    <div>
      <div className="label" style={{ marginBottom: 6 }}>1. THEIR PROBLEM, AND YOUR TOOL FOR IT</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <button className="btn btn-primary" onClick={() => findProblems()} disabled={!!busy}>{busy === "brief" ? "READING..." : brief ? "FIND AGAIN" : "FIND THEIR PROBLEMS"}</button>
        <input aria-label="Or write the problem yourself" placeholder="Or write the problem yourself" value={own} onChange={e => setOwn(e.target.value)} style={{ flex: "1 1 220px", minWidth: 0, padding: "6px 10px", border: "1px solid var(--border)", borderRadius: "var(--radius)", background: "transparent" }} />
        {own.trim() && <button className="btn" onClick={() => findProblems(own)} disabled={!!busy}>USE MINE</button>}
      </div>
      {error && <div role="alert" style={{ ...mono, color: "var(--error)", marginBottom: 8 }}>{error}</div>}
      {brief?.angles.map((a, i) => (
        <label key={i} style={{ ...card, display: "flex", gap: 10, marginBottom: 8, cursor: "pointer", borderColor: i === brief.chosen ? "var(--accent)" : "var(--border-light)" }}>
          <input type="radio" name="angle" checked={i === brief.chosen} onChange={() => saveBrief({ ...brief, chosen: i })} style={{ marginTop: 3 }} />
          <span style={{ minWidth: 0 }}>
            <span style={{ fontSize: "0.8125rem", display: "block" }}>{a.problem}</span>
            <span style={{ ...mono, display: "block", margin: "6px 0" }}>&ldquo;{a.quote}&rdquo; {a.source.url ? <a href={a.source.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>{a.source.title}</a> : a.source.title}</span>
            <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)", display: "block" }}><strong>{a.tool.name}</strong>: {a.bridge} {a.adapt} <a href={bestVideoLink(a.tool)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>Watch the video</a></span>
          </span>
        </label>
      ))}
      {brief?.notes.map(n => <div key={n} style={mono}>{n}</div>)}

      <div className="label" style={{ margin: "18px 0 6px" }}>2. THE HIRING MANAGER AND YOUR REFERRALS</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <button className="btn btn-primary" onClick={findPeople} disabled={!!busy}>{busy === "people" ? "SEARCHING..." : people ? "SEARCH AGAIN" : "FIND THE PEOPLE"}</button>
        {everyone.length > 0 && <button className="btn" onClick={draftAll} disabled={!!busy || !brief?.angles.length}>{busy === "all" ? "WRITING..." : `WRITE ALL ${everyone.length} MESSAGES`}</button>}
      </div>
      {people && (
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))" }}>
          {people.hiringManager && person(people.hiringManager, "hiring_manager", "LIKELY HIRING MANAGER")}
          {people.referrals.map((r, i) => person(r, "referral_candidate", `REFERRAL ${i + 1}`))}
          {people.otherManagers.slice(0, 2).map(m => person(m, "hiring_manager", "ALSO SENIOR THERE"))}
        </div>
      )}
      {people?.notes.map(n => <div key={n} style={{ ...mono, marginTop: 6 }}>{n}</div>)}
      {manual.length > 0 && <div style={{ ...mono, marginTop: 8 }}>Look yourself on LinkedIn: {manual.map(m => <a key={m.url} href={m.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", marginRight: 12 }}>{m.label}</a>)}</div>}
      <div style={{ ...mono, marginTop: 8 }}>Messages are drafts in your inbox. You send each one yourself{profile.name ? `, ${profile.name.split(" ")[0]}` : ""}.</div>
    </div>
  );
}
