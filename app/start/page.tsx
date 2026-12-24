"use client";

import { useEffect, useRef, useState } from "react";
import { Header, Footer } from "../components";
import { getModelSettings } from "../../lib/model-settings";
import { STAGES, STAGE_LABEL, type CareerPlan, type CareerStage } from "../../lib/career-plan";
import type { StartQuestion } from "../../lib/start-questions";
import type { Profile } from "../../lib/profile";

type Work = { id: string; name: string; line: string; site: string; links: { page?: string } };
type Doc = { kind: "resume" | "linkedin" | "portfolio"; name: string; text: string };
const STEPS = ["What you have", "Check it", "A few questions", "Your plan", "Ready"];

const box = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 20, marginBottom: 14 } as const;
const note = { fontSize: "0.8125rem", color: "var(--text-secondary)", lineHeight: 1.55 } as const;
const field = { width: "100%", padding: "10px 12px", background: "var(--bg-primary)", border: "1px solid var(--border)", borderRadius: "var(--radius)", fontSize: "0.9375rem", color: "var(--text-primary)" } as const;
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
      action: "plan", profile, answers: { stage: profile.stage, answers, questions, workIds: [...picked], wants, avoids, places: places.split(/[,;\n]/).map(x => x.trim()).filter(Boolean), remote },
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
    <div style={box}>
      <div style={{ fontWeight: 500, marginBottom: 4 }}>{label}</div>
      <p style={{ ...note, marginBottom: 10 }}>{hint}</p>
      {docs.filter(d => d.kind === kind).map(d => (
        <div key={d.name} style={{ ...note, display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 6 }}><span style={{ overflowWrap: "anywhere" }}>{d.name}</span>
          <button className="btn" style={{ fontSize: "0.625rem", padding: "3px 10px" }} onClick={() => setDocs(x => x.filter(y => y !== d))}>REMOVE</button></div>
      ))}
      <label className="btn" style={{ cursor: "pointer", display: "inline-block" }}>{busy === `file-${kind}` ? "READING..." : "CHOOSE FILE"}
        <input type="file" multiple accept=".pdf,.txt,.md,image/*" onChange={addFile(kind)} disabled={!!busy} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} />
      </label>
    </div>
  );
  const hasSomething = docs.length > 0 || github.trim() || website.trim() || about.trim().length > 30;

  return (
    <>
      <Header />
      <main className="container-narrow" style={{ paddingTop: 28, paddingBottom: 72, flex: 1 }}>
        <div className="label" style={{ marginBottom: 6 }}>STEP {step + 1} OF {STEPS.length}</div>
        <h1 ref={top} tabIndex={-1} style={{ marginBottom: 14, outline: "none" }}>{STEPS[step]}</h1>
        {owner && <div style={box}>This page sets up the people you invite. Your own account already has its setup, so nothing here will change it. Create an invite in <a href="/settings/" style={{ color: "var(--accent)" }}>Settings</a>.</div>}
        {error && <div role="alert" style={{ ...box, borderColor: "var(--error)", color: "var(--error)" }}>{error}</div>}

        {step === 0 && <>
          <p style={{ ...note, marginBottom: 16 }}>Bring whatever you have. One of these is enough, and you can add the rest later. It is stored on the server of the person who invited you, only you can see it when signed in, and you can delete it in Settings.</p>
          {upload("resume", "Resume", "A PDF works best.")}
          {upload("linkedin", "LinkedIn profile", "LinkedIn does not let apps read profiles. Open your profile, choose More (or Resources), then Save to PDF, and add that file here.")}
          {upload("portfolio", "Portfolio as a PDF", "Case studies or a deck of your work. Skip this if your website shows it.")}
          <div style={box}>
            <label style={{ display: "block", marginBottom: 12 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>Your website</span><input style={field} value={website} onChange={e => setWebsite(e.target.value)} placeholder="yourname.com" inputMode="url" autoCapitalize="none" /></label>
            <label style={{ display: "block" }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>GitHub</span><input style={field} value={github} onChange={e => setGithub(e.target.value)} placeholder="Your user name" autoCapitalize="none" /></label>
          </div>
          <div style={box}><label><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>Or tell us in your own words</span>
            <textarea style={{ ...field, minHeight: 110 }} value={about} onChange={e => setAbout(e.target.value)} placeholder="Where you have worked or studied, what you did there, what you have made" /></label></div>
          <button className="btn btn-primary" onClick={read} disabled={!!busy || !hasSomething || owner}>{busy === "read" ? "READING, ABOUT A MINUTE..." : "READ IT"}</button>
        </>}

        {step === 1 && profile && <>
          {problems.length > 0 && <div style={box}>{problems.map(p => <div key={p} style={note}>{p}</div>)}</div>}
          <div style={box}>
            {([["name", "Name"], ["headline", "In one line"], ["location", "Where you live"]] as const).map(([k, l]) => <label key={k} style={{ display: "block", marginBottom: 12 }}><span className="label" style={{ display: "block", marginBottom: 6 }}>{l}</span><input style={field} value={profile[k]} onChange={e => set(k, e.target.value)} /></label>)}
            <label><span className="label" style={{ display: "block", marginBottom: 6 }}>Where you are in your career</span>
              <select style={field} value={profile.stage} onChange={e => set("stage", e.target.value as CareerStage)}>{STAGES.map(s => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select></label>
          </div>
          {profile.experience.length > 0 && <div style={box}><div className="label" style={{ marginBottom: 8 }}>WORK</div>{profile.experience.map(e => (
            <div key={e.id} style={{ padding: "8px 0", borderTop: "1px solid var(--border-light)", display: "flex", justifyContent: "space-between", gap: 10 }}><div><div>{e.role}, {e.company}</div><div style={note}>{[e.tenure, e.location].filter(Boolean).join(", ")} · {e.bullets.split("\n").filter(b => b.trim()).length} lines</div></div>
              <button className="btn" style={{ fontSize: "0.625rem", padding: "3px 10px", alignSelf: "start" }} onClick={() => set("experience", profile.experience.filter(x => x.id !== e.id))}>REMOVE</button></div>))}</div>}
          {profile.education.length > 0 && <div style={box}><div className="label" style={{ marginBottom: 8 }}>EDUCATION</div>{profile.education.map(e => <div key={e.id} style={note}>{e.degree}{e.field ? `, ${e.field}` : ""}, {e.institution} ({e.years})</div>)}</div>}
          {work.length > 0 && <div style={box}><div className="label" style={{ marginBottom: 4 }}>YOUR WORK</div><p style={{ ...note, marginBottom: 8 }}>Tick the pieces to use on your resume. All of them stay available for messages.</p>{work.map(w => (
            <label key={w.id} style={{ display: "flex", gap: 10, padding: "8px 0", borderTop: "1px solid var(--border-light)", cursor: "pointer" }}><input type="checkbox" checked={picked.has(w.id)} onChange={() => setPicked(s => { const n = new Set(s); if (n.has(w.id)) n.delete(w.id); else n.add(w.id); return n; })} style={{ marginTop: 4 }} /><span><span>{w.name}</span><span style={{ ...note, display: "block" }}>{w.line}</span></span></label>))}</div>}
          {unsure.length > 0 && <details style={{ ...box, ...note }}><summary>{unsure.length} lines were left out because their exact words were not found in your document</summary>{unsure.map(u => <div key={u} style={{ paddingTop: 6 }}>{u}</div>)}</details>}
          <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={() => go(0)}>BACK</button><button className="btn btn-primary" onClick={() => go(2)}>LOOKS RIGHT</button></div>
        </>}

        {step === 2 && profile && <>
          <p style={{ ...note, marginBottom: 16 }}>Skip any of these. What you write about a job goes on your resume in your own words.</p>
          {questions.map(q => <div key={q.id} style={box}><label><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>{q.ask}</span>
            {q.long ? <textarea style={{ ...field, minHeight: 90 }} value={answers[q.id] ?? ""} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} placeholder={q.hint} /> : <input style={field} value={answers[q.id] ?? ""} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} placeholder={q.hint} />}</label></div>)}
          <div style={box}>
            <label style={{ display: "block", marginBottom: 14 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>What would make a job a great next step for you?</span><textarea style={{ ...field, minHeight: 80 }} value={wants} onChange={e => setWants(e.target.value)} placeholder="The work, the kind of company, what you want to learn or lead" /></label>
            <label style={{ display: "block", marginBottom: 14 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>What do you not want?</span><input style={field} value={avoids} onChange={e => setAvoids(e.target.value)} placeholder="Sectors, kinds of work, companies" /></label>
            <label style={{ display: "block", marginBottom: 10 }}><span style={{ fontWeight: 500, display: "block", marginBottom: 6 }}>Where would you work? Separate places with commas.</span><input style={field} value={places} onChange={e => setPlaces(e.target.value)} placeholder="Mumbai, Bangalore, Dubai" /></label>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={remote} onChange={e => setRemote(e.target.checked)} /> Remote is fine too</label>
          </div>
          <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={() => go(1)} disabled={!!busy}>BACK</button><button className="btn btn-primary" onClick={propose} disabled={!!busy}>{busy === "plan" ? "THINKING..." : "SUGGEST A PLAN"}</button></div>
        </>}

        {step === 3 && plan && <>
          <p style={{ ...note, marginBottom: 16 }}>These are the jobs we will look for and score against. Change the titles until they are right.</p>
          {planNote && <div style={{ ...box, ...note }}>{planNote}</div>}
          {plan.paths.map((p, i) => <div key={p.id + i} style={box}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><strong>{p.label}</strong><button className="btn" style={{ fontSize: "0.625rem", padding: "3px 10px" }} disabled={plan.paths.length < 2} onClick={() => { setPlan({ ...plan, paths: plan.paths.filter((_, k) => k !== i) }); setTitles(t => t.filter((_, k) => k !== i)); }}>REMOVE</button></div>
            <p style={{ ...note, margin: "6px 0 10px" }}>{p.why}</p>
            <label><span className="label" style={{ display: "block", marginBottom: 6 }}>JOB TITLES</span><textarea style={{ ...field, minHeight: 70 }} value={titles[i] ?? ""} onChange={e => setTitles(t => t.map((x, k) => (k === i ? e.target.value : x)))} /></label>
          </div>)}
          {plan.companies.length > 0 && <div style={box}><div className="label" style={{ marginBottom: 8 }}>COMPANIES WE SUGGEST</div>{plan.companies.map(c => <div key={c.name} style={{ ...note, padding: "6px 0", borderTop: "1px solid var(--border-light)", display: "flex", justifyContent: "space-between", gap: 10 }}><span><strong style={{ color: "var(--text-primary)" }}>{c.name}</strong> {c.why}</span><button className="btn" style={{ fontSize: "0.625rem", padding: "3px 10px", alignSelf: "start" }} onClick={() => setPlan({ ...plan, companies: plan.companies.filter(x => x !== c) })}>REMOVE</button></div>)}</div>}
          <div style={{ display: "flex", gap: 8 }}><button className="btn" onClick={() => go(2)} disabled={!!busy}>BACK</button><button className="btn btn-primary" onClick={confirm} disabled={!!busy}>{busy === "confirm" ? "SAVING..." : "THIS IS RIGHT"}</button></div>
        </>}

        {step === 4 && <div style={box}>
          <p style={{ marginBottom: 10 }}>Your plan is saved. From now on jobs are found and scored against it.</p>
          <p style={{ ...note, marginBottom: 14 }}>{busy === "companies" ? "Looking for the companies' own job boards. You can carry on." : boards ? `${boards.added.length} of the suggested companies have a job board we can read${boards.added.length ? `: ${boards.added.join(", ")}` : ""}.${boards.noBoard.length ? ` Look at these yourself: ${boards.noBoard.map(c => c.name).join(", ")}.` : ""}` : ""}</p>
          {/* A full load, so every page starts from the new profile and plan. */}
          <button className="btn btn-primary" onClick={() => { window.location.href = "/batch/"; }}>FIND JOBS</button>
        </div>}
      </main>
      <Footer />
    </>
  );
}
