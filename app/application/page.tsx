"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Header, Footer, ScoreBar, StatusPill } from "../components";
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
const STATUSES = ["sourced", "reviewed", "applied", "interview", "offer", "rejected"] as const;

function ApplicationDetail() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const slug = searchParams.get("slug") ?? "";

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

  if (loadingApp) return <div style={{ padding: 48, textAlign: "center", fontFamily: "var(--font-mono)", color: "var(--text-tertiary)" }}>Loading...</div>;
  if (!slug) return <div style={{ padding: 48, textAlign: "center", fontFamily: "var(--font-mono)", color: "var(--text-tertiary)" }}>No application selected</div>;
  if (!app) {
    let storedSlugs: string[] = [];
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem("careeros_apps") : null;
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) storedSlugs = parsed.map((a: any) => a.slug).filter(Boolean);
    } catch {}
    return (
      <div style={{ padding: 48, maxWidth: 480, margin: "0 auto", fontFamily: "var(--font-mono)" }}>
        <div style={{ fontSize: "1rem", fontWeight: 500, marginBottom: 12, color: "var(--text-primary)" }}>Application not found</div>
        <div style={{ fontSize: "0.875rem", color: "var(--text-tertiary)", marginBottom: 8 }}>Looking for: <code style={{ background: "var(--surface)", padding: "2px 6px", borderRadius: 10 }}>{slug}</code></div>
        {storedSlugs.length > 0 ? (
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: "0.8125rem", color: "var(--text-tertiary)", marginBottom: 6 }}>Stored applications ({storedSlugs.length}):</div>
            {storedSlugs.map(s => (
              <div key={s}>
                <a href={`/application/?slug=${s}`} style={{ fontSize: "0.875rem", color: "var(--accent)", display: "block", padding: "2px 0" }}>{s}</a>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: "0.875rem", color: "var(--error)", marginBottom: 24 }}>No applications found in localStorage on this browser.</div>
        )}
        <a href="/" style={{ fontSize: "0.875rem", color: "var(--accent)" }}>← Back to pipeline</a>
      </div>
    );
  }

  const filled = Math.round(app.score);
  const empty = 10 - filled;

  const handleStatusChange = (newStatus: typeof STATUSES[number]) => {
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
    if (!app.id || !confirm(`Archive ${app.company}, ${app.role}?`)) return;
    deleteApplication(app.id);
    router.push("/");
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

  return (
    <main className="container" style={{ paddingTop: 32, paddingBottom: 64, flex: 1 }}>
      {/* Profile Enrichment Banner */}
      {enrichSuggestions.length > 0 && (
        <ProfileEnrichmentBanner
          suggestions={enrichSuggestions}
          onDismiss={() => setEnrichSuggestions([])}
        />
      )}

      {/* Breadcrumb */}
      <div style={{ marginBottom: 24 }}>
        <Link href="/" className="label" style={{ color: "var(--text-tertiary)", textDecoration: "none" }}>
          {"←"} Pipeline
        </Link>
      </div>

      {/* Title block */}
      <div style={{ borderBottom: "1px solid var(--border)", paddingBottom: 24, marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
          <div>
            <h1 style={{ fontFamily: "var(--font-mono)", fontSize: "clamp(2.5rem, 5vw, 4.25rem)", fontWeight: 400, letterSpacing: "-0.065em", lineHeight: 1, marginBottom: 8 }}>
              {app.company}
            </h1>
            <p style={{ fontSize: "1.125rem", color: "var(--text-secondary)", marginBottom: 12 }}>
              {app.role}
            </p>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <span className="label">{app.location}{app.remote ? " · Remote" : ""}</span>
              <StatusPill status={app.status} days={app.days ?? 0} />
              <span className="label">{app.bucket}</span>
            </div>
          </div>
          {/* Status changer */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {STATUSES.map(s => (
              <button
                key={s}
                className="btn"
                onClick={() => handleStatusChange(s)}
                style={{
                  borderColor: app.status === s ? `var(--status-${s})` : undefined,
                  color: app.status === s ? `var(--status-${s})` : undefined,
                  fontSize: "0.8125rem",
                  padding: "4px 8px",
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* NL Update */}
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 20, marginBottom: 24 }}>
        <div className="label" style={{ marginBottom: 10, fontSize: "0.8125rem" }}>Log update</div>
        <div style={{ display: "flex", gap: 8 }}>
          <textarea
            value={nlText}
            onChange={e => setNlText(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleNLUpdate(); }}
            placeholder='e.g. "Got a call from Priya at a consulting firm. Second round case interview next Tuesday at 2pm via video."'
            rows={2}
            style={{ flex: 1, padding: "8px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.9375rem", resize: "vertical" }}
          />
          <button className="btn btn-primary" onClick={handleNLUpdate} disabled={nlLoading || !nlText.trim()} style={{ alignSelf: "flex-end", padding: "8px 16px", whiteSpace: "nowrap" }}>
            {nlLoading ? "Parsing..." : "Update"}
          </button>
        </div>
        <div className="label" style={{ marginTop: 4, fontSize: "0.8125rem", color: "var(--text-tertiary)" }}>⌘+Enter to submit</div>
        {nlError && <div style={{ marginTop: 8, color: "var(--error)", fontFamily: "var(--font-mono)", fontSize: "0.875rem" }}>{nlError}</div>}

        {nlApplied && (
          <div style={{ marginTop: 10, color: "var(--success)", fontFamily: "var(--font-mono)", fontSize: "0.875rem" }}>Applied: application updated</div>
        )}

        {nlParsed && !nlApplied && (
          <div style={{ marginTop: 12, background: "var(--bg-primary)", border: "1px solid var(--accent)", borderRadius: "var(--radius)", padding: 14 }}>
            <div className="label" style={{ color: "var(--accent)", marginBottom: 8, fontSize: "0.8125rem" }}>Parsed update, confirm to apply</div>
            <p style={{ fontFamily: "var(--font-mono)", fontSize: "0.9375rem", color: "var(--text-primary)", marginBottom: 10 }}>{nlParsed.summary}</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 12 }}>
              {nlParsed.statusChange && nlParsed.newStatus && (
                <div style={{ fontSize: "0.875rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                  <span style={{ color: "var(--text-tertiary)" }}>Status →</span> <span style={{ color: `var(--status-${nlParsed.newStatus})` }}>{nlParsed.newStatus}</span>
                </div>
              )}
              {nlParsed.interview && (
                <div style={{ fontSize: "0.875rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                  <span style={{ color: "var(--text-tertiary)" }}>Interview →</span> {nlParsed.interview.round.replace(/_/g, " ")}{nlParsed.interview.scheduledAt ? ` on ${nlParsed.interview.scheduledAt}` : ""}{nlParsed.interview.format ? ` via ${nlParsed.interview.format}` : ""}
                </div>
              )}
              {nlParsed.contact && (
                <div style={{ fontSize: "0.875rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                  <span style={{ color: "var(--text-tertiary)" }}>Contact →</span> {nlParsed.contact.name}{nlParsed.contact.title ? ` (${nlParsed.contact.title})` : ""}
                </div>
              )}
              {nlParsed.reminderDays && (
                <div style={{ fontSize: "0.875rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                  <span style={{ color: "var(--text-tertiary)" }}>Reminder →</span> in {nlParsed.reminderDays} days
                </div>
              )}
              <div style={{ fontSize: "0.875rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                <span style={{ color: "var(--text-tertiary)" }}>Note →</span> {nlParsed.noteToAppend}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-primary" style={{ padding: "6px 14px" }} onClick={applyNLUpdate}>Apply changes</button>
              <button className="btn" style={{ padding: "6px 14px" }} onClick={() => setNlParsed(null)}>Dismiss</button>
            </div>
          </div>
        )}
      </div>

      {/* Two-column layout */}
      <div className="app-two-col">
        {/* Left */}
        <div>
          {/* Score */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
            {app.afScore ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
                  <div>
                    <div className="label" style={{ marginBottom: 4 }}>A-F evaluation</div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: "3rem", fontWeight: 300, lineHeight: 1, color: app.afScore.global >= 4.5 ? "var(--success)" : app.afScore.global >= 4.0 ? "var(--accent)" : app.afScore.global >= 3.5 ? "var(--text-primary)" : "var(--text-secondary)" }}>
                        {app.afScore.global?.toFixed(1)}
                      </span>
                      <span style={{ color: "var(--text-tertiary)", fontFamily: "var(--font-mono)" }}>/5</span>
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="label" style={{ marginBottom: 4 }}>Archetype</div>
                    <div style={{ color: "var(--text-primary)", fontSize: "1rem" }}>{app.afScore.archetype?.primary}</div>
                    {app.afScore.archetype?.secondary && (
                      <div style={{ color: "var(--text-tertiary)", fontSize: "0.875rem" }}>+ {app.afScore.archetype.secondary}</div>
                    )}
                  </div>
                </div>
                {[
                  { key: "cv_match" as const, label: "CV match" },
                  { key: "north_star" as const, label: "North star" },
                  { key: "comp" as const, label: "Comp" },
                  { key: "culture" as const, label: "Culture" },
                  { key: "red_flags" as const, label: "Red flags (5=none)" },
                ].map(({ key, label }) => {
                  const block = app.afScore!.scores[key];
                  if (!block) return null;
                  const color = block.score >= 4 ? "var(--success)" : block.score >= 3 ? "var(--accent)" : "var(--error)";
                  return (
                    <div key={key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: "1px solid var(--border-light)", fontSize: "0.875rem" }}>
                      <span style={{ color: "var(--text-secondary)", fontFamily: "var(--font-mono)", fontSize: "0.8125rem", }}>{label}</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <span style={{ color: "var(--text-tertiary)", maxWidth: 220, textAlign: "right", fontSize: "0.875rem" }}>{block.reasoning}</span>
                        <span style={{ color, fontFamily: "var(--font-mono)", fontWeight: 500, minWidth: 28, textAlign: "right" }}>{block.score}/5</span>
                      </div>
                    </div>
                  );
                })}
                {app.afScore.legitimacy && (
                  <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span className="label" style={{ fontSize: "0.8125rem" }}>Legitimacy</span>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", color: app.afScore.legitimacy.tier === "high_confidence" ? "var(--success)" : app.afScore.legitimacy.tier === "suspicious" ? "var(--error)" : "var(--accent)" }}>
                      {app.afScore.legitimacy.tier?.replace(/_/g, " ")}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="label" style={{ marginBottom: 12 }}>Match score</div>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "3rem", fontWeight: 300, color: "var(--accent)", lineHeight: 1 }}>
                    {app.score.toFixed(1)}
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: "1.25rem", letterSpacing: 2 }}>
                      <span style={{ color: "var(--accent)" }}>{"█".repeat(filled)}</span>
                      <span style={{ color: "var(--border)" }}>{"░".repeat(empty)}</span>
                    </div>
                    <div className="label" style={{ marginTop: 4 }}>{app.bucket} bucket</div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Next action */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div className="label">Next action</div>
              <button className="btn" style={{ fontSize: "0.8125rem", padding: "4px 8px" }} onClick={() => setEditingNextAction(!editingNextAction)}>
                {editingNextAction ? "Cancel" : "Edit"}
              </button>
            </div>
            {editingNextAction ? (
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  value={nextActionText}
                  onChange={e => setNextActionText(e.target.value)}
                  style={{ flex: 1, padding: 8, background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "1rem" }}
                />
                <button className="btn btn-primary" style={{ padding: "8px 16px" }} onClick={handleSaveNextAction}>Save</button>
              </div>
            ) : (
              <>
                <p className="mono" style={{ color: "var(--text-primary)", marginBottom: app.nextAction ? 12 : 0 }}>{app.nextAction || "Not set"}</p>
                {app.nextAction && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {/tailor|resume|cv/i.test(app.nextAction) && (
                      <button className="btn btn-primary" style={{ fontSize: "0.8125rem", padding: "6px 14px" }} onClick={() => handleGenerate("resume")} disabled={!!generating}>
                        {generating === "resume" ? "Generating..." : "Tailor resume →"}
                      </button>
                    )}
                    {/apply/i.test(app.nextAction) && app.sourceUrl && (
                      <a className="btn btn-primary" href={app.sourceUrl.startsWith("http") ? app.sourceUrl : `https://${app.sourceUrl}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.8125rem", padding: "6px 14px", textDecoration: "none" }}>
                        Open posting →
                      </a>
                    )}
                    {/(outreach|reach out|email|message|dm|contact)/i.test(app.nextAction) && (
                      <button className="btn" style={{ fontSize: "0.8125rem", padding: "6px 14px" }} onClick={() => handleGenerate("outreach-hm")} disabled={!!generating}>
                        Draft outreach →
                      </button>
                    )}
                    {/skip|reject|archive/i.test(app.nextAction) && (
                      <button className="btn" style={{ fontSize: "0.8125rem", padding: "6px 14px", borderColor: "var(--error)", color: "var(--error)" }} onClick={handleArchive}>
                        Archive →
                      </button>
                    )}
                    {/review|decide/i.test(app.nextAction) && (
                      <button className="btn" style={{ fontSize: "0.8125rem", padding: "6px 14px" }} onClick={() => handleStatusChange("reviewed")}>
                        Mark reviewed →
                      </button>
                    )}
                    <button
                      className="btn"
                      style={{ fontSize: "0.8125rem", padding: "6px 14px", color: "var(--text-tertiary)" }}
                      onClick={() => { setNextActionText(""); if (app.id) { updateApplication(app.id, { nextAction: "" }); setApp(prev => prev ? { ...prev, nextAction: "" } : prev); } }}
                    >
                      Mark done ✓
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Actions */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
            <div className="label" style={{ marginBottom: 16 }}>Actions</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button className="btn btn-primary" onClick={() => handleGenerate("resume")} disabled={!!generating}>
                {generating === "resume" ? "Generating..." : "Tailor resume"}
              </button>
              <button className="btn" onClick={() => handleGenerate("cover-letter")} disabled={!!generating}>
                {generating === "cover-letter" ? "Generating..." : "Cover letter"}
              </button>
              <button className="btn" onClick={() => handleGenerate("executive-summary")} disabled={!!generating}>
                {generating === "executive-summary" ? "Generating..." : "Executive summary"}
              </button>
              <button className="btn" style={{ borderColor: "var(--accent)", color: "var(--accent)" }} onClick={() => handleGenerate("problem-solver")} disabled={!!generating}>
                {generating === "problem-solver" ? (researchingPitch ? "Researching..." : "Generating...") : "Problem solver pitch"}
              </button>
              <button className="btn" onClick={() => handleGenerate("skill-gap")} disabled={!!generating}>
                {generating === "skill-gap" ? "Analyzing..." : "Skill gap"}
              </button>
              <button className="btn" onClick={() => handleGenerate("outreach-hm")} disabled={!!generating}>
                {generating === "outreach-hm" ? "Generating..." : "Outreach: hiring manager"}
              </button>
              <button className="btn" onClick={() => handleGenerate("linkedin-dm")} disabled={!!generating}>
                {generating === "linkedin-dm" ? "Generating..." : "LinkedIn DM"}
              </button>
              <button className="btn" style={{ borderColor: "var(--info)", color: "var(--info)" }} onClick={() => handleGenerate("ceo-cold-email")} disabled={!!generating}>
                {generating === "ceo-cold-email" ? "Generating..." : "CEO cold email"}
              </button>
              <button className="btn" style={{ borderColor: "var(--accent)", color: "var(--accent)" }} onClick={() => setShowContacts(s => !s)}>
                {showContacts ? "Hide contacts" : "Find contacts"}
              </button>
              <button className="btn" style={{ borderColor: "var(--error)", color: "var(--error)" }} onClick={handleArchive}>Archive</button>
            </div>
            {genError && (
              <div style={{ marginTop: 12, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ color: "var(--error)", fontFamily: "var(--font-mono)", fontSize: "0.875rem" }}>{genError}</span>
                {genError.includes("Settings") && (
                  <Link href="/settings/" className="btn" style={{ borderColor: "var(--error)", color: "var(--error)", textDecoration: "none", fontSize: "0.8125rem", padding: "4px 8px" }}>Settings</Link>
                )}
                {genError.includes("profile") && (
                  <Link href="/profile/" className="btn" style={{ textDecoration: "none", fontSize: "0.8125rem", padding: "4px 8px" }}>Set up profile</Link>
                )}
              </div>
            )}
          </div>

          {/* Contacts Panel */}
          {showContacts && (() => {
            const profile = getProfile();
            return profile ? <ContactsPanel app={app} profile={profile} onClose={() => setShowContacts(false)} /> : null;
          })()}

          {/* AI Output Panel */}
          {aiOutput && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--accent)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div className="label" style={{ color: "var(--accent)" }}>
                  {aiOutput.action === "resume" && "Tailored resume"}
                  {aiOutput.action === "cover-letter" && "Cover letter"}
                  {aiOutput.action === "executive-summary" && "Executive summary"}
                  {aiOutput.action === "problem-solver" && "Problem solver pitch"}
                  {aiOutput.action === "outreach-hm" && "Outreach email to the hiring manager"}
                  {aiOutput.action === "linkedin-dm" && "LinkedIn DM"}
                  {aiOutput.action === "ceo-cold-email" && "CEO cold email"}
                  {aiOutput.action === "referral-dm" && "Referral DM"}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn" style={{ fontSize: "0.8125rem", padding: "4px 10px" }} onClick={handleCopy}>
                    {copied ? "Copied!" : "Copy"}
                  </button>
                  <button className="btn" style={{ fontSize: "0.8125rem", padding: "4px 10px" }} onClick={handleDownloadMd}>Download .MD</button>
                  <button className="btn" style={{ fontSize: "0.8125rem", padding: "4px 10px", borderColor: "var(--accent)", color: "var(--accent)" }} onClick={handleExportPdf}>Export PDF</button>
                  <button className="btn" style={{ fontSize: "0.8125rem", padding: "4px 10px" }} onClick={() => setAiOutput(null)}>Close</button>
                </div>
              </div>
              {aiOutput.content?.trim() ? (
                <pre style={{ whiteSpace: "pre-wrap", fontFamily: "var(--font-mono)", fontSize: "0.9375rem", color: "var(--text-secondary)", lineHeight: 1.7, margin: 0, maxHeight: 600, overflowY: "auto" }}>
                  {aiOutput.content}
                </pre>
              ) : (
                <div style={{ color: "var(--error)", fontFamily: "var(--font-mono)", fontSize: "0.9375rem" }}>
                  AI returned an empty response. Try regenerating, or switch model in Settings if Together is rate-limited.
                  <div style={{ marginTop: 12 }}>
                    <button className="btn btn-primary" style={{ padding: "6px 12px", fontSize: "0.875rem" }} onClick={() => handleGenerate(aiOutput.action)}>Regenerate</button>
                  </div>
                </div>
              )}

              {/* Refine with AI — chat box */}
              {aiOutput.content?.trim() && (
                <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px dashed var(--border)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, flexWrap: "wrap", gap: 6 }}>
                    <div className="label" style={{ fontSize: "0.8125rem", color: "var(--accent)" }}>Refine with AI</div>
                    {versionHistory.length > 0 && (
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", color: "var(--text-tertiary)" }}>
                          {versionHistory.length} edit{versionHistory.length === 1 ? "" : "s"}
                        </span>
                        <button className="btn" style={{ fontSize: "0.8125rem", padding: "2px 8px" }} onClick={handleUndoRefine} disabled={refining}>
                          Undo last
                        </button>
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: "0.8125rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", marginBottom: 8, lineHeight: 1.5 }}>
                    Tell the AI what to change. Examples: "Remove the Capital Projects line from Global Strategy Consultancy", "Make the summary punchier", "Add my IIM degree to Education", "Rewrite paragraph 2 to focus on AI work". The model will only edit what you ask.
                  </div>
                  <textarea
                    value={refineText}
                    onChange={e => setRefineText(e.target.value)}
                    placeholder="What should change?"
                    rows={3}
                    disabled={refining}
                    onKeyDown={e => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        handleRefine();
                      }
                    }}
                    style={{ width: "100%", padding: 10, background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.9375rem", resize: "vertical", borderRadius: 10 }}
                  />
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, flexWrap: "wrap", gap: 8 }}>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", color: "var(--text-tertiary)" }}>Cmd/Ctrl+Enter to send</span>
                    <button
                      className="btn btn-primary"
                      style={{ padding: "6px 14px", fontSize: "0.875rem" }}
                      onClick={handleRefine}
                      disabled={!refineText.trim() || refining}
                    >
                      {refining ? "Refining..." : "Apply edit"}
                    </button>
                  </div>
                  {refineError && (
                    <div style={{ marginTop: 8, color: "var(--error)", fontFamily: "var(--font-mono)", fontSize: "0.8125rem" }}>{refineError}</div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Saved Resume */}
          {savedResume && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                <div className="label">Saved resume</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button className="btn" style={{ fontSize: "0.8125rem", padding: "3px 10px" }} onClick={() => { navigator.clipboard.writeText(savedResume); }}>Copy</button>
                  <button className="btn" style={{ fontSize: "0.8125rem", padding: "3px 10px" }} onClick={() => {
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
                  }}>
                    {editingResume ? "Save edits" : "Edit"}
                  </button>
                  {editingResume && (
                    <button className="btn" style={{ fontSize: "0.8125rem", padding: "3px 10px", borderColor: "var(--error)", color: "var(--error)" }} onClick={() => setEditingResume(false)}>Cancel</button>
                  )}
                  <button className="btn" style={{ fontSize: "0.8125rem", padding: "3px 10px", borderColor: "var(--accent)", color: "var(--accent)" }} onClick={() => {
                    const content = editingResume ? resumeEditText : savedResume;
                    setAiOutput({ action: "resume", content });
                  }}>Export PDF</button>
                  {resumeSaved && <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", color: "var(--success)", alignSelf: "center" }}>Saved</span>}
                </div>
              </div>
              {editingResume ? (
                <textarea
                  value={resumeEditText}
                  onChange={e => setResumeEditText(e.target.value)}
                  rows={30}
                  style={{ width: "100%", padding: 10, background: "var(--bg-primary)", border: "1px solid var(--accent)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.875rem", resize: "vertical", lineHeight: 1.6 }}
                />
              ) : (
                <pre style={{ whiteSpace: "pre-wrap", fontFamily: "var(--font-mono)", fontSize: "0.875rem", color: "var(--text-secondary)", lineHeight: 1.7, margin: 0, maxHeight: 500, overflowY: "auto" }}>
                  {savedResume}
                </pre>
              )}
            </div>
          )}

          {/* Notes */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div className="label">Notes</div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {saved && <span style={{ color: "var(--success)", fontSize: "0.875rem", fontFamily: "var(--font-mono)" }}>Saved</span>}
                <button className="btn" style={{ fontSize: "0.8125rem", padding: "4px 8px" }} onClick={() => setEditingNote(!editingNote)}>
                  {editingNote ? "Cancel" : "Edit"}
                </button>
              </div>
            </div>
            {editingNote ? (
              <div>
                <textarea
                  value={noteText}
                  onChange={e => setNoteText(e.target.value)}
                  rows={6}
                  style={{ width: "100%", padding: 8, background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "1rem", resize: "vertical" }}
                />
                <button className="btn btn-primary" style={{ marginTop: 8, padding: "8px 16px" }} onClick={handleSaveNote}>Save notes</button>
              </div>
            ) : (
              <p style={{ color: app.notes ? "var(--text-secondary)" : "var(--text-tertiary)", fontSize: "1rem", fontFamily: "var(--font-mono)", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                {app.notes || "No notes yet. Click EDIT to add."}
              </p>
            )}
          </div>

          {/* Skill Gap Panel */}
          {skillGap && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div className="label">Skill gap analysis</div>
                <button className="btn" style={{ fontSize: "0.8125rem", padding: "4px 10px" }} onClick={() => setSkillGap(null)}>Close</button>
              </div>

              {/* Readiness bar */}
              <div style={{ marginBottom: 20 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span className="label" style={{ fontSize: "0.8125rem" }}>Role readiness</span>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "1rem", color: skillGap.overallReadiness >= 75 ? "var(--success)" : skillGap.overallReadiness >= 50 ? "var(--accent)" : "var(--error)" }}>
                    {skillGap.overallReadiness}%
                  </span>
                </div>
                <div style={{ height: 4, background: "var(--border)", borderRadius: 10 }}>
                  <div style={{ height: "100%", borderRadius: 10, width: `${skillGap.overallReadiness}%`, background: skillGap.overallReadiness >= 75 ? "var(--success)" : skillGap.overallReadiness >= 50 ? "var(--accent)" : "var(--error)", transition: "width 0.5s ease" }} />
                </div>
                <p style={{ marginTop: 8, fontSize: "0.9375rem", color: "var(--text-secondary)", fontFamily: "var(--font-mono)" }}>{skillGap.headline}</p>
              </div>

              {skillGap.strongMatches.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div className="label" style={{ fontSize: "0.8125rem", color: "var(--success)", marginBottom: 8 }}>Strong matches ({skillGap.strongMatches.length})</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {skillGap.strongMatches.map((m, i) => (
                      <div key={i} style={{ display: "flex", gap: 8, fontSize: "0.9375rem" }}>
                        <span style={{ color: "var(--success)", flexShrink: 0 }}>✓</span>
                        <div>
                          <span style={{ color: "var(--text-primary)", fontWeight: 500 }}>{m.skill}</span>
                          <span style={{ color: "var(--text-tertiary)" }}>: {m.evidence}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {skillGap.partialMatches.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div className="label" style={{ fontSize: "0.8125rem", color: "var(--accent)", marginBottom: 8 }}>Partial matches ({skillGap.partialMatches.length})</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {skillGap.partialMatches.map((m, i) => (
                      <div key={i} style={{ borderLeft: "2px solid var(--accent)", paddingLeft: 10, fontSize: "0.9375rem" }}>
                        <div style={{ color: "var(--text-primary)", fontWeight: 500 }}>{m.skill}</div>
                        <div style={{ color: "var(--text-tertiary)", fontSize: "0.875rem" }}>Gap: {m.gap}</div>
                        <div style={{ color: "var(--text-secondary)", fontSize: "0.875rem" }}>Fix: {m.suggestion}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {skillGap.missingSkills.length > 0 && (
                <div>
                  <div className="label" style={{ fontSize: "0.8125rem", color: "var(--error)", marginBottom: 8 }}>Gaps to address ({skillGap.missingSkills.length})</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {skillGap.missingSkills.map((m, i) => (
                      <div key={i} style={{ borderLeft: `2px solid ${m.priority === "high" ? "var(--error)" : m.priority === "medium" ? "var(--accent)" : "var(--border)"}`, paddingLeft: 10, fontSize: "0.9375rem" }}>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <span style={{ color: "var(--text-primary)", fontWeight: 500 }}>{m.skill}</span>
                          <span className="label" style={{ fontSize: "0.8125rem", color: m.priority === "high" ? "var(--error)" : "var(--text-tertiary)" }}>{m.priority}</span>
                        </div>
                        <div style={{ color: "var(--text-secondary)", fontSize: "0.875rem", marginTop: 2 }}>{m.suggestion}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* JD extract */}
          {app.jdParsed && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                <div className="label">AI-extracted JD insights</div>
                {app.jdParsed.yearsExperienceRequired && (
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.875rem", color: "var(--accent)", border: "1px solid var(--accent)", padding: "2px 8px", borderRadius: 10 }}>
                    {app.jdParsed.yearsExperienceRequired}+ Yrs required
                  </div>
                )}
              </div>

              {/* ATS Keywords cloud */}
              {app.jdParsed.keywords?.length > 0 && (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <div className="label" style={{ fontSize: "0.8125rem", color: "var(--accent)" }}>ATS keywords: use these exact phrases in your resume</div>
                    <button
                      className="btn"
                      style={{ fontSize: "0.8125rem", padding: "2px 8px" }}
                      onClick={() => navigator.clipboard.writeText(app.jdParsed!.keywords.join(", "))}
                    >Copy all</button>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {app.jdParsed.keywords.map((kw: string, i: number) => (
                      <span
                        key={i}
                        onClick={() => navigator.clipboard.writeText(kw)}
                        style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", padding: "3px 8px", background: "color-mix(in srgb, var(--accent) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)", borderRadius: 10, color: "var(--text-primary)", cursor: "pointer", userSelect: "none" }}
                        title="Click to copy"
                      >{kw}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* Technical skills */}
              {app.jdParsed.technicalSkills?.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div className="label" style={{ fontSize: "0.8125rem", marginBottom: 8 }}>Technical skills required</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {app.jdParsed.technicalSkills.map((s: string, i: number) => (
                      <span key={i} style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", padding: "3px 8px", background: "var(--bg-primary)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--text-secondary)" }}>{s}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* Soft skills */}
              {app.jdParsed.softSkills?.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div className="label" style={{ fontSize: "0.8125rem", marginBottom: 8 }}>Soft skills / behaviours</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {app.jdParsed.softSkills.map((s: string, i: number) => (
                      <span key={i} style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", padding: "3px 8px", background: "var(--bg-primary)", border: "1px solid var(--border-light)", borderRadius: 10, color: "var(--text-tertiary)" }}>{s}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* Key requirements */}
              {app.jdParsed.keyRequirements?.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div className="label" style={{ fontSize: "0.8125rem", marginBottom: 8 }}>Key requirements</div>
                  <ul style={{ margin: 0, paddingLeft: 20, fontSize: "0.9375rem", color: "var(--text-secondary)", lineHeight: 1.8 }}>
                    {app.jdParsed.keyRequirements.map((r: string, i: number) => (
                      <li key={i} style={{ paddingLeft: 4 }}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Red flags */}
              {app.jdParsed.redFlags?.length > 0 && (
                <div style={{ padding: "10px 14px", background: "color-mix(in srgb, var(--error) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--error) 20%, transparent)", borderRadius: "var(--radius)" }}>
                  <div className="label" style={{ fontSize: "0.8125rem", color: "var(--error)", marginBottom: 6 }}>Red flags</div>
                  <ul style={{ margin: 0, paddingLeft: 20, fontSize: "0.9375rem", color: "var(--error)", lineHeight: 1.6, opacity: 0.85 }}>
                    {app.jdParsed.redFlags.map((r: string, i: number) => <li key={i}>{r}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Interview Log */}
          {(app.interviews ?? []).length > 0 && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
              <div className="label" style={{ marginBottom: 16 }}>Interviews ({app.interviews.length})</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {app.interviews.map((iv, i) => {
                  const outcomeColor = iv.outcome === "passed" ? "var(--success)" : iv.outcome === "rejected" ? "var(--error)" : iv.outcome === "cancelled" ? "var(--text-tertiary)" : "var(--accent)";
                  return (
                    <div key={iv.id ?? i} style={{ borderLeft: "2px solid var(--border)", paddingLeft: 12 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4, flexWrap: "wrap" }}>
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.875rem", fontWeight: 500, color: "var(--text-primary)" }}>
                          {iv.round?.replace(/_/g, " ")}
                        </span>
                        {iv.format && <span className="label" style={{ fontSize: "0.8125rem", borderRadius: 10, padding: "1px 5px", background: "var(--bg-primary)" }}>{iv.format}</span>}
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", color: outcomeColor, marginLeft: "auto" }}>{iv.outcome ?? "pending"}</span>
                      </div>
                      {iv.scheduledAt && <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.875rem", color: "var(--text-tertiary)" }}>{iv.scheduledAt}</div>}
                      {iv.contact && <div style={{ fontSize: "0.875rem", color: "var(--text-secondary)" }}>with {iv.contact}{iv.interviewerTitle ? ` · ${iv.interviewerTitle}` : ""}</div>}
                      {iv.notes && <div style={{ fontSize: "0.875rem", color: "var(--text-secondary)", marginTop: 4 }}>{iv.notes}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Form Q&A */}
          <FormQASection
            jdRaw={app.jdRaw}
            companyName={app.company}
            roleTitle={app.role}
            savedAnswers={app.formAnswers}
            onSave={qa => { updateApplication(app.id, { formAnswers: qa }); setApp(prev => prev ? { ...prev, formAnswers: qa } : prev); }}
          />

          {/* Timeline */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24 }}>
            <div className="label" style={{ marginBottom: 16 }}>Timeline</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 12 }}>
                <span className="mono" style={{ color: "var(--text-tertiary)", minWidth: 90, fontSize: "0.875rem" }}>{app.capturedAt}</span>
                <span className="mono" style={{ color: "var(--status-sourced)", fontSize: "0.875rem" }}>Sourced</span>
                <span style={{ color: "var(--text-secondary)", fontSize: "0.875rem" }}>
                  {app.sourceUrl ? `from ${app.sourceUrl}` : "JD ingested"}
                </span>
              </div>
              {(app.interviews ?? []).map((iv, i) => (
                <div key={iv.id ?? i} style={{ display: "flex", gap: 12 }}>
                  <span className="mono" style={{ color: "var(--text-tertiary)", minWidth: 90, fontSize: "0.875rem" }}>{iv.scheduledAt ?? iv.createdAt?.split("T")[0]}</span>
                  <span className="mono" style={{ color: "var(--status-interview)", fontSize: "0.875rem" }}>Interview</span>
                  <span style={{ color: "var(--text-secondary)", fontSize: "0.875rem" }}>{iv.round?.replace(/_/g, " ")}{iv.contact ? ` with ${iv.contact}` : ""}</span>
                </div>
              ))}
              {app.status !== "sourced" && (
                <div style={{ display: "flex", gap: 12 }}>
                  <span className="mono" style={{ color: "var(--text-tertiary)", minWidth: 90, fontSize: "0.875rem" }}>{app.updatedAt?.split("T")[0] ?? app.capturedAt}</span>
                  <span className="mono" style={{ color: `var(--status-${app.status})`, fontSize: "0.875rem" }}>{app.status}</span>
                  <span style={{ color: "var(--text-secondary)", fontSize: "0.875rem" }}>Status updated</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right */}
        <div>
          {/* Metadata */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
            <div className="label" style={{ marginBottom: 16 }}>Metadata</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {([
                ["Status", app.status],
                ["Bucket", app.bucket],
                ["Seniority", app.seniority],
                ["Sector", app.sector],
                ["Remote", app.remote ? "Yes" : "No"],
                ["Captured", app.capturedAt],
                ["Days in pipeline", `${app.days ?? 0}`],
              ] as [string, string][]).map(([label, value]) => (
                <div key={label}>
                  <div className="label" style={{ fontSize: "0.8125rem", marginBottom: 2 }}>{label}</div>
                  <div className="mono" style={{ fontSize: "0.9375rem" }}>{value || "Not set"}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Contacts */}
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
            <div className="label" style={{ marginBottom: 12 }}>Contacts</div>
            {(app.contacts ?? []).length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {app.contacts.map((c, i) => (
                  <div key={i} className="mono" style={{ fontSize: "0.9375rem", color: "var(--text-secondary)" }}>{typeof c === "string" ? c : JSON.stringify(c)}</div>
                ))}
              </div>
            ) : (
              <p className="label" style={{ color: "var(--text-tertiary)" }}>No contacts yet</p>
            )}
          </div>

          {/* Source URL */}
          {app.sourceUrl && (
            <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24 }}>
              <div className="label" style={{ marginBottom: 8 }}>Source</div>
              <a href={app.sourceUrl.startsWith("http") ? app.sourceUrl : `https://${app.sourceUrl}`}
                target="_blank" rel="noopener noreferrer"
                style={{ color: "var(--accent)", fontSize: "0.9375rem", fontFamily: "var(--font-mono)", wordBreak: "break-all" }}>
                {app.sourceUrl}
              </a>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

export default function ApplicationPage() {
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <Header />
      <Suspense fallback={<div style={{ padding: 48, textAlign: "center", fontFamily: "var(--font-mono)", color: "var(--text-tertiary)" }}>Loading...</div>}>
        <ApplicationDetail />
      </Suspense>
      <Footer />
    </div>
  );
}
