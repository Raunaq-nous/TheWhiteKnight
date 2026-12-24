"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { effectiveProjectKind } from "../../../lib/project-kind";
import { splitsSubLabels } from "../../../lib/resume-structure";
import { Header, Footer } from "../../components";
import {
  getProfile, saveProfile, getSeedProfile, Profile,
  ExperienceEntry, EducationEntry, ProjectEntry, Publication, Certification
} from "../../../lib/profile";

const TABS = ["Personal", "Experience", "Skills", "Projects", "Education", "Certifications", "Publications", "Voice"] as const;
type Tab = typeof TABS[number];

const TAB_NAMES: Record<Tab, string> = { Personal: "About you", Experience: "Experience", Skills: "Skills", Projects: "Things you built", Education: "Education", Certifications: "Certifications", Publications: "Publications", Voice: "How you sound" };

function Field({ label, wide, children }: { label: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  return <label className={`field${wide ? " span" : ""}`}><span>{label}</span>{children}</label>;
}

/** One entry in a list: its name, the buttons that move or remove it, and its fields. */
function Entry({ title, onUp, onDown, onRemove, children }: { title: string; onUp?: () => void; onDown?: () => void; onRemove: () => void; children: React.ReactNode }) {
  return (
    <section className="panel pad stack">
      <div className="line apart">
        <h3>{title}</h3>
        <div className="line">
          {(onUp || onDown) && <><button className="btn small" onClick={onUp} disabled={!onUp} aria-label={`Move ${title} up`}>Up</button><button className="btn small" onClick={onDown} disabled={!onDown} aria-label={`Move ${title} down`}>Down</button></>}
          <button className="btn small bad" onClick={onRemove} aria-label={`Remove ${title}`}>Remove</button>
        </div>
      </div>
      <div className="two">{children}</div>
    </section>
  );
}

function Top({ children, add, onAdd }: { children?: React.ReactNode; add: string; onAdd: () => void }) {
  return <div className="line apart"><p className="grow">{children}</p><button className="btn main" onClick={onAdd}>{add}</button></div>;
}

function nanoid() { return Math.random().toString(36).slice(2, 9); }

type SaveState = "idle" | "saving" | "saved" | "auto-saved" | "error";

export default function ProfileEditPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tab, setTab] = useState<Tab>("Personal");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);

  useEffect(() => {
    const p = getProfile() ?? getSeedProfile();
    setProfile(p);
    const wanted = new URLSearchParams(window.location.search).get("tab") as Tab;
    if (TABS.includes(wanted)) setTab(wanted);
  }, []);

  // Auto-save 1.5s after any profile field change (skip the initial load)
  useEffect(() => {
    if (!profile) return;
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(async () => {
      setSaveState("saving");
      const ok = await saveProfile(profile);
      if (!ok) { setSaveState("idle"); return; }
      setSaveState("auto-saved");
      setTimeout(() => setSaveState(s => (s === "auto-saved" ? "idle" : s)), 2000);
    }, 1500);
    return () => { if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); };
  }, [profile]);

  if (!profile) return <><Header /><main className="page">Loading...</main><Footer /></>;

  const set = (key: keyof Profile, val: any) => setProfile(prev => prev ? { ...prev, [key]: val } : prev);

  const handleSave = async () => {
    if (!profile) return;
    setSaveState("saving");
    const ok = await saveProfile(profile);
    if (!ok) { setSaveState("error"); return; }
    setSaveState("saved");
    setTimeout(() => setSaveState(s => (s === "saved" ? "idle" : s)), 2500);
  };

  const handleSaveAndExit = async () => {
    if (!profile) return;
    setSaveState("saving");
    const ok = await saveProfile(profile);
    if (!ok) { setSaveState("error"); return; }
    // Only navigate away once the write-through PUT has actually succeeded —
    // navigating on a fire-and-forget save is what made edits look "lost".
    router.push("/profile/");
  };

  // --- Experience helpers ---
  const addExp = () => {
    const entry: ExperienceEntry = { id: nanoid(), company: "", role: "", tenure: "", location: "", current: false, bullets: "" };
    set("experience", [...profile.experience, entry]);
  };
  const updateExp = (id: string, key: keyof ExperienceEntry, val: any) => {
    set("experience", profile.experience.map(e => e.id === id ? { ...e, [key]: val } : e));
  };
  const removeExp = (id: string) => set("experience", profile.experience.filter(e => e.id !== id));
  const moveExp = (id: string, dir: -1 | 1) => {
    const arr = [...profile.experience];
    const idx = arr.findIndex(e => e.id === id);
    if (idx + dir < 0 || idx + dir >= arr.length) return;
    [arr[idx], arr[idx + dir]] = [arr[idx + dir], arr[idx]];
    set("experience", arr);
  };

  // --- Education helpers ---
  const addEdu = () => set("education", [...profile.education, { id: nanoid(), institution: "", degree: "", field: "", years: "", gpa: "", achievements: "" }]);
  const updateEdu = (id: string, key: keyof EducationEntry, val: any) => set("education", profile.education.map(e => e.id === id ? { ...e, [key]: val } : e));
  const removeEdu = (id: string) => set("education", profile.education.filter(e => e.id !== id));

  // --- Project helpers ---
  const addProj = () => set("projects", [...profile.projects, { id: nanoid(), name: "", description: "", stack: "", outcomes: "", repoUrl: "" }]);
  const updateProj = (id: string, key: keyof ProjectEntry, val: any) => set("projects", profile.projects.map(p => p.id === id ? { ...p, [key]: val } : p));
  const removeProj = (id: string) => set("projects", profile.projects.filter(p => p.id !== id));
  // Side build or employer tool: the proposal is the working value until confirmed here.
  const setProjKind = (id: string, kind: "side_build" | "employer_tool", employer: string | null, confirmed: boolean) =>
    set("projects", profile.projects.map(p => (p.id === id ? { ...p, kind, employer: kind === "employer_tool" ? (employer ?? p.employer ?? "") : undefined, kindConfirmed: confirmed } : p)));
  const moveProj = (id: string, dir: -1 | 1) => {
    const arr = [...profile.projects];
    const idx = arr.findIndex(p => p.id === id);
    if (idx + dir < 0 || idx + dir >= arr.length) return;
    [arr[idx], arr[idx + dir]] = [arr[idx + dir], arr[idx]];
    set("projects", arr);
  };

  // --- Certification helpers ---
  const addCert = () => set("certifications", [...profile.certifications, { id: nanoid(), name: "", issuer: "", date: "", relevance: "" }]);
  const updateCert = (id: string, key: keyof Certification, val: any) => set("certifications", profile.certifications.map(c => c.id === id ? { ...c, [key]: val } : c));
  const removeCert = (id: string) => set("certifications", profile.certifications.filter(c => c.id !== id));

  // --- Publication helpers ---
  const addPub = () => set("publications", [...profile.publications, { id: nanoid(), title: "", publication: "", year: "", url: "" }]);
  const updatePub = (id: string, key: keyof Publication, val: any) => set("publications", profile.publications.map(p => p.id === id ? { ...p, [key]: val } : p));
  const removePub = (id: string) => set("publications", profile.publications.filter(p => p.id !== id));

  // --- Sector experience helpers (resume SECTOR EXPERIENCE: "Sector: items") ---
  const sectors = profile.sectorExperience ?? [];
  const addSector = () => set("sectorExperience", [...sectors, { id: nanoid(), sector: "", items: "" }]);
  const updateSector = (id: string, key: "sector" | "items", val: string) => set("sectorExperience", sectors.map(x => (x.id === id ? { ...x, [key]: val } : x)));
  const removeSector = (id: string) => set("sectorExperience", sectors.filter(x => x.id !== id));

  // --- Skills helpers ---
  const updateSkillCategory = (cat: string, val: string) => set("skills", { ...profile.skills, [cat]: val });
  const renameCategory = (oldKey: string, newKey: string) => {
    const s = { ...profile.skills };
    s[newKey] = s[oldKey];
    delete s[oldKey];
    set("skills", s);
  };
  const addSkillCategory = () => set("skills", { ...profile.skills, "New category": "" });
  const removeSkillCategory = (cat: string) => {
    const s = { ...profile.skills };
    delete s[cat];
    set("skills", s);
  };

  /** The first or last entry has nowhere to move, so its button is off. */
  const moves = (id: string, i: number, all: unknown[], move: (id: string, dir: -1 | 1) => void) => ({ onUp: i > 0 ? () => move(id, -1) : undefined, onDown: i < all.length - 1 ? () => move(id, 1) : undefined });
  const text = (key: "name" | "yearsOfExperience" | "email" | "secondaryEmail" | "phone" | "location" | "locationsOpenTo" | "linkedin" | "github" | "portfolio", label: string, placeholder?: string, wide?: boolean) => (
    <Field label={label} wide={wide}><input type={/mail/i.test(key) ? "email" : "text"} value={profile[key] ?? ""} onChange={e => set(key, e.target.value)} placeholder={placeholder} /></Field>
  );
  const saveBar = (
    <div className="line">
      {saveState !== "idle" && <span className={saveState === "error" ? "is-bad" : "is-good"} role="status">{{ saving: "Saving...", saved: "Saved", "auto-saved": "Auto-saved", error: "Not saved. Try again." }[saveState]}</span>}
      <button className="btn" onClick={() => router.push("/profile/")} disabled={saveState === "saving"}>Cancel</button>
      <button className="btn" onClick={handleSave} disabled={saveState === "saving"}>Save draft</button>
      <button className="btn main" onClick={handleSaveAndExit} disabled={saveState === "saving"}>Save and view</button>
    </div>
  );

  return (
    <>
      <Header />
      <main className="page stack">
        <div className="line apart"><h1 style={{ fontSize: 48 }}>Edit your profile</h1>{saveBar}</div>
        <div className="tabs" style={{ marginBottom: 0 }} role="tablist" aria-label="Parts of your profile">
          {TABS.map(t => <button key={t} role="tab" className="chip" aria-selected={tab === t} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>)}
        </div>

        {tab === "Personal" && (
          <section className="panel pad"><div className="two">
            {text("name", "Full name", "Your full name")}
            {text("yearsOfExperience", "Years of experience", "e.g. 7+")}
            <Field wide label={<>Headline <small>(shown on resume and cover letters)</small></>}><textarea rows={3} value={profile.headline} onChange={e => set("headline", e.target.value)} placeholder="One line that sums up your story" /></Field>
            {text("email", "Primary email")}
            {text("secondaryEmail", "Secondary email")}
            {text("phone", "Phone")}
            {text("location", "Current location", "e.g. Gurgaon, India")}
            {text("locationsOpenTo", "Open to locations (separate with commas)", "Mumbai, Dubai, Remote", true)}
            {text("linkedin", "LinkedIn", "linkedin.com/in/...")}
            {text("github", "GitHub", "github.com/...")}
            {text("portfolio", "Portfolio", "yoursite.com")}
          </div></section>
        )}

        {tab === "Experience" && (
          <>
            <Top add="Add a role" onAdd={addExp} />
            {profile.experience.map((exp, i) => (
              <Entry key={exp.id} title={exp.company || `Role ${i + 1}`} onRemove={() => removeExp(exp.id)} {...moves(exp.id, i, profile.experience, moveExp)}>
                <Field label="Company"><input value={exp.company} onChange={e => updateExp(exp.id, "company", e.target.value)} placeholder="Company name" /></Field>
                <Field label="Role title"><input value={exp.role} onChange={e => updateExp(exp.id, "role", e.target.value)} placeholder="Your title" /></Field>
                <Field label="Location"><input value={exp.location} onChange={e => updateExp(exp.id, "location", e.target.value)} placeholder="City" /></Field>
                <Field label="When"><input value={exp.tenure} onChange={e => updateExp(exp.id, "tenure", e.target.value)} placeholder="Mar 2022 to Jun 2025" /></Field>
                <label className="check span"><input type="checkbox" checked={exp.current} onChange={e => updateExp(exp.id, "current", e.target.checked)} />I work here now</label>
                <label className="check span"><input type="checkbox" checked={!exp.excludeFromResume} onChange={e => updateExp(exp.id, "excludeFromResume", !e.target.checked)} />Show on resume{!exp.excludeFromResume && !(exp.bullets ?? "").trim() && <small className="is-mid">(no lines yet: it will not appear until it has one)</small>}</label>
                <label className="check span"><input type="checkbox" checked={splitsSubLabels(exp, profile)} onChange={e => updateExp(exp.id, "splitSubLabels", e.target.checked)} />Split into client work and AI builds{typeof exp.splitSubLabels !== "boolean" && <small>(default: on for the current role only)</small>}</label>
                <Field wide label={<>What you did <small>(one per line; your resumes are written from these)</small></>}>
                  <textarea rows={6} value={exp.bullets} onChange={e => updateExp(exp.id, "bullets", e.target.value)} placeholder={"Led concept selection study for South American O&G company...\nBuilt multi-agent AI toolkit: RAG engine, workplan generator, financial modeling...\nDelivered board-level recommendation for multi-billion-dollar capital program..."} />
                </Field>
              </Entry>
            ))}
            {profile.experience.length === 0 && <p className="panel pad">No experience yet. Press &quot;Add a role&quot; to start.</p>}
          </>
        )}

        {tab === "Skills" && (
          <>
            <Top add="Add a category" onAdd={addSkillCategory}>Put related skills together and separate them with commas. They go straight into your resumes and cover letters.</Top>
            {Object.entries(profile.skills).map(([cat, skills]) => (
              <Entry key={cat} title={cat} onRemove={() => removeSkillCategory(cat)}>
                <Field label="Category name"><input onBlur={e => { if (e.target.value !== cat) renameCategory(cat, e.target.value); }} defaultValue={cat} /></Field>
                <Field wide label="Skills (separate with commas)"><textarea rows={3} value={skills} onChange={e => updateSkillCategory(cat, e.target.value)} placeholder="Python, TypeScript, LangChain, RAG..." /></Field>
                <div className="tags span">{skills.split(",").map(s => s.trim()).filter(Boolean).map(skill => <span key={skill} className="tag">{skill}</span>)}</div>
              </Entry>
            ))}
            <Top add="Add a sector" onAdd={addSector}>Sectors you know, one line each on the resume (&quot;Energy: solar, nuclear, power grids&quot;), the closest to each job first.</Top>
            {sectors.map((x, i) => (
              <Entry key={x.id} title={x.sector || `Sector ${i + 1}`} onRemove={() => removeSector(x.id)}>
                <Field label="Sector"><input value={x.sector} onChange={e => updateSector(x.id, "sector", e.target.value)} placeholder="Energy and utilities" /></Field>
                <Field label="What in it (separate with commas)"><input value={x.items} onChange={e => updateSector(x.id, "items", e.target.value)} placeholder="Solar, nuclear, power grids" /></Field>
              </Entry>
            ))}
          </>
        )}

        {tab === "Projects" && (
          <>
            <Top add="Add a project" onAdd={addProj}>Say what it can do and what came of it, not its internal name. These become proof in resumes and letters.</Top>
            {profile.projects.map((proj, i) => { const k = effectiveProjectKind(proj, profile); return (
              <Entry key={proj.id} title={proj.name || `Project ${i + 1}`} onRemove={() => removeProj(proj.id)} {...moves(proj.id, i, profile.projects, moveProj)}>
                <Field label={<>Project name <small>(for you)</small></>}><input value={proj.name} onChange={e => updateProj(proj.id, "name", e.target.value)} placeholder="AI Financial Modeling Engine" /></Field>
                <Field label={<>Repo URL <small>(optional)</small></>}><input value={proj.repoUrl ?? ""} onChange={e => updateProj(proj.id, "repoUrl", e.target.value)} placeholder="github.com/you/repo" /></Field>
                <Field wide label={<>What it does <small>(as you would say it in a cover letter)</small></>}><textarea rows={3} value={proj.description} onChange={e => updateProj(proj.id, "description", e.target.value)} placeholder="RAG-based document intelligence engine for natural language retrieval across large contract libraries..." /></Field>
                <Field label="Tech stack (separate with commas)"><input value={proj.stack} onChange={e => updateProj(proj.id, "stack", e.target.value)} placeholder="Python, LangChain, Streamlit" /></Field>
                <Field label="What came of it"><input value={proj.outcomes} onChange={e => updateProj(proj.id, "outcomes", e.target.value)} placeholder="Deployed in live consulting engagements" /></Field>
                <Field label="Kind"><select value={k.kind} onChange={e => setProjKind(proj.id, e.target.value as "side_build" | "employer_tool", k.employer, true)}><option value="side_build">My own build</option><option value="employer_tool">Built for an employer</option></select></Field>
                {k.kind === "employer_tool" && <Field label="Which employer"><select value={k.employer ?? ""} onChange={e => setProjKind(proj.id, "employer_tool", e.target.value, true)}><option value="">(choose)</option>{profile.experience.map(x => <option key={x.id} value={x.company}>{x.company}</option>)}</select></Field>}
                {!k.confirmed && <div className="line span"><span className="is-mid">Our guess: {k.kind === "employer_tool" ? `built for ${k.employer}` : "your own build"}, because it {k.reason}.</span><button className="btn small main" onClick={() => setProjKind(proj.id, k.kind, k.employer, true)}>That is right</button></div>}
              </Entry>
            ); })}
          </>
        )}

        {tab === "Education" && (
          <>
            <Top add="Add education" onAdd={addEdu} />
            {profile.education.map(edu => (
              <Entry key={edu.id} title={edu.institution || "Institution"} onRemove={() => removeEdu(edu.id)}>
                <Field label="Institution"><input value={edu.institution} onChange={e => updateEdu(edu.id, "institution", e.target.value)} /></Field>
                <Field label="Degree"><input value={edu.degree} onChange={e => updateEdu(edu.id, "degree", e.target.value)} placeholder="B.Tech" /></Field>
                <Field label="Field"><input value={edu.field} onChange={e => updateEdu(edu.id, "field", e.target.value)} placeholder="Mechanical Engineering" /></Field>
                <Field label="GPA"><input value={edu.gpa ?? ""} onChange={e => updateEdu(edu.id, "gpa", e.target.value)} placeholder="8.0 / 10.0" /></Field>
                <Field label="Years"><input value={edu.years} onChange={e => updateEdu(edu.id, "years", e.target.value)} placeholder="2012 to 2016" /></Field>
                <Field wide label="Achievements and notable work (one per line)"><textarea rows={4} value={edu.achievements ?? ""} onChange={e => updateEdu(edu.id, "achievements", e.target.value)} placeholder={"ADCS Subsystem Head, Parikshit Satellite Team (ISRO-guided)\nPresented at IEEE Aerospace Conference, Big Sky, Montana"} /></Field>
              </Entry>
            ))}
          </>
        )}

        {tab === "Certifications" && (
          <>
            <Top add="Add a certification" onAdd={addCert} />
            {profile.certifications.length === 0 && <p className="panel pad">No certifications yet</p>}
            {profile.certifications.map((cert, i) => (
              <Entry key={cert.id} title={cert.name || `Certification ${i + 1}`} onRemove={() => removeCert(cert.id)}>
                <Field label="Name"><input value={cert.name} onChange={e => updateCert(cert.id, "name", e.target.value)} placeholder="Certification name" /></Field>
                <Field label="Issuer"><input value={cert.issuer} onChange={e => updateCert(cert.id, "issuer", e.target.value)} placeholder="Issuer" /></Field>
                <Field label="Date"><input value={cert.date} onChange={e => updateCert(cert.id, "date", e.target.value)} placeholder="2024" /></Field>
                <Field label="Relevance"><input value={cert.relevance ?? ""} onChange={e => updateCert(cert.id, "relevance", e.target.value)} placeholder="Role types" /></Field>
              </Entry>
            ))}
          </>
        )}

        {tab === "Publications" && (
          <>
            <Top add="Add a publication" onAdd={addPub} />
            {profile.publications.map((pub, i) => (
              <Entry key={pub.id} title={pub.title || `Publication ${i + 1}`} onRemove={() => removePub(pub.id)}>
                <Field wide label="Paper title"><input value={pub.title} onChange={e => updatePub(pub.id, "title", e.target.value)} placeholder="Full paper title" /></Field>
                <Field label="Journal or conference"><input value={pub.publication} onChange={e => updatePub(pub.id, "publication", e.target.value)} placeholder="IEEE" /></Field>
                <Field label="Year"><input value={pub.year} onChange={e => updatePub(pub.id, "year", e.target.value)} placeholder="2016" /></Field>
                <Field wide label={<>URL <small>(optional)</small></>}><input value={pub.url ?? ""} onChange={e => updatePub(pub.id, "url", e.target.value)} placeholder="https://ieeexplore.ieee.org/..." /></Field>
              </Entry>
            ))}
          </>
        )}

        {tab === "Voice" && (
          <section className="panel pad stack">
            <p>This is read before every cover letter, resume summary and message. Say how you write, what to avoid, and how the tone changes with the reader.</p>
            <Field label={<>Voice and tone notes <small>(in any form; read word for word)</small></>}>
              <textarea rows={20} value={profile.voiceNotes} onChange={e => set("voiceNotes", e.target.value)}
                placeholder={"WRITING STYLE: Direct, specific, non-corporate.\n\nOPENING PATTERNS:\n- \"[X] years of [domain] work across [companies] have been spent doing exactly what this role asks for...\"\n\nNEVER USE: em dashes, 'excited to apply', 'passionate about', 'synergy'\n\nFIRST PRINCIPLES: Woven naturally as 'approaches every engagement from first principles...'"} />
            </Field>
          </section>
        )}

        <div style={{ marginTop: 12 }}>{saveBar}</div>
      </main>
      <Footer />
    </>
  );
}
