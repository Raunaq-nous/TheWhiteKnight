"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Header, Footer, StatusPill, Hold, STAGE, STATUSES, Status, Thing, shapeOf, Say } from "../components";
import { getApplication, updateApplication, deleteApplication, Application, Interview, generateId } from "../../lib/store";
import { getProfile } from "../../lib/profile";
import { NLUpdateResult } from "../../lib/prompts";
import { getModelSettings } from "../../lib/model-settings";
import { getIntegrationSettings } from "../../lib/integration-settings";
import { generateTailoredResume, generateCoverLetter, generateExecutiveSummary, generateProblemSolverPitch, generateSkillGap, generateHMOutreach, generateLinkedInDM, generateCEOColdEmail, refineGeneration, GenerationAction, SkillGapResult } from "../../lib/generate";
import { queueDM, queueOutreach, queueCEOEmail, scheduleFollowUp } from "../../lib/notifications";
import { ContactsPanel } from "../contacts-panel";
import { FormQASection } from "../form-qa-section";
import { ProfileEnrichmentBanner, ProfileSuggestion } from "../profile-enrichment-banner";

type Tab = "do" | "fit" | "posting" | "form" | "log";

/** The things it can write, in plain words. The label is the name of the finished thing. */
const PAPERS: { action: GenerationAction; name: string; about: string }[] = [
  { action: "resume", name: "Tailored resume", about: "One page, from your facts, in the words of this job." },
  { action: "cover-letter", name: "Cover letter", about: "Why you, why them." },
  { action: "executive-summary", name: "Executive summary", about: "You for this role, in a few lines." },
  { action: "problem-solver", name: "Problem solver pitch", about: "A problem they have, and how you would solve it." },
];
const NOTES: { action: GenerationAction; name: string; about: string }[] = [
  { action: "outreach-hm", name: "Email to the hiring manager", about: "Goes to your inbox as a draft." },
  { action: "linkedin-dm", name: "LinkedIn DM", about: "Short. Goes to your inbox as a draft." },
  { action: "ceo-cold-email", name: "CEO cold email", about: "Goes to your inbox as a draft." },
];
const NAMES: Partial<Record<GenerationAction, string>> = Object.fromEntries([...PAPERS, ...NOTES, { action: "referral-dm", name: "Referral DM", about: "" }].map(x => [x.action, x.name]));

const PARTS = [
  { key: "cv_match", label: "Your experience", old: "CV match" },
  { key: "north_star", label: "Where you want to go", old: "North star" },
  { key: "comp", label: "Pay", old: "Compensation" },
  { key: "culture", label: "How they work", old: "Culture" },
  { key: "red_flags", label: "Warning signs", old: "Red flags, 5 means none" },
] as const;

const tone = (n: number, good: number, mid: number) => (n >= good ? "is-good" : n >= mid ? "is-mid" : "is-bad");
const link = (url: string) => (url.startsWith("http") ? url : `https://${url}`);

