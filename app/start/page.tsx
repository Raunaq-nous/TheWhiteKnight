"use client";

import { useEffect, useRef, useState } from "react";
import { Logo, Hold, LookPicker, type PieceName } from "../components";
import { getModelSettings } from "../../lib/model-settings";
import { STAGES, STAGE_LABEL, type CareerPlan, type CareerStage } from "../../lib/career-plan";
import type { StartQuestion } from "../../lib/start-questions";
import type { Profile } from "../../lib/profile";
import { kindChoices, kindsForStage, type WorkKind } from "../../lib/work-kinds";

type Work = { id: string; name: string; line: string; site: string; links: { page?: string } };
type Doc = { kind: "resume" | "linkedin" | "portfolio"; name: string; text: string };
const STEPS = ["What you have", "Check it", "A few questions", "Your plan", "Ready"];
const HEADS = ["Start with what you have", "Did we read it right?", "A few questions", "Is this what you want?", "You are on the wall"];
/** Where each step sits on the wall, from the floor up. */
const PIECES: PieceName[] = ["pawn", "knight", "bishop", "rook", "queen"];
const WALL = [{ x: 32, y: 86, paint: "chalk" }, { x: 66, y: 68, paint: "yellow" }, { x: 34, y: 50, paint: "blue" }, { x: 66, y: 32, paint: "pink" }, { x: 44, y: 14, paint: "mint" }];

const providerSettings = () => { const s = getModelSettings(); return s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined; };

async function api<T>(body: object): Promise<T> {
  const res = await fetch("/api/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, providerSettings: providerSettings() }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "That step did not work. Try again.");
  return data as T;
}

async function readFile(f: File): Promise<string> {
  if (/\.(txt|md)$/i.test(f.name)) return f.text();
  const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  if (!pdf && !f.type.startsWith("image/")) throw new Error(`${f.name}: use a PDF, a picture or a text file.`);
  const base64 = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error(`${f.name} could not be opened.`)); r.readAsDataURL(f); });
  const res = await fetch(pdf ? "/api/extract-pdf" : "/api/extract-resume", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pdf ? { base64 } : { base64, mimeType: f.type }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(/only images/i.test(data.error ?? "") ? `${f.name} is all pictures, so there is no text to read. Tell us about the work in the box below instead.` : `${f.name}: ${data.error ?? "could not be read"}`);
  return data.text;
}