function ApplicationDetail() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const slug = searchParams.get("slug") ?? "";

  const [tab, setTab] = useState<Tab>("do");
  const [app, setApp] = useState<Application | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [editingNextAction, setEditingNextAction] = useState(false);
  const [nextActionText, setNextActionText] = useState("");
  const [saved, setSaved] = useState(false);
  const [generating, setGenerating] = useState<GenerationAction | null>(null);
  const [aiOutput, setAiOutput] = useState<{ action: GenerationAction; content: string } | null>(null);
  const [skillGap, setSkillGap] = useState<SkillGapResult | null>(null);
  const [genError, setGenError] = useState("");
  const [copied, setCopied] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [nlText, setNlText] = useState("");
  const [nlLoading, setNlLoading] = useState(false);
  const [nlParsed, setNlParsed] = useState<NLUpdateResult | null>(null);
  const [nlError, setNlError] = useState("");
  const [nlApplied, setNlApplied] = useState(false);
  const [refineText, setRefineText] = useState("");
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState("");
  const [versionHistory, setVersionHistory] = useState<{ action: GenerationAction; content: string; instruction?: string }[]>([]);
  const [loadingApp, setLoadingApp] = useState(true);
  const [savedResume, setSavedResume] = useState<string | null>(null);
  const [editingResume, setEditingResume] = useState(false);
  const [resumeEditText, setResumeEditText] = useState("");
  const [resumeSaved, setResumeSaved] = useState(false);
  const [researchingPitch, setResearchingPitch] = useState(false);
  const [enrichSuggestions, setEnrichSuggestions] = useState<ProfileSuggestion[]>([]);

  useEffect(() => {
    if (!slug) { setLoadingApp(false); return; }
    const found = getApplication(slug);
    if (found) {
      setApp(found);
      setNoteText(found.notes ?? "");
      setNextActionText(found.nextAction ?? "");
      if (found.resumeMarkdown) setSavedResume(found.resumeMarkdown);
    }
    setLoadingApp(false);
  }, [slug]);

  if (loadingApp) return <main className="page">Loading...</main>;
  if (!app) {
    let storedSlugs: string[] = [];
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem("careeros_apps") : null;
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) storedSlugs = parsed.map((a: any) => a.slug).filter(Boolean);
    } catch {}
    return (
      <main className="page slim">
        <div className="wallpaper empty">
          <Thing name="glasses" />
          <div className="stack tight">
            <h2>{slug ? "Application not found" : "No application selected"}</h2>
            {slug && <p>Looking for: {slug}</p>}
            {storedSlugs.length > 0 ? (
              <>
                <p>Stored applications ({storedSlugs.length}):</p>
                <ul>{storedSlugs.map(s => <li key={s}><a href={`/application/?slug=${s}`}>{s}</a></li>)}</ul>
              </>
            ) : <p>No applications are saved in this browser.</p>}
            <p><Link href="/jobs/" className="btn main">Back to the <Say climb="wall" chess="board" /></Link></p>
          </div>
        </div>
      </main>
    );
  }

  const handleStatusChange = (newStatus: Status) => {
    if (!app.id) return;
    updateApplication(app.id, { status: newStatus });
    setApp(prev => prev ? { ...prev, status: newStatus } : prev);
    if (newStatus === "applied") {
      scheduleFollowUp(app.slug, app.company, app.role, 7);
    }
  };

  const handleSaveNote = () => {
    if (!app.id) return;
    updateApplication(app.id, { notes: noteText });
    setApp(prev => prev ? { ...prev, notes: noteText } : prev);
    setEditingNote(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    runEnrichment(noteText);
  };

  const handleSaveNextAction = () => {
    if (!app.id) return;
    updateApplication(app.id, { nextAction: nextActionText });
    setApp(prev => prev ? { ...prev, nextAction: nextActionText } : prev);
    setEditingNextAction(false);
  };

  const handleGenerate = async (action: GenerationAction) => {
    const profile = getProfile();
    if (!profile) {
      setGenError("No profile found. Set up your profile first.");
      return;
    }
    if (!app) return;
    setGenerating(action);
    setGenError("");
    setAiOutput(null);
    setVersionHistory([]);
    setRefineText("");
    setRefineError("");
    try {
      if (action === "skill-gap") {
        const result = await generateSkillGap(profile, app);
        setSkillGap(result);
        setAiOutput(null);
        setTab("fit");
      } else {
        let content = "";
        if (action === "resume") {
          content = await generateTailoredResume(profile, app);
          updateApplication(app.id, { resumeMarkdown: content });
          setSavedResume(content);
          setApp(prev => prev ? { ...prev, resumeMarkdown: content } : prev);
        }
        else if (action === "cover-letter") content = await generateCoverLetter(profile, app);
        else if (action === "executive-summary") content = await generateExecutiveSummary(profile, app);
        else if (action === "problem-solver") {
          setResearchingPitch(true);
          let researchContext: string | undefined;
          try {
            const { exaApiKey } = getIntegrationSettings();
            if (exaApiKey) {
              const rRes = await fetch("/api/research-company", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ company: app.company, role: app.role, sector: app.sector, exaApiKey }),
              });
              if (rRes.ok) {
                const rData = await rRes.json();
                researchContext = rData.research || undefined;
              }
            }
          } catch {
            // research failed — proceed without it
          } finally {
            setResearchingPitch(false);
          }
          content = await generateProblemSolverPitch(profile, app, researchContext);
        }
        else if (action === "outreach-hm") {
          content = await generateHMOutreach(profile, app);
          queueOutreach(app.slug, app.company, app.role, content);
        } else if (action === "linkedin-dm") {
          content = await generateLinkedInDM(profile, app);
          queueDM(app.slug, app.company, app.role, content);
        } else if (action === "ceo-cold-email") {
          content = await generateCEOColdEmail(profile, app);
          queueCEOEmail(app.slug, app.company, app.role, content);
        }
        setSkillGap(null);
        setAiOutput({ action, content });
      }
    } catch (e: any) {
      setGenError(e.message || "Generation failed.");
    } finally {
      setGenerating(null);
    }
  };

  const handleCopy = () => {
    if (!aiOutput) return;
    navigator.clipboard.writeText(aiOutput.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRefine = async () => {
    if (!aiOutput || !refineText.trim() || !app) return;
    const profile = getProfile();
    if (!profile) { setRefineError("No profile found."); return; }
    setRefining(true);
    setRefineError("");
    try {
      const newContent = await refineGeneration(aiOutput.action, profile, app, aiOutput.content, refineText.trim());
      setVersionHistory(prev => [...prev, { action: aiOutput.action, content: aiOutput.content, instruction: refineText.trim() }]);
      setAiOutput({ action: aiOutput.action, content: newContent });
      setRefineText("");
    } catch (e: any) {
      setRefineError(e.message || "Refine failed.");
    } finally {
      setRefining(false);
    }
  };

  const handleUndoRefine = () => {
    if (versionHistory.length === 0 || !aiOutput) return;
    const previous = versionHistory[versionHistory.length - 1];
    setAiOutput({ action: previous.action, content: previous.content });
    setVersionHistory(prev => prev.slice(0, -1));
  };

  const runEnrichment = async (text: string) => {
    if (!text || text.trim().length < 40) return;
    const profile = getProfile();
    if (!profile) return;
    try {
      const s = getModelSettings();
      const providerSettings = s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined;
      const res = await fetch("/api/enrich-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, profile, providerSettings }),
      });
      if (!res.ok) return;
      const { suggestions } = await res.json();
      if (suggestions?.length > 0) setEnrichSuggestions(suggestions);
    } catch {
      // enrichment is non-critical — silent fail
    }
  };

  const handleDownloadMd = () => {
    if (!aiOutput || !app) return;
    const filename = `${app.company.toLowerCase().replace(/\s+/g, "-")}-${app.role.toLowerCase().replace(/\s+/g, "-")}-${aiOutput.action}.md`;
    const blob = new Blob([aiOutput.content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    if (!aiOutput || !app) return;
    const md = aiOutput.content;
    // Minimal markdown -> HTML transform tuned for resume/letter outputs
    const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    // Render markdown inline patterns: **bold**, [text](url), bare http(s) URLs, and email addresses
    const renderInline = (text: string): string => {
      let out = escapeHtml(text);
      // Markdown links [label](url) -> <a>
      out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, url) =>
        `<a href="${url}" target="_blank" rel="noreferrer">${label}</a>`
      );
      // Bare http(s) URLs not already inside an href attribute
      out = out.replace(/(?<!href=")(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noreferrer">$1</a>');
      // Email addresses
      out = out.replace(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '<a href="mailto:$1">$1</a>');
      // Bold
      out = out.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      return out;
    };
    const lines = md.split("\n");
    let html = "";
    let inList = false;
    const flushList = () => { if (inList) { html += "</ul>"; inList = false; } };
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (!line.trim()) { flushList(); continue; }
      if (line.startsWith("# ")) { flushList(); html += `<h1>${renderInline(line.slice(2))}</h1>`; continue; }
      if (line.startsWith("## ")) { flushList(); html += `<h2>${renderInline(line.slice(3))}</h2>`; continue; }
      if (line.startsWith("### ")) { flushList(); html += `<h3>${renderInline(line.slice(4))}</h3>`; continue; }
      if (/^[-*]\s+/.test(line)) {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${renderInline(line.replace(/^[-*]\s+/, ""))}</li>`;
        continue;
      }
      flushList();
      html += `<p>${renderInline(line)}</p>`;
    }
    flushList();
    const title = `${app.company} - ${app.role} - ${aiOutput.action}`;
    const win = window.open("", "_blank");
    if (!win) { alert("Popup blocked. Allow popups to export PDF."); return; }
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@page { size: letter portrait; margin: 0.35in; }
* { box-sizing: border-box; }
body { font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif; color: #111; line-height: 1.3; font-size: 9.5pt; max-width: 7.8in; margin: 0 auto; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1 { font-size: 16pt; margin: 0 0 3px; letter-spacing: 0.2px; }
h2 { font-size: 9.5pt; text-transform: uppercase; letter-spacing: 0.8px; border-bottom: 0.75px solid #333; padding-bottom: 2px; margin: 9px 0 4px; page-break-after: avoid; }
h3 { font-size: 9.5pt; margin: 5px 0 1px; page-break-after: avoid; }
p { margin: 1px 0; }
ul { margin: 1px 0 4px; padding-left: 15px; }
li { margin: 0; line-height: 1.3; }
strong { font-weight: 600; }
a { color: #0a58ca; text-decoration: none; }
.toolbar { display: none; }
@media screen {
  .toolbar { display: flex !important; position: fixed; top: 12px; right: 12px; gap: 6px; z-index: 999; }
  .toolbar button { font: 12px -apple-system, sans-serif; padding: 8px 14px; background: #111; color: #fff; border: 0; border-radius: 4px; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,0.15); }
  body { background: #f5f5f5; padding: 24px 0; font-size: 9.5pt; }
  #content { background: white; padding: 0.35in; box-shadow: 0 4px 16px rgba(0,0,0,0.08); min-height: 10in; }
}
@media print {
  .toolbar { display: none !important; visibility: hidden !important; }
  a { color: #0a58ca; text-decoration: underline; }
  body { background: white; padding: 0; }
  #content { box-shadow: none; padding: 0; }
  h2, h3 { page-break-after: avoid; }
  ul, li { page-break-inside: avoid; }
}
</style></head><body>
<div class="toolbar">
  <button onclick="window.print()">Save as PDF</button>
  <button onclick="window.close()">Close</button>
</div>
<div id="content">${html}</div>
<script>
window.addEventListener('load', function() {
  var content = document.getElementById('content');
  var pageH = 1020;
  var h = content.scrollHeight;
  if (h > pageH) {
    var ratio = pageH / h;
    var newSize = Math.max(7.5, 9.5 * ratio);
    document.body.style.fontSize = newSize.toFixed(2) + 'pt';
  }
});
<\/script>
</body></html>`);
    win.document.close();
  };

  const handleArchive = () => {
    if (!app.id || !confirm(`Archive ${app.company}, ${app.role}? It leaves your jobs and cannot be brought back.`)) return;
    deleteApplication(app.id);
    router.push("/jobs/");
  };

  const handleNLUpdate = async () => {
    if (!nlText.trim() || !app) return;
    setNlLoading(true);
    setNlError("");
    setNlParsed(null);
    setNlApplied(false);
    try {
      const s = getModelSettings();
      const providerSettings = s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined;
      const res = await fetch("/api/nl-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: nlText, app, providerSettings }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Parse failed");
      setNlParsed(data);
    } catch (e: any) {
      setNlError(e.message || "Failed to parse update.");
    } finally {
      setNlLoading(false);
    }
  };

  const applyNLUpdate = () => {
    if (!nlParsed || !app?.id) return;
    const changes: Partial<Application> = {};

    if (nlParsed.statusChange && nlParsed.newStatus) {
      changes.status = nlParsed.newStatus;
      if (nlParsed.newStatus === "applied") scheduleFollowUp(app.slug, app.company, app.role, nlParsed.reminderDays ?? 7);
    }

    if (nlParsed.noteToAppend) {
      const today = new Date().toISOString().split("T")[0];
      const existing = app.notes ?? "";
      changes.notes = existing ? `${existing}\n\n[${today}] ${nlParsed.noteToAppend}` : `[${today}] ${nlParsed.noteToAppend}`;
    }

    if (nlParsed.interview) {
      const iv = nlParsed.interview;
      const newInterview: Interview = {
        id: generateId(),
        round: iv.round,
        scheduledAt: iv.scheduledAt ?? undefined,
        contact: iv.contact ?? undefined,
        format: iv.format ?? undefined,
        outcome: "pending",
        createdAt: new Date().toISOString(),
      };
      changes.interviews = [...(app.interviews ?? []), newInterview];
    }

    if (nlParsed.contact) {
      changes.contacts = [...(app.contacts ?? []), `${nlParsed.contact.name}${nlParsed.contact.title ? ` (${nlParsed.contact.title})` : ""}`];
    }

    if (nlParsed.reminderDays && !nlParsed.statusChange) {
      scheduleFollowUp(app.slug, app.company, app.role, nlParsed.reminderDays);
    }

    updateApplication(app.id, changes);
    setApp(prev => prev ? { ...prev, ...changes } : prev);
    if (changes.notes) setNoteText(changes.notes);
    setNlApplied(true);
    runEnrichment(nlText);
    setNlText("");
    setTimeout(() => { setNlParsed(null); setNlApplied(false); }, 3000);
  };

  const level = STATUSES.indexOf(app.status);
  const no = app.status === "rejected";
  const url = app.sourceUrl ? link(app.sourceUrl) : "";
  const waiting = (action: GenerationAction, name: string) => generating !== action ? name : action === "problem-solver" && researchingPitch ? "Researching..." : "Writing...";
  const jd = app.jdParsed;
  const talks = app.interviews ?? [];

  return (
    <main>
      <section className="route">
        <div className="route-in">
          <div className="stack">
            <p><Link href="/jobs/">Back to the <Say climb="wall" chess="board" /></Link></p>
            <h1>{app.role}</h1>
            <p style={{ fontSize: 20 }}>{app.company}, {app.location}{app.remote ? ", remote" : ""}</p>
            <div className="line"><StatusPill status={app.status} days={app.days ?? 0} /><span className="tag">{app.bucket}</span></div>
          </div>
          <div>
            <div className={`climb${no ? " fell" : ""}`} role="group" aria-label="How far have you got? Press the one you have reached.">
              {STATUSES.slice(0, 5).map((s, i) => (
                <button key={s} type="button" onClick={() => handleStatusChange(s)} aria-pressed={app.status === s} className={!no && i > level ? "ahead" : ""} style={{ "--i": i } as React.CSSProperties}>
                  <Hold paint={STAGE[s].paint} shape={shapeOf(app.id + s)} piece={STAGE[s].piece} />
                  <span>{STAGE[s].name}</span>
                </button>
              ))}
            </div>
            <div className="line apart" style={{ marginTop: 14 }}>
              <span>{no ? <Say climb="This one is on the mat. Press a hold to pick it up again." chess="This one is off the board. Press a piece to bring it back." /> : <Say climb="Press the hold you have reached." chess="Press the piece you have reached." />}</span>
              <button type="button" className="btn small" aria-pressed={no} onClick={() => handleStatusChange("rejected")}>{STAGE.rejected.name}</button>
            </div>
          </div>
        </div>
      </section>

      <div className="page">
        {enrichSuggestions.length > 0 && <ProfileEnrichmentBanner suggestions={enrichSuggestions} onDismiss={() => setEnrichSuggestions([])} />}

        <div className="tabs" role="tablist" aria-label="About this job">
          {([["do", "What to do"], ["fit", "How you fit"], ["posting", "The posting"], ["form", "Application form"], ["log", `What happened${talks.length ? ` (${talks.length})` : ""}`]] as [Tab, string][]).map(([key, name]) => (
            <button key={key} role="tab" type="button" className="chip" aria-selected={tab === key} onClick={() => setTab(key)}>{name}</button>
          ))}
        </div>

        <div className="cols">
          <div className="stack" role="tabpanel">
            {tab === "do" && (
              <>
                <section className="panel pad stack tight">
                  <div className="line apart">
                    <h2>Next action</h2>
                    <button className="btn small" onClick={() => setEditingNextAction(!editingNextAction)}>{editingNextAction ? "Cancel" : "Edit"}</button>
                  </div>
                  {editingNextAction ? (
                    <div className="line">
                      <input className="grow" type="text" aria-label="Next action" value={nextActionText} onChange={e => setNextActionText(e.target.value)} />
                      <button className="btn main" onClick={handleSaveNextAction}>Save</button>
                    </div>
                  ) : (
                    <>
                      <p style={{ fontSize: 21 }}>{app.nextAction || "Not set"}</p>
                      {app.nextAction && (
                        <div className="line">
                          {/tailor|resume|cv/i.test(app.nextAction) && <button className="btn main" onClick={() => handleGenerate("resume")} disabled={!!generating}>{waiting("resume", "Tailor the resume")}</button>}
                          {/apply/i.test(app.nextAction) && url && <a className="btn main" href={url} target="_blank" rel="noopener noreferrer">Open the posting</a>}
                          {/(outreach|reach out|email|message|dm|contact)/i.test(app.nextAction) && <button className="btn" onClick={() => handleGenerate("outreach-hm")} disabled={!!generating}>{waiting("outreach-hm", "Draft outreach")}</button>}
                          {/review|decide/i.test(app.nextAction) && <button className="btn" onClick={() => handleStatusChange("reviewed")}>Mark reviewed</button>}
                          {/skip|reject|archive/i.test(app.nextAction) && <button className="btn bad" onClick={handleArchive}>Archive</button>}
                          <button className="btn" onClick={() => { setNextActionText(""); if (app.id) { updateApplication(app.id, { nextAction: "" }); setApp(prev => prev ? { ...prev, nextAction: "" } : prev); } }}>Mark done</button>
                        </div>
                      )}
                    </>
                  )}
                </section>

                {genError && (
                  <div className="say bad line apart" role="alert">
                    <span>{genError}</span>
                    {genError.includes("Settings") && <Link href="/settings/" className="btn small">Settings</Link>}
                    {genError.includes("profile") && <Link href="/profile/" className="btn small">Set up profile</Link>}
                  </div>
                )}

                {aiOutput && (
                  <section className="panel pad on stack" aria-live="polite">
                    <div className="line apart">
                      <h2>{NAMES[aiOutput.action]}</h2>
                      <div className="line">
                        <button className="btn small" onClick={handleCopy}>{copied ? "Copied!" : "Copy"}</button>
                        <button className="btn small" onClick={handleDownloadMd}>Download text (.md)</button>
                        <button className="btn small main" onClick={handleExportPdf}>Export PDF</button>
                        <button className="btn small" onClick={() => setAiOutput(null)}>Close</button>
                      </div>
                    </div>
                    {aiOutput.content?.trim() ? <pre className="paper" tabIndex={0}>{aiOutput.content}</pre> : (
                      <div className="say bad stack tight">
                        <p>AI returned an empty response. Try regenerating, or switch model in Settings if Together is rate-limited.</p>
                        <p><button className="btn main" onClick={() => handleGenerate(aiOutput.action)}>Regenerate</button></p>
                      </div>
                    )}
                    {aiOutput.content?.trim() && (
                      <div className="well stack tight">
                        <div className="line apart">
                          <h3>What should change?</h3>
                          {versionHistory.length > 0 && (
                            <div className="line">
                              <small>{versionHistory.length} edit{versionHistory.length === 1 ? "" : "s"}</small>
                              <button className="btn small" onClick={handleUndoRefine} disabled={refining}>Undo last</button>
                            </div>
                          )}
                        </div>
                        <p className="fine">Say it in your own words. It only edits what you ask. For example: &quot;Make the summary punchier&quot;, &quot;Add my degree to Education&quot;, &quot;Rewrite paragraph 2 to focus on AI work&quot;.</p>
                        <textarea value={refineText} onChange={e => setRefineText(e.target.value)} aria-label="What should change?" placeholder="What should change?" rows={3} disabled={refining}
                          onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handleRefine(); } }} />
                        <div className="line apart">
                          <small>Cmd/Ctrl+Enter to send</small>
                          <button className="btn main" onClick={handleRefine} disabled={!refineText.trim() || refining}>{refining ? "Refining..." : "Apply edit"}</button>
                        </div>
                        {refineError && <p className="is-bad" role="alert">{refineError}</p>}
                      </div>
                    )}
                  </section>
                )}

                <section className="panel pad stack">
                  <div><h2>Write it for me</h2><p className="fine" style={{ marginTop: 8 }}>It picks from what is true in your profile. You read it before anyone else does.</p></div>
                  <div className="make">
                    {PAPERS.map(x => <button key={x.action} onClick={() => handleGenerate(x.action)} disabled={!!generating}><b>{waiting(x.action, x.name)}</b><small>{x.about}</small></button>)}
                  </div>
                  <h3>Reach a person</h3>
                  <div className="make">
                    <button onClick={() => setShowContacts(s => !s)} aria-expanded={showContacts}><b>{showContacts ? "Hide contacts" : "Find contacts"}</b><small>Who hires, who could refer you, who runs it.</small></button>
                    {NOTES.map(x => <button key={x.action} onClick={() => handleGenerate(x.action)} disabled={!!generating}><b>{waiting(x.action, x.name)}</b><small>{x.about}</small></button>)}
                  </div>
                </section>

                {showContacts && (() => {
                  const profile = getProfile();
                  return profile ? <ContactsPanel app={app} profile={profile} onClose={() => setShowContacts(false)} /> : null;
                })()}

                {savedResume && (
                  <section className="panel pad stack">
                    <div className="line apart">
                      <h2>Saved resume</h2>
                      <div className="line">
                        {resumeSaved && <span className="is-good" role="status">Saved</span>}
                        <button className="btn small" onClick={() => { navigator.clipboard.writeText(savedResume); }}>Copy</button>
                        <button className="btn small" onClick={() => {
                          if (editingResume) {
                            updateApplication(app.id, { resumeMarkdown: resumeEditText });
                            setSavedResume(resumeEditText);
                            setApp(prev => prev ? { ...prev, resumeMarkdown: resumeEditText } : prev);
                            setEditingResume(false);
                            setResumeSaved(true);
                            setTimeout(() => setResumeSaved(false), 2000);
                          } else {
                            setResumeEditText(savedResume);
                            setEditingResume(true);
                          }
                        }}>{editingResume ? "Save edits" : "Edit"}</button>
                        {editingResume && <button className="btn small bad" onClick={() => setEditingResume(false)}>Cancel</button>}
                        <button className="btn small" onClick={() => setAiOutput({ action: "resume", content: editingResume ? resumeEditText : savedResume })}>Open to export as PDF</button>
                      </div>
                    </div>
                    {editingResume
                      ? <textarea value={resumeEditText} onChange={e => setResumeEditText(e.target.value)} rows={26} aria-label="Edit the saved resume" />
                      : <pre className="paper" tabIndex={0} style={{ maxHeight: 420 }}>{savedResume}</pre>}
                  </section>
                )}
              </>
            )}

            {tab === "fit" && (
              <>
                <section className="panel pad stack">
                  {app.afScore ? (
                    <>
                      <div className="line apart start">
                        <div><h2><Say climb="Can you hold on?" chess="Is it worth your evening?" /></h2><p className="fine" style={{ marginTop: 8 }}>Five things decide it. <Say climb="A solid hold is one you can trust." chess="A bright one is in your favour." /></p></div>
                        <p className={`num ${tone(app.afScore.global, 4, 3.5)}`}>{app.afScore.global?.toFixed(1)}<small> out of 5</small></p>
                      </div>
                      <div>
                        {PARTS.map(({ key, label, old }, i) => {
                          const block = app.afScore!.scores[key];
                          if (!block) return null;
                          return (
                            <div key={key} className="grip">
                              <Hold paint={block.score >= 4 ? "mint" : block.score >= 3 ? "yellow" : "stone"} shape={i + 1} className={block.score < 3 ? "none" : ""} />
                              <div><h3>{label}</h3><small>{old}</small><p>{block.reasoning}</p></div>
                              <b className={tone(block.score, 4, 3)}>{block.score}/5</b>
                            </div>
                          );
                        })}
                      </div>
                      <dl className="two about">
                        <div><dt>Kind of job (archetype)</dt><dd>{app.afScore.archetype?.primary}{app.afScore.archetype?.secondary && ` + ${app.afScore.archetype.secondary}`}</dd></div>
                        {app.afScore.legitimacy && <div style={{ margin: 0 }}><dt>Is the posting real? (legitimacy)</dt><dd className={app.afScore.legitimacy.tier === "high_confidence" ? "is-good" : app.afScore.legitimacy.tier === "suspicious" ? "is-bad" : "is-mid"}>{app.afScore.legitimacy.tier?.replace(/_/g, " ")}</dd></div>}
                      </dl>
                    </>
                  ) : (
                    <>
                      <h2>Match score</h2>
                      <p className="num">{app.score.toFixed(1)}<small> out of 10</small></p>
                      <p className="fine">{app.bucket} bucket</p>
                    </>
                  )}
                </section>

                <section className="panel pad stack">
                  <div className="line apart">
                    <h2>What is missing?</h2>
                    <div className="line">
                      <button className="btn main" onClick={() => handleGenerate("skill-gap")} disabled={!!generating}>{generating === "skill-gap" ? "Analyzing..." : skillGap ? "Check again" : "Check the skill gap"}</button>
                      {skillGap && <button className="btn" onClick={() => setSkillGap(null)}>Close</button>}
                    </div>
                  </div>
                  {genError && <p className="is-bad" role="alert">{genError}</p>}
                  {!skillGap ? <p>It compares the posting with your profile, skill by skill, and says what to do about each gap.</p> : (
                    <>
                      <div className="line start">
                        <p className={`num ${tone(skillGap.overallReadiness, 75, 50)}`}>{skillGap.overallReadiness}%</p>
                        <p>Role readiness<br />{skillGap.headline}</p>
                      </div>
                      {skillGap.strongMatches.length > 0 && <div><h3><Say climb="You can hold these" chess="You already have these" /> ({skillGap.strongMatches.length} strong)</h3>
                        {skillGap.strongMatches.map((m, i) => <div className="grip" key={i}><Hold paint="mint" shape={i % 8 + 1} /><div><h4>{m.skill}</h4><p>{m.evidence}</p></div></div>)}</div>}
                      {skillGap.partialMatches.length > 0 && <div><h3>Almost ({skillGap.partialMatches.length} partial)</h3>
                        {skillGap.partialMatches.map((m, i) => <div className="grip" key={i}><Hold paint="yellow" shape={(i + 3) % 8 + 1} /><div><h4>{m.skill}</h4><p>Gap: {m.gap}</p><p>Fix: {m.suggestion}</p></div></div>)}</div>}
                      {skillGap.missingSkills.length > 0 && <div><h3><Say climb="No hold here yet" chess="Not yet" /> ({skillGap.missingSkills.length} missing)</h3>
                        {skillGap.missingSkills.map((m, i) => <div className="grip" key={i}><Hold paint="stone" shape={(i + 5) % 8 + 1} className="none" /><div><h4>{m.skill}</h4><p>{m.suggestion}</p></div><span className={`tag ${m.priority === "high" ? "is-bad" : ""}`}>{m.priority}</span></div>)}</div>}
                    </>
                  )}
                </section>
              </>
            )}

            {tab === "posting" && (
              <section className="panel pad stack">
                <div className="line apart">
                  <h2>What they ask for</h2>
                  {jd?.yearsExperienceRequired && <span className="tag">{jd.yearsExperienceRequired}+ years required</span>}
                </div>
                {!jd && <p>Nothing has been read out of this posting yet.</p>}
                {jd?.keyRequirements?.length > 0 && <div className="stack tight"><h3>Key requirements</h3><ul className="dots">{jd.keyRequirements.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul></div>}
                {jd?.keywords?.length > 0 && (
                  <div className="well stack tight">
                    <div className="line apart"><h3>Say these exact words</h3><button className="btn small" onClick={() => navigator.clipboard.writeText(jd.keywords.join(", "))}>Copy all</button></div>
                    <p className="fine">Keywords the screening software (ATS) looks for in your resume. Press one to copy it.</p>
                    <div className="tags">{jd.keywords.map((kw: string, i: number) => <button key={i} className="tag" title="Copy" onClick={() => navigator.clipboard.writeText(kw)}>{kw}</button>)}</div>
                  </div>
                )}
                {jd?.technicalSkills?.length > 0 && <div className="stack tight"><h3>Technical skills required</h3><div className="tags">{jd.technicalSkills.map((s: string, i: number) => <span key={i} className="tag">{s}</span>)}</div></div>}
                {jd?.softSkills?.length > 0 && <div className="stack tight"><h3>Soft skills and behaviours</h3><div className="tags">{jd.softSkills.map((s: string, i: number) => <span key={i} className="tag">{s}</span>)}</div></div>}
                {jd?.redFlags?.length > 0 && <div className="say bad stack tight"><h3>Red flags</h3><ul className="dots">{jd.redFlags.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul></div>}
                {url && <p><small>Source</small><br /><a href={url} target="_blank" rel="noopener noreferrer">{app.sourceUrl}</a></p>}
              </section>
            )}

            {tab === "form" && (
              <FormQASection
                jdRaw={app.jdRaw}
                companyName={app.company}
                roleTitle={app.role}
                savedAnswers={app.formAnswers}
                onSave={qa => { updateApplication(app.id, { formAnswers: qa }); setApp(prev => prev ? { ...prev, formAnswers: qa } : prev); }}
              />
            )}

            {tab === "log" && (
              <>
                {talks.length > 0 && (
                  <section className="panel pad">
                    <h2>Interviews ({talks.length})</h2>
                    <ul className="rows" style={{ marginTop: 20 }}>
                      {talks.map((iv, i) => (
                        <li key={iv.id ?? i}>
                          <Hold paint="pink" shape={i % 8 + 1} w={40} h={32} />
                          <div className="grow">
                            <h3 style={{ textTransform: "capitalize" }}>{iv.round?.replace(/_/g, " ")}</h3>
                            <p>{[iv.scheduledAt, iv.format?.replace(/_/g, " "), iv.contact && `with ${iv.contact}${iv.interviewerTitle ? `, ${iv.interviewerTitle}` : ""}`].filter(Boolean).join(", ")}</p>
                            {iv.notes && <p>{iv.notes}</p>}
                          </div>
                          <span className={`tag ${iv.outcome === "passed" ? "is-good" : iv.outcome === "rejected" ? "is-bad" : ""}`}>{iv.outcome ?? "pending"}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <section className="panel pad stack tight">
                  <div className="line apart">
                    <h2>Notes</h2>
                    <div className="line">
                      {saved && <span className="is-good" role="status">Saved</span>}
                      <button className="btn small" onClick={() => setEditingNote(!editingNote)}>{editingNote ? "Cancel" : "Edit"}</button>
                    </div>
                  </div>
                  {editingNote ? (
                    <>
                      <textarea value={noteText} onChange={e => setNoteText(e.target.value)} rows={7} aria-label="Notes" />
                      <p><button className="btn main" onClick={handleSaveNote}>Save notes</button></p>
                    </>
                  ) : <p style={{ whiteSpace: "pre-wrap" }}>{app.notes || "No notes yet. Press Edit to add one."}</p>}
                </section>
                <section className="panel pad">
                  <h2>Timeline</h2>
                  <ol className="rows" style={{ marginTop: 20 }}>
                    <li><small style={{ width: 96 }}>{app.capturedAt}</small><StatusPill status="sourced" /><span className="grow">{app.sourceUrl ? `from ${app.sourceUrl}` : "Posting added"}</span></li>
                    {talks.map((iv, i) => <li key={iv.id ?? i}><small style={{ width: 96 }}>{iv.scheduledAt ?? iv.createdAt?.split("T")[0]}</small><StatusPill status="interview" /><span className="grow">{iv.round?.replace(/_/g, " ")}{iv.contact ? ` with ${iv.contact}` : ""}</span></li>)}
                    {app.status !== "sourced" && <li><small style={{ width: 96 }}>{app.updatedAt?.split("T")[0] ?? app.capturedAt}</small><StatusPill status={app.status} /><span className="grow">Status updated</span></li>}
                  </ol>
                </section>
              </>
            )}
          </div>

          <aside className="stack">
            <section className="panel stack tight">
              <h3>What happened?</h3>
              <p className="fine">Tell it like you would tell a friend. It files the date, the person and the next step, after you agree.</p>
              <textarea value={nlText} onChange={e => setNlText(e.target.value)} aria-label="What happened?" rows={4}
                onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleNLUpdate(); }}
                placeholder='e.g. "Got a call from Priya at a consulting firm. Second round case interview next Tuesday at 2pm via video."' />
              <button className="btn main" onClick={handleNLUpdate} disabled={nlLoading || !nlText.trim()}>{nlLoading ? "Reading..." : "Update"}</button>
              <small>⌘+Enter to submit</small>
              {nlError && <p className="is-bad" role="alert">{nlError}</p>}
              {nlApplied && <p className="say good" role="status">Done. The job is updated.</p>}
              {nlParsed && !nlApplied && (
                <div className="well stack tight">
                  <h4>Is this right?</h4>
                  <p>{nlParsed.summary}</p>
                  <dl className="about">
                    {nlParsed.statusChange && nlParsed.newStatus && <div><dt>Stage</dt><dd><StatusPill status={nlParsed.newStatus} /></dd></div>}
                    {nlParsed.interview && <div><dt>Interview</dt><dd>{nlParsed.interview.round.replace(/_/g, " ")}{nlParsed.interview.scheduledAt ? ` on ${nlParsed.interview.scheduledAt}` : ""}{nlParsed.interview.format ? ` via ${nlParsed.interview.format}` : ""}</dd></div>}
                    {nlParsed.contact && <div><dt>Contact</dt><dd>{nlParsed.contact.name}{nlParsed.contact.title ? ` (${nlParsed.contact.title})` : ""}</dd></div>}
                    {nlParsed.reminderDays && <div><dt>Reminder</dt><dd>in {nlParsed.reminderDays} days</dd></div>}
                    <div><dt>Note</dt><dd>{nlParsed.noteToAppend}</dd></div>
                  </dl>
                  <div className="line">
                    <button className="btn small main" onClick={applyNLUpdate}>Apply changes</button>
                    <button className="btn small" onClick={() => setNlParsed(null)}>Dismiss</button>
                  </div>
                </div>
              )}
            </section>

            <section className="panel">
              <h3 style={{ marginBottom: 14 }}>Contacts</h3>
              {(app.contacts ?? []).length > 0
                ? <ul className="stack tight">{app.contacts.map((c, i) => <li key={i}>{typeof c === "string" ? c : JSON.stringify(c)}</li>)}</ul>
                : <p className="fine">No contacts yet</p>}
            </section>

            <section className="panel">
              <h3 style={{ marginBottom: 14 }}>Details</h3>
              <dl className="about">
                {([
                  ["Kind of job", app.bucket],
                  ["Seniority", app.seniority],
                  ["Sector", app.sector],
                  ["Remote", app.remote ? "Yes" : "No"],
                  ["Saved on", app.capturedAt],
                  ["Days since you saved it", `${app.days ?? 0}`],
                ] as [string, string][]).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "Not set"}</dd></div>)}
              </dl>
            </section>
            <p><button className="btn bad" onClick={handleArchive}>Archive this job</button></p>
          </aside>
        </div>
      </div>
    </main>
  );
}

export default function ApplicationPage() {
  return (
    <>
      <Header />
      <Suspense fallback={<main className="page">Loading...</main>}>
        <ApplicationDetail />
      </Suspense>
      <Footer />
    </>
  );
}