export default function StartPage() {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [owner, setOwner] = useState(false);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [github, setGithub] = useState("");
  const [website, setWebsite] = useState("");
  const [about, setAbout] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [work, setWork] = useState<Work[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [unsure, setUnsure] = useState<string[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [questions, setQuestions] = useState<StartQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [wants, setWants] = useState("");
  const [avoids, setAvoids] = useState("");
  const [places, setPlaces] = useState("");
  const [remote, setRemote] = useState(true);
  const [kinds, setKinds] = useState<WorkKind[] | null>(null);
  const [plan, setPlan] = useState<CareerPlan | null>(null);
  const [titles, setTitles] = useState<string[]>([]);
  const [planNote, setPlanNote] = useState("");
  const [boards, setBoards] = useState<{ added: string[]; noBoard: { name: string; website: string }[] } | null>(null);
  const top = useRef<HTMLHeadingElement>(null);

  useEffect(() => { fetch("/api/start").then(r => r.json()).then(d => setOwner(!!d.owner)).catch(() => {}); }, []);
  const go = (n: number) => { setStep(n); setError(""); window.scrollTo({ top: 0 }); setTimeout(() => top.current?.focus(), 0); };
  const run = async (label: string, f: () => Promise<void>) => { setBusy(label); setError(""); try { await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); } };

  const addFile = (kind: Doc["kind"]) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    void run(`file-${kind}`, async () => { for (const f of files) { const text = await readFile(f); setDocs(d => [...d.filter(x => !(x.kind === kind && x.name === f.name)), { kind, name: f.name, text }]); } });
  };
  const read = () => run("read", async () => {
    const texts = [...docs.filter(d => d.kind !== "portfolio"), ...(about.trim() ? [{ kind: "about", name: "About me", text: about }] : [])];
    const pdfs = docs.filter(d => d.kind === "portfolio");
    const r = await api<{ profile: Profile; unsure: string[]; questions: StartQuestion[]; work: Work[]; problems: string[] }>({
      action: "read", texts, github, website, ...(pdfs.length ? { pdf: { name: pdfs.map(p => p.name).join(", "), text: pdfs.map(p => p.text).join("\n\n") } } : {}),
    });
    setProfile(r.profile); setWork(r.work); setPicked(new Set(r.work.slice(0, 8).map(w => w.id))); setUnsure(r.unsure); setProblems(r.problems); setQuestions(r.questions);
    setPlaces(p => p || r.profile.locationsOpenTo.replace(/,?\s*remote\s*$/i, "") || r.profile.location);
    go(1);
  });
  const propose = () => run("plan", async () => {
    if (!profile) return;
    const r = await api<{ profile: Profile; plan: CareerPlan; note?: string }>({
      action: "plan", profile, answers: { stage: profile.stage, answers, questions, workIds: [...picked], wants, avoids, places: places.split(/[,;\n]/).map(x => x.trim()).filter(Boolean), remote, kinds: kinds ?? kindsForStage(profile.stage ?? "early") },
    });
    setProfile(r.profile); setPlan(r.plan); setTitles(r.plan.paths.map(p => p.titles.join(", "))); setPlanNote(r.note ?? "");
    go(3);
  });
  const confirm = () => run("confirm", async () => {
    if (!plan) return;
    const next = { ...plan, paths: plan.paths.map((p, i) => ({ ...p, titles: (titles[i] ?? "").split(",").map(t => t.trim()).filter(Boolean) })) };
    await api({ action: "confirm", plan: next });
    go(4);
    setBusy("companies");
    setBoards(await api<{ added: string[]; noBoard: { name: string; website: string }[] }>({ action: "companies" }));
  });
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setProfile(p => (p ? { ...p, [k]: v } : p));

  const upload = (kind: Doc["kind"], label: string, hint: string) => (
    <div className="panel">
      <div style={{ fontWeight: 500, marginBottom: 4 }}>{label}</div>
      <p className="fine" style={{ marginBottom: 10 }}>{hint}</p>
      {docs.filter(d => d.kind === kind).map(d => (
        <div key={d.name} className="fine" style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 6 }}><span style={{ overflowWrap: "anywhere" }}>{d.name}</span>
          <button className="btn small" onClick={() => setDocs(x => x.filter(y => y !== d))}>Remove</button></div>
      ))}
      <label className="btn" style={{ cursor: "pointer", display: "inline-block" }}>{busy === `file-${kind}` ? "Reading..." : "Choose file"}
        <input type="file" multiple accept=".pdf,.txt,.md,image/*" onChange={addFile(kind)} disabled={!!busy} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} />
      </label>
    </div>
  );
  const hasSomething = docs.length > 0 || github.trim() || website.trim() || about.trim().length > 30;

  return (
    <>
      <main className="setup">
        <div className="setup-wall">
          <span className="brand"><Logo /></span>
          <ol>{STEPS.map((name, i) => (
            <li key={name} className={i > step ? "todo" : undefined} aria-current={i === step ? "step" : undefined} style={{ left: `${WALL[i].x}%`, top: `${WALL[i].y}%` }}><Hold paint={WALL[i].paint} shape={i + 1} piece={PIECES[i]} /><span>{name}</span></li>))}</ol>
        </div>
        <div className="setup-in stack">
          <div><small>Step {step + 1} of {STEPS.length}</small><h1 ref={top} tabIndex={-1} style={{ marginTop: 6, outline: "none" }}>{HEADS[step]}</h1></div>
        {owner && <div className="panel">This page sets up the people you invite. Your own account already has its setup, so nothing here will change it. Create an invite in <a href="/settings/" style={{ color: "var(--accent)" }}>Settings</a>.</div>}
        {error && <div role="alert" className="say bad">{error}</div>}

        {step === 0 && <>
          <p className="fine" style={{ marginBottom: 16 }}>Bring whatever you have. One of these is enough, and you can add the rest later. It is stored on the server of the person who invited you, only you can see it when signed in, and you can delete it in Settings.</p>
          {upload("resume", "Resume", "A PDF works best.")}
          {upload("linkedin", "LinkedIn profile", "LinkedIn does not let apps read profiles. Open your profile, choose More (or Resources), then Save to PDF, and add that file here.")}
          {upload("portfolio", "Portfolio as a PDF", "Case studies or a deck of your work. Skip this if your website shows it.")}
          <div className="panel">
            <label style={{ display: "block", marginBottom: 12 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>Your website</span><input value={website} onChange={e => setWebsite(e.target.value)} placeholder="yourname.com" inputMode="url" autoCapitalize="none" /></label>
            <label style={{ display: "block" }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>GitHub</span><input value={github} onChange={e => setGithub(e.target.value)} placeholder="Your user name" autoCapitalize="none" /></label>
          </div>
          <div className="panel"><label><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>Or tell us in your own words</span>
            <textarea rows={4} value={about} onChange={e => setAbout(e.target.value)} placeholder="Where you have worked or studied, what you did there, what you have made" /></label></div>
          <div className="panel"><span style={{ fontWeight: 500, display: "block", marginBottom: 10 }}>How should it look?</span><LookPicker /></div>
          <button className="btn main big" onClick={read} disabled={!!busy || !hasSomething || owner}>{busy === "read" ? "Reading, about a minute..." : "Read it"}</button>
        </>}

        {step === 1 && profile && <>
          {problems.length > 0 && <div className="panel">{problems.map(p => <div key={p} className="fine">{p}</div>)}</div>}
          <div className="panel">
            {([["name", "Name"], ["headline", "In one line"], ["location", "Where you live"]] as const).map(([k, l]) => <label key={k} style={{ display: "block", marginBottom: 12 }}><span className="label" style={{ display: "block", marginBottom: 6 }}>{l}</span><input value={profile[k]} onChange={e => set(k, e.target.value)} /></label>)}
            <label><span className="label" style={{ display: "block", marginBottom: 6 }}>Where you are in your career</span>
              <select value={profile.stage} onChange={e => set("stage", e.target.value as CareerStage)}>{STAGES.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select></label>
          </div>
          {profile.experience.length > 0 && <div className="panel"><div className="label" style={{ marginBottom: 8 }}>Work</div>{profile.experience.map(e => (
            <div key={e.id} style={{ padding: "8px 0", borderTop: "1px solid var(--border-light)", display: "flex", justifyContent: "space-between", gap: 10 }}><div><div>{e.role}, {e.company}</div><div className="fine">{[e.tenure, e.location].filter(Boolean).join(", ")} · {e.bullets.split("\n").filter(b => b.trim()).length} lines</div></div>
              <button className="btn small" style={{ alignSelf: "start" }} onClick={() => set("experience", profile.experience.filter(x => x.id !== e.id))}>Remove</button></div>))}</div>}
          {profile.education.length > 0 && <div className="panel"><div className="label" style={{ marginBottom: 8 }}>Education</div>{profile.education.map(e => <div key={e.id} className="fine">{e.degree}{e.field ? `, ${e.field}` : ""}, {e.institution} ({e.years})</div>)}</div>}
          {work.length > 0 && <div className="panel"><div className="label" style={{ marginBottom: 4 }}>Your work</div><p className="fine" style={{ marginBottom: 8 }}>Tick the pieces to use on your resume. All of them stay available for messages.</p>{work.map(w => (
            <label key={w.id} style={{ display: "flex", gap: 10, padding: "8px 0", borderTop: "1px solid var(--border-light)", cursor: "pointer" }}><input type="checkbox" checked={picked.has(w.id)} onChange={() => setPicked(s => { const n = new Set(s); if (n.has(w.id)) n.delete(w.id); else n.add(w.id); return n; })} style={{ marginTop: 4 }} /><span><span>{w.name}</span><span className="fine" style={{ display: "block" }}>{w.line}</span></span></label>))}</div>}
          {unsure.length > 0 && <details className="panel fine"><summary>{unsure.length} lines were left out because their exact words were not found in your document</summary>{unsure.map(u => <div key={u} style={{ paddingTop: 6 }}>{u}</div>)}</details>}
          <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={() => go(0)}>Back</button><button className="btn main big" onClick={() => go(2)}>Looks right</button></div>
        </>}

        {step === 2 && profile && <>
          <p className="fine" style={{ marginBottom: 16 }}>Skip any of these. What you write about a job goes on your resume in your own words.</p>
          {questions.map(q => <div key={q.id} className="panel"><label><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>{q.ask}</span>
            {q.long ? <textarea rows={4} value={answers[q.id] ?? ""} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} placeholder={q.hint} /> : <input value={answers[q.id] ?? ""} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} placeholder={q.hint} />}</label></div>)}
          <div className="panel">
            <label style={{ display: "block", marginBottom: 14 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>What would make a job a great next step for you?</span><textarea rows={4} value={wants} onChange={e => setWants(e.target.value)} placeholder="The work, the kind of company, what you want to learn or lead" /></label>
            <label style={{ display: "block", marginBottom: 14 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>What do you not want?</span><input value={avoids} onChange={e => setAvoids(e.target.value)} placeholder="Sectors, kinds of work, companies" /></label>
            <label style={{ display: "block", marginBottom: 10 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>Where would you work? Separate places with commas.</span><input value={places} onChange={e => setPlaces(e.target.value)} placeholder="Mumbai, Bangalore, Dubai" /></label>
            <div className="field" style={{ marginBottom: 14 }}><b>What kinds of work would you take?</b><span className="fine">Choose all that are true. More kinds means more to choose from.</span><div className="chips">{kindChoices(profile.stage ?? "early").map(k => { const on = (kinds ?? kindsForStage(profile.stage ?? "early")).includes(k.id); return <button key={k.id} type="button" className="chip" aria-pressed={on} title={k.hint} onClick={() => { const now = kinds ?? kindsForStage(profile.stage ?? "early"); setKinds(on ? now.filter(x => x !== k.id) : [...now, k.id]); }}>{k.label}{k.hint ? <small>&nbsp;{k.hint}</small> : null}</button>; })}</div></div>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={remote} onChange={e => setRemote(e.target.checked)} /> Remote is fine too</label>
          </div>
          <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={() => go(1)} disabled={!!busy}>Back</button><button className="btn main big" onClick={propose} disabled={!!busy}>{busy === "plan" ? "Thinking..." : "Suggest a plan"}</button></div>
        </>}

        {step === 3 && plan && <>
          <p className="fine" style={{ marginBottom: 16 }}>These are the jobs we will look for and score against. Change the titles until they are right.</p>
          {planNote && <div className="panel fine">{planNote}</div>}
          {plan.paths.map((p, i) => <div key={p.id + i} className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><strong>{p.label}</strong><button className="btn small" disabled={plan.paths.length < 2} onClick={() => { setPlan({ ...plan, paths: plan.paths.filter((_, k) => k !== i) }); setTitles(t => t.filter((_, k) => k !== i)); }}>Remove</button></div>
            <p className="fine" style={{ margin: "6px 0 10px" }}>{p.why}</p>
            <label><span className="label" style={{ display: "block", marginBottom: 6 }}>Job titles</span><textarea rows={4} value={titles[i] ?? ""} onChange={e => setTitles(t => t.map((x, k) => (k === i ? e.target.value : x)))} /></label>
          </div>)}
          {plan.companies.length > 0 && <div className="panel"><div className="label" style={{ marginBottom: 8 }}>Companies we suggest</div>{plan.companies.map(c => <div key={c.name} className="fine" style={{ padding: "6px 0", borderTop: "1px solid var(--border-light)", display: "flex", justifyContent: "space-between", gap: 10 }}><span><strong style={{ color: "var(--text-primary)" }}>{c.name}</strong> {c.why}</span><button className="btn small" style={{ alignSelf: "start" }} onClick={() => setPlan({ ...plan, companies: plan.companies.filter(x => x !== c) })}>Remove</button></div>)}</div>}
          <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={() => go(2)} disabled={!!busy}>Back</button><button className="btn main big" onClick={confirm} disabled={!!busy}>{busy === "confirm" ? "Saving..." : "This is right"}</button></div>
        </>}

        {step === 4 && <div className="panel">
          <p style={{ marginBottom: 10 }}>Your plan is saved. From now on jobs are found and scored against it.</p>
          <p className="fine" style={{ marginBottom: 14 }}>{busy === "companies" ? "Looking for the companies' own job boards. You can carry on." : boards ? `${boards.added.length} of the suggested companies have a job board we can read${boards.added.length ? `: ${boards.added.join(", ")}` : ""}.${boards.noBoard.length ? ` Look at these yourself: ${boards.noBoard.map(c => c.name).join(", ")}.` : ""}` : ""}</p>
          {/* A full load, so every page starts from the new profile and plan. */}
          <div className="line"><button className="btn main big" disabled={!!busy} onClick={() => run("first", async () => {
            const res = await fetch("/api/daily", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "run" }) });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not start the search");
            window.location.href = "/today/";
          })}>{busy === "first" ? "Starting..." : "Find my first jobs"}</button><a className="btn big" href="/">Look around first</a></div>
        </div>}
        </div>
      </main>
    </>
  );
}
