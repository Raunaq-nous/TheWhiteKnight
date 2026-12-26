"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Header, Footer, StatusPill, Hold, STAGE, STATUSES, Status, Thing, shapeOf, Say } from "../components";
import { getApplication, updateApplication, deleteApplication, Application, Interview, generateId } from "../../lib/store";
import { getProfile } from "../../lib/profile";
import { NLUpdateResult } from "../../lib/prompts";
import { getModelSettings } from "../../lib/model-settings";
import { appContext, recordFeedback, resumeBulletDiff } from "../../lib/feedback";
import { generateTailoredResume, refineResume, generateCoverLetter, generateExecutiveSummary, generateProblemSolverPitch, generateSkillGap, generateHMOutreach, generateLinkedInDM, generateCEOColdEmail, refineGeneration, GenerationAction, SkillGapResult } from "../../lib/generate";
import { changeWaitingDraft, queueDM, queueOutreach, queueCEOEmail, scheduleFollowUp, waitingDraftSent } from "../../lib/notifications";
import { noteSent } from "../../lib/results-client";
import { splitPrivate } from "../../lib/draft-flags";
import { withAddress } from "../../lib/people-set";
import { noResearch, solverDraft } from "../../lib/outreach-client";
import { ProblemSolverPanel } from "../problem-solver";
import { ContactsPanel } from "../contacts-panel";
import { fetchOutreachBrief } from "../../lib/outreach-client";
import { briefIsCurrent } from "../../lib/outreach-brief";
import { FormQASection } from "../form-qa-section";
import { KitPanel } from "../kit-panel";
import { ProfileEnrichmentBanner, ProfileSuggestion } from "../profile-enrichment-banner";
import { ResumeContent } from "../../lib/resume-schema";
import { resumeContentToMarkdown, restructureContent } from "../../lib/resume-structure";
import { ResumeArchetype, RESUME_ARCHETYPE_LABELS, resolveConfiguredMaxPages, resolveTargetArchetypeKey } from "../../lib/resume-archetype";
import { ResumeExportView } from "../resume-document";
import { extractProfileData } from "../../lib/profile-enrichment";
import { diffExtractionAgainstProfile, MergeDiffItem } from "../../lib/profile-merge";
import { ProfileMergeReview } from "../profile-merge-review";
import { BlockedDraftBox } from "../blocked-draft-box";
import { YearsClaimBox } from "../years-claim-box";
import { ResumeGapFillBox } from "../resume-gap-fill-box";
import { ResumeBuilder } from "../resume-builder";
import { EditBox } from "../edit-box";
import { MessageBox } from "../message-box";
import { ResumeAuditResult } from "../../lib/schemas";
import { showToast } from "../../lib/toast";
import { EvaluationPanel } from "../evaluation-panel";
import { CAREER_TRACKS } from "../../lib/career-tracks";
import { rulesAnnotation } from "../../lib/skill-demand";
import type { ArtifactEvaluation } from "../../lib/evaluation";
import { findDriftedBullets, replacementCandidates } from "../../lib/resume-bullet-drift";
import { TrackBadge } from "../track-badge";
import { trackLabel } from "../../lib/track-fit";
type Tab = "do" | "fit" | "posting" | "form" | "log";

/** The things it can write, in plain words. The label is the name of the finished thing. */
const PAPERS: { action: GenerationAction; name: string; about: string }[] = [
  { action: "cover-letter", name: "Cover letter", about: "Why you, why them." },
  { action: "executive-summary", name: "Executive summary", about: "You for this role, in a few lines." },
  { action: "problem-solver", name: "Founder pitch", about: "One specific problem they have, researched, and how you would go at it." },
];
const NOTES: { action: GenerationAction; name: string; about: string }[] = [
  { action: "outreach-hm", name: "Email to the hiring manager", about: "Goes to your inbox as a draft." },
  { action: "linkedin-dm", name: "LinkedIn DM", about: "Short. Goes to your inbox as a draft." },
  { action: "ceo-cold-email", name: "CEO cold email", about: "Goes to your inbox as a draft." },
];
const NAMES: Partial<Record<GenerationAction, string>> = Object.fromEntries([...PAPERS, ...NOTES, { action: "referral-dm", name: "Referral DM", about: "" }].map(x => [x.action, x.name]));

const MESSAGE: Partial<Record<GenerationAction, "email" | "linkedin" | "referral" | "ceo">> = { "outreach-hm": "email", "linkedin-dm": "linkedin", "referral-dm": "referral", "ceo-cold-email": "ceo", "problem-solver": "ceo" };

/** Who a message goes to: the people already found for this job. */
const personFor = (app: Application | null, action?: GenerationAction) => { const p = app?.peopleSet; return p ? ((action === "ceo-cold-email" || action === "problem-solver" ? p.founders?.[0] : action === "referral-dm" ? p.referrals[0] : p.hiringManager) ?? undefined) : undefined; };

const targetOf = (app: Application, action: GenerationAction) => { const p = personFor(app, action); return p ? { name: p.name, title: p.title, company: p.company, linkedinUrl: p.linkedinUrl, location: p.location, role: action === "ceo-cold-email" ? "ceo" as const : "hiring_manager" as const } : undefined; };

const inboxPerson = (app: Application, action: GenerationAction) => { const p = personFor(app, action); return p && { name: p.name, email: p.email, linkedinUrl: p.linkedinUrl }; };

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

  const [tab, setTab] = useState<Tab>(searchParams.get("tab") === "form" ? "form" : "do");
  const [justSent, setJustSent] = useState(searchParams.get("sent") === "1");
  const [app, setApp] = useState<Application | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [editingNextAction, setEditingNextAction] = useState(false);
  const [nextActionText, setNextActionText] = useState("");
  const [saved, setSaved] = useState(false);
  const [generating, setGenerating] = useState<GenerationAction | null>(null);
  const [aiOutput, setAiOutput] = useState<{ action: GenerationAction; content: string; evaluation?: ArtifactEvaluation | null; toCheck?: string[]; notes?: string } | null>(null);
  const [skillGap, setSkillGap] = useState<SkillGapResult | null>(null);
  const [genError, setGenError] = useState("");
  const [copied, setCopied] = useState(false);
  // The buttons are far below on a phone: a message must come into view, or pressing one seems to do nothing.
  useEffect(() => { if (genError) document.getElementById("gen-error")?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [genError]);
  const [showContacts, setShowContacts] = useState(false);
  const [nlText, setNlText] = useState("");
  const [nlLoading, setNlLoading] = useState(false);
  const [nlParsed, setNlParsed] = useState<NLUpdateResult | null>(null);
  const [nlError, setNlError] = useState("");
  const [nlApplied, setNlApplied] = useState(false);
  const [versionHistory, setVersionHistory] = useState<{ action: GenerationAction; content: string; instruction?: string }[]>([]);
  const [loadingApp, setLoadingApp] = useState(true);
  const [savedResume, setSavedResume] = useState<string | null>(null);
  const [editingResume, setEditingResume] = useState(false);
  const [resumeEditText, setResumeEditText] = useState("");
  const [resumeSaved, setResumeSaved] = useState(false);
  const [resumeContent, setResumeContent] = useState<ResumeContent | null>(null);
  const [resumeArchetypeChoice, setResumeArchetypeChoice] = useState<ResumeArchetype | "auto">("auto");
  const [resumeArchetypeUsed, setResumeArchetypeUsed] = useState<ResumeArchetype | null>(null);
  const [resumeGenerating, setResumeGenerating] = useState(false);
  const [olderResumes, setOlderResumes] = useState<{ data: ResumeContent; archetype: ResumeArchetype }[]>([]);
  const [resumeGenError, setResumeGenError] = useState("");
  useEffect(() => { if (resumeGenError) document.getElementById("resume-error")?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [resumeGenError]);
  const [showResumeExport, setShowResumeExport] = useState(false);
  const [showResumeBuilder, setShowResumeBuilder] = useState(false);
  const [resumeRefining, setResumeRefining] = useState(false);
  const [resumeEditEnrichItems, setResumeEditEnrichItems] = useState<MergeDiffItem[] | null>(null);
  const [checkingResumeEditEnrichment, setCheckingResumeEditEnrichment] = useState(false);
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
      if (found.resumeArchetype) {
        setResumeArchetypeChoice(found.resumeArchetype);
        setResumeArchetypeUsed(found.resumeArchetype);
      }
      if (found.resumeContent) {
        // Any saved resume, one from an earlier layout included, is shown in
        // the one structure (lib/resume-structure.ts) from the profile.
        const prof = getProfile();
        setResumeContent(prof ? restructureContent(found.resumeContent, { profile: prof }) : found.resumeContent);
      }
    }
    setLoadingApp(false);
  }, [slug]);

  if (loadingApp) return <main className="page">Loading...</main>;
  if (!app) {
    return (
      <main className="page slim">
        <div className="wallpaper empty">
          <Thing name="glasses" />
          <div className="stack tight">
            <h2>{slug ? "Application not found" : "No application selected"}</h2>
            {slug && <p>Looking for: {slug}</p>}
            <p>It may have been deleted, or belong to another account.</p>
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

  // Resume generation produces structured content (ResumeContent), not a
  // markdown string, so it's kept out of the generic handleGenerate/aiOutput
  // flow below and given its own handler + render surface (ResumeExportView).
  const persistResumeContent = async (data: ResumeContent, archetype: ResumeArchetype, audit?: ResumeAuditResult | null, atsReadable?: boolean | null, evaluation?: ArtifactEvaluation | null): Promise<boolean> => {
    if (!app) return false;
    const md = resumeContentToMarkdown(data);
    // Only touch resumeAudit when a fresh one was actually produced (the
    // interactive builder path) — leave whatever's already stored alone for
    // callers (refine, plain generate) that don't score every edit.
    const auditChange: Partial<Application> = audit ? { resumeAudit: { ...audit, scoredAt: new Date().toISOString(), atsReadable: atsReadable ?? true } } : {};
    // A fresh evaluator verdict is stored with the application.
    if (evaluation) auditChange.evaluations = { ...(app.evaluations ?? {}), resume: evaluation };
    setResumeContent(data);
    setResumeArchetypeUsed(archetype);
    setSavedResume(md);
    // New content invalidates the last export's measured page count.
    const ok = await updateApplication(app.id, { resumeContent: data, resumeArchetype: archetype, resumeMarkdown: md, resumeExport: null, ...auditChange });
    if (ok) {
      setApp(prev => prev ? { ...prev, resumeContent: data, resumeArchetype: archetype, resumeMarkdown: md, resumeExport: null, ...auditChange } : prev);
    } else {
      showToast("Resume updated here, but saving it to the application failed. Reloading may lose this change.", "error");
    }
    return ok;
  };

  const handleGenerateResume = async () => {
    const profile = getProfile();
    if (!profile) { setResumeGenError("No profile found. Set up your profile first."); return; }
    if (!app) return;
    setResumeGenerating(true);
    setResumeGenError("");
    try {
      // A manually set career track carries its resume archetype.
      const override = resumeArchetypeChoice === "auto" ? (app.track?.method === "manual" ? app.track.archetype : undefined) : resumeArchetypeChoice;
      const { data, archetype, jdWarning, confidentialityGate, evaluation } = await generateTailoredResume(profile, app, override);
      await persistResumeContent(data, archetype, null, null, evaluation ?? null);
      if (evaluation?.verdict === "FAIL") showToast("The independent review failed this resume. See its findings in the resume panel.", "error");
      // Thin JD: generation still ran, but say so rather than paper over it.
      if (jdWarning) showToast(jdWarning, "error");
      if (confidentialityGate && !confidentialityGate.ok) {
        showToast(`Confidentiality gate: blocked term(s) ${confidentialityGate.blockedTerms.join(", ")}. Export will be rejected until they are removed from the profile.`, "error");
      }
      setShowResumeExport(true);
    } catch (e: any) {
      setResumeGenError(e.message || "Resume generation failed.");
    } finally {
      setResumeGenerating(false);
    }
  };

  const toPerson = personFor(app, aiOutput?.action);
  const changeResume = async (instruction: string) => {
    if (!resumeContent || !app) throw new Error("There is no resume to change yet.");
    const profile = getProfile();
    if (!profile) throw new Error("Set up your profile first.");
    setResumeRefining(true);
    try {
      // A manually set career track carries its resume archetype.
      const override = resumeArchetypeChoice === "auto" ? (app.track?.method === "manual" ? app.track.archetype : undefined) : resumeArchetypeChoice;
      const { data, archetype } = await refineResume(profile, app, resumeContent, instruction, override);
      recordFeedback({ kind: "draft_edit", artifact: "resume", instruction, ...resumeBulletDiff(resumeContent, data), ...appContext(app), archetype });
      const before = { data: resumeContent, archetype: resumeArchetypeUsed ?? archetype };
      await persistResumeContent(data, archetype);
      setOlderResumes(o => [...o, before].slice(-10));
      return JSON.stringify(data) === JSON.stringify(before.data) ? "Nothing changed. It only uses what is in your profile: add the fact there first, or say it another way." : undefined;
    } finally {
      setResumeRefining(false);
    }
  };
  const undoResume = () => { const b = olderResumes[olderResumes.length - 1]; if (!b) return; setOlderResumes(olderResumes.slice(0, -1)); void persistResumeContent(b.data, b.archetype); };
  const RESUME_IDEAS = ["Show more AI work", "Tighter bullets", "More about leading people", "Less about my first job"];

  // Feature 3: when a manually-edited resume contains a detail not already
  // on the profile, detect it and offer to save it back (preview + accept/
  // reject) — editing a resume enriches the source profile.
  const handleSaveResumeEdit = async () => {
    if (!app) return;
    const beforeText = savedResume ?? "";
    const afterText = resumeEditText;
    updateApplication(app.id, { resumeMarkdown: afterText });
    setSavedResume(afterText);
    setApp(prev => prev ? { ...prev, resumeMarkdown: afterText } : prev);
    setEditingResume(false);
    setResumeSaved(true);
    setTimeout(() => setResumeSaved(false), 2000);

    if (afterText.trim() === beforeText.trim() || afterText.trim().length < 30) return;
    const profile = getProfile();
    if (!profile) return;
    setCheckingResumeEditEnrichment(true);
    try {
      const extracted = await extractProfileData(afterText, profile, beforeText);
      const diff = diffExtractionAgainstProfile(extracted, profile);
      if (diff.length > 0) setResumeEditEnrichItems(diff);
    } catch {
      // Non-critical — the resume edit itself already saved successfully.
    } finally {
      setCheckingResumeEditEnrichment(false);
    }
  };

  const handleGenerate = async (action: GenerationAction) => {
    if (action === "resume") { handleGenerateResume(); return; }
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
    try {
      if (action === "skill-gap") {
        const result = await generateSkillGap(profile, app);
        setSkillGap(result);
        setAiOutput(null);
      } else {
        let content = "";
        let evaluation: ArtifactEvaluation | null = null;
        // Pitches and messages rest on a researched problem. When none is good enough, say so instead of writing something generic.
        const withBrief = async (): Promise<Application> => {
          if (briefIsCurrent(app.outreachBrief)) return app;
          setResearchingPitch(true);
          try {
            const outreachBrief = await fetchOutreachBrief(app);
            setApp(prev => prev ? { ...prev, outreachBrief } : prev);
            updateApplication(app.id, { outreachBrief });
            if (!outreachBrief.angles.length) throw new Error(`Nothing worth sending was found at ${app.company}, so nothing was written. ${outreachBrief.notes[0] ?? ""} Open Contacts to see what was considered, or write the problem yourself there.`);
            return { ...app, outreachBrief };
          } finally { setResearchingPitch(false); }
        };
        let toCheck: string[] = [];
        // No web research on this account: the message is built on the problem the posting itself shows.
        const own = async (channel: "email" | "linkedin", as: "hiring" | "founder") => { const p = personFor(app, action), m = await solverDraft(app, channel, p && { name: p.name, title: p.title }, as); setApp(prev => (prev ? { ...prev, solver: m.solver } : prev)); ({ text: content, toCheck } = m); };
        const researched = async (): Promise<Application | null> => { try { return await withBrief(); } catch (e) { if (noResearch(e)) return null; throw e; } };
        if (action === "cover-letter") ({ content, evaluation } = await generateCoverLetter(profile, app));
        else if (action === "executive-summary") content = await generateExecutiveSummary(profile, app);
        else if (action === "problem-solver") {
          const ready = await researched();
          if (ready) content = await generateProblemSolverPitch(profile, ready); else await own("email", "founder");
        }
        else if (action === "outreach-hm") {
          const ready = await researched();
          if (ready) { const m = await generateHMOutreach(profile, ready, targetOf(app, action)); ({ content, evaluation } = m); toCheck = m.toCheck ?? []; } else await own("email", "hiring");
          queueOutreach(app.slug, app.company, app.role, content, inboxPerson(app, action), toCheck);
        } else if (action === "linkedin-dm") {
          const ready = await researched();
          if (ready) { const m = await generateLinkedInDM(profile, ready, targetOf(app, action)); ({ content, evaluation } = m); toCheck = m.toCheck ?? []; } else await own("linkedin", "hiring");
          queueDM(app.slug, app.company, app.role, content, inboxPerson(app, action), toCheck);
        } else if (action === "ceo-cold-email") {
          const ready = await researched();
          if (ready) { const m = await generateCEOColdEmail(profile, ready, targetOf(app, action)); ({ content, evaluation } = m); toCheck = m.toCheck ?? []; } else await own("email", "founder");
          queueCEOEmail(app.slug, app.company, app.role, content, inboxPerson(app, action), toCheck);
        }
        setSkillGap(null);
        // The founder pitch comes with notes for its author: they are shown apart and can never be sent.
        const { message, notes } = MESSAGE[action] ? splitPrivate(content) : { message: content, notes: "" };
        setAiOutput({ action, content: message, evaluation, toCheck, notes });
        // It appears above the buttons: on a phone nobody would see it otherwise.
        setTimeout(() => document.getElementById("made")?.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
        // Store the evaluator's verdict and findings with the application.
        if (evaluation) {
          const evaluations = { ...(app.evaluations ?? {}), [action]: evaluation };
          setApp(prev => prev ? { ...prev, evaluations } : prev);
          updateApplication(app.id, { evaluations });
        }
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

  const changeOutput = async (instruction: string) => {
    if (!aiOutput || !app) return;
    const profile = getProfile();
    if (!profile) throw new Error("Set up your profile first.");
    const newContent = await refineGeneration(aiOutput.action, profile, app, aiOutput.content, instruction);
    setVersionHistory(prev => [...prev, { action: aiOutput.action, content: aiOutput.content, instruction }]);
    recordFeedback({ kind: "draft_edit", artifact: aiOutput.action, instruction, ...appContext(app) });
    setAiOutput({ action: aiOutput.action, content: newContent });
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
  <button onclick="window.print()">SAVE AS PDF</button>
  <button onclick="window.close()">CLOSE</button>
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

  // BULLET ID DRIFT (backlog item 5): a saved resume's bullets are tagged
  // with a content-hash id derived from the profile bullet's TEXT at
  // generation time. If that bullet was since edited (or removed), the id
  // no longer resolves — the resume still shows the old text (nothing is
  // silently dropped), but it's now out of sync with the profile. Surface
  // this as a visible warning rather than carry on as if nothing changed.
  const currentProfileForDrift = resumeContent ? getProfile() : null;
  const driftedBullets = resumeContent && currentProfileForDrift
    ? findDriftedBullets(resumeContent, currentProfileForDrift)
    : [];

  const level = STATUSES.indexOf(app.status);
  const no = app.status === "rejected";
  const url = app.sourceUrl ? link(app.sourceUrl) : "";
  const waiting = (action: GenerationAction, name: string) => generating !== action ? name : action === "problem-solver" && researchingPitch ? "Researching..." : "Writing...";
  const jd = app.jdParsed;
  const talks = app.interviews ?? [];

  return (
    <>
    <main>
      <section className="route">
        <div className="route-in">
          <div className="stack">
            <p><Link href="/jobs/">Back to the <Say climb="wall" chess="board" /></Link></p>
            <h1>{app.role}</h1>
            <p style={{ fontSize: 20 }}>{app.company}, {app.location}{app.remote ? ", remote" : ""}</p>
            <div className="line"><StatusPill status={app.status} days={app.days ?? 0} /><span className="tag">{app.bucketName || app.bucket}</span><TrackBadge track={app.track} /></div>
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

        {justSent && (app.status === "sourced" || app.status === "reviewed") && (
          <section className="panel pad on line apart" style={{ marginBottom: 26 }} role="status">
            <div><h2>Did you send it?</h2><p>Only say yes once {app.company} showed you a thank-you page.</p></div>
            <div className="line"><button className="btn main" onClick={() => { handleStatusChange("applied"); setJustSent(false); }}>Yes, I applied</button><button className="btn" onClick={() => setJustSent(false)}>Not yet</button></div>
          </section>
        )}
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
                          {/tailor|resume|cv/i.test(app.nextAction) && <button className="btn main" onClick={handleGenerateResume} disabled={resumeGenerating}>{resumeGenerating ? "Writing..." : "Tailor the resume"}</button>}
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

                <section className="panel pad stack" id="resume">
                  <div className="line apart">
                    <div><h2>{resumeContent ? "Your resume for this job" : "Make the resume"}</h2><p className="fine" style={{ marginTop: 8 }}>Written from your facts, in the words of this job. You read it before anyone else does.</p></div>
                    <div className="line">
                      {resumeContent && <button className="btn main" onClick={() => setShowResumeExport(true)}>Read it and download</button>}
                      <button className={`btn${resumeContent ? "" : " main"}`} onClick={handleGenerateResume} disabled={resumeGenerating}>{resumeGenerating ? "Writing..." : resumeContent ? "Write it again" : "Tailor my resume"}</button>
                      <button className="btn" onClick={() => setShowResumeBuilder(true)}>Build it step by step</button>
                    </div>
                  </div>
                  {resumeGenError && <p className="say bad" role="alert" id="resume-error">{resumeGenError} {resumeGenError.includes("profile") && <Link href="/profile/">Set up your profile</Link>}</p>}
                  {resumeContent && (
                    <>
                      {driftedBullets.length > 0 && currentProfileForDrift && (
                        <div className="say bad stack tight">
                          <h3>{driftedBullets.length} line{driftedBullets.length === 1 ? "" : "s"} no longer match your profile</h3>
                          <p>You changed or removed the fact behind {driftedBullets.length === 1 ? "it" : "them"} after this resume was written. Nothing was changed for you: choose a current line, or write the resume again.</p>
                          {driftedBullets.map((d, i) => {
                            const candidates = d.company ? replacementCandidates(currentProfileForDrift, d.company) : [];
                            return (
                              <div key={`${d.sourceBulletId}-${i}`} className="well stack tight">
                                <small>{d.company ? `${d.company}, ` : ""}{d.location}</small><p>{d.text}</p>
                                {candidates.length > 0 ? (
                            <select
                              aria-label="Choose the line to use instead"
                              defaultValue=""
                              onChange={e => {
                                const chosen = candidates.find(c => c.id === e.target.value);
                                if (!chosen || !resumeContent) return;
                                const next: ResumeContent = {
                                  ...resumeContent,
                                  experience: resumeContent.experience.map(entry =>
                                    entry.company !== d.company ? entry : {
                                      ...entry,
                                      bullets: entry.bullets.map(b =>
                                        b.sourceBulletId === d.sourceBulletId
                                          ? { sourceBulletId: chosen.id, text: chosen.text, priority: b.priority }
                                          : b,
                                      ),
                                    },
                                  ),
                                };
                                persistResumeContent(next, resumeArchetypeUsed ?? "general");
                              }}
                            >
                              <option value="" disabled>Use this line instead...</option>
                              {candidates.map(c => (
                                <option key={c.id} value={c.id}>{c.text.length > 80 ? `${c.text.slice(0, 80)}…` : c.text}</option>
                              ))}
                            </select>
                                ) : <p className="fine">There is no current line to use instead{d.company ? ` under ${d.company}` : ""}. Write the resume again.</p>}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {resumeContent.summary && <p>{resumeContent.summary}</p>}
                      <p className="fine">{resumeContent.experience.length} job{resumeContent.experience.length === 1 ? "" : "s"}, {resumeContent.experience.reduce((n, e) => n + e.bullets.length, 0)} lines, {resumeContent.skills.length} skill groups{resumeContent.certifications?.length ? `, ${resumeContent.certifications.length} certifications` : ""}</p>
                      <EvaluationPanel evaluation={app.evaluations?.resume} compact />
                      <EditBox change={changeResume} undo={olderResumes.length ? undoResume : undefined} ideas={RESUME_IDEAS} />
                      <div className="stack tight">
                        <div className="line">
                          <button className="btn" onClick={() => { navigator.clipboard.writeText(resumeContentToMarkdown(resumeContent)); }}>Copy as text</button>
                          <button className="btn" onClick={() => {
                    const md = resumeContentToMarkdown(resumeContent);
                    const filename = `${app.company.toLowerCase().replace(/\s+/g, "-")}-${app.role.toLowerCase().replace(/\s+/g, "-")}-resume.md`;
                    const blob = new Blob([md], { type: "text/markdown" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url; a.download = filename;
                    document.body.appendChild(a); a.click(); document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                          }}>Download as text</button></div>
                      </div>
              <ResumeGapFillBox
                app={app}
                resumeContent={resumeContent}
                onResumeContentChange={next => {
                  // A bullet I added by hand from the gap analysis is an edit to the draft.
                  recordFeedback({ kind: "draft_edit", artifact: "resume", ...resumeBulletDiff(resumeContent, next), ...appContext(app), archetype: resumeArchetypeUsed ?? undefined });
                  return persistResumeContent(next, resumeArchetypeUsed ?? "general");
                }}
              />
                    </>
                  )}
                  <details><summary>How it is written</summary>
                    <div className="stack tight" style={{ marginTop: 14 }}>
                      <div className="two">
                        {!getProfile()?.stage && <label className="field"><span>Kind of work</span>
                          <select data-testid="track-override" value={app.track?.method === "manual" ? app.track.id : "auto"} onChange={e => {
                            const t = CAREER_TRACKS.find(x => x.id === e.target.value);
                            // Manual override; "auto" re-classifies by rules.
                            const track = t ? { id: t.id, archetype: t.resumeArchetype, confidence: 1, method: "manual" as const } : rulesAnnotation(app).track;
                            setApp(prev => (prev ? { ...prev, track } : prev));
                            updateApplication(app.id, { track });
                          }}>
                            <option value="auto">{app.track && app.track.method !== "manual" ? `${trackLabel(app.track)} (our guess)` : "Decide for me"}</option>
                            {CAREER_TRACKS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                          </select></label>}
                        <label className="field"><span>Kind of resume</span>
                          <select value={resumeArchetypeChoice} onChange={e => setResumeArchetypeChoice(e.target.value as ResumeArchetype | "auto")} disabled={resumeGenerating}>
                            <option value="auto">Decide for me</option>
                            {(Object.keys(RESUME_ARCHETYPE_LABELS) as ResumeArchetype[]).map(k => <option key={k} value={k}>{RESUME_ARCHETYPE_LABELS[k]}</option>)}
                          </select></label>
                      </div>
                      <YearsClaimBox app={app} archetypeChoice={resumeArchetypeChoice === "auto" ? undefined : resumeArchetypeChoice} onChanged={changes => setApp(prev => (prev ? { ...prev, ...changes } : prev))} />
                      <ResolvedResumeSettings app={app} archetype={resumeArchetypeUsed} />
                      {resumeContent?.subFocus && <p className="fine">Aimed at: {resumeContent.subFocus}</p>}
                      {!!resumeContent?.targetPriorities?.length && <p className="fine">What it put first: {resumeContent.targetPriorities.join("; ")}</p>}
                    </div>
                  </details>
                </section>

                <BlockedDraftBox app={app} onChanged={changes => setApp(prev => (prev ? { ...prev, ...changes } : prev))} />

                {genError && (
                  <div className="say bad line apart" role="alert" id="gen-error">
                    <span>{genError}</span>
                    {genError.includes("Your work page") && <Link href="/portfolio/" className="btn small">Connect your work</Link>}
                    {genError.includes("Settings") && <Link href="/settings/" className="btn small">Settings</Link>}
                    {genError.includes("profile") && <Link href="/profile/" className="btn small">Set up profile</Link>}
                  </div>
                )}

                {aiOutput && (
                  <section className="panel pad on stack" id="made" style={{ scrollMarginTop: 84 }} aria-live="polite">
                    <div className="line apart">
                      <h2>{NAMES[aiOutput.action]}</h2>
                      <div className="line">
                        <button className="btn small" onClick={handleCopy}>{copied ? "Copied!" : "Copy"}</button>
                        <button className="btn small" onClick={handleDownloadMd}>Download text (.md)</button>
                        <button className="btn small main" onClick={handleExportPdf}>Export PDF</button>
                        <button className="btn small" onClick={() => setAiOutput(null)}>Close</button>
                      </div>
                    </div>
                    <EvaluationPanel evaluation={aiOutput.evaluation} />
                    {aiOutput.content?.trim() ? (MESSAGE[aiOutput.action] ? (
                      <MessageBox kind={MESSAGE[aiOutput.action]!} draft={aiOutput.content} toCheck={aiOutput.toCheck} onTo={t => { if (app.peopleSet && toPerson) { const peopleSet = withAddress(app.peopleSet, toPerson.name, t); setApp({ ...app, peopleSet }); updateApplication(app.id, { peopleSet }); } }} to={toPerson?.email} name={toPerson?.name} linkedinUrl={toPerson?.linkedinUrl} appId={app.id} hasResume={!!resumeContent} subjectIdea={MESSAGE[aiOutput.action] === "ceo" ? `An idea for ${app.company}` : `${app.role} at ${app.company}`}
                        onChange={text => { changeWaitingDraft(app.slug, aiOutput.content, text); setAiOutput(o => (o ? { ...o, content: text } : o)); }}
                        onSent={final => { waitingDraftSent(app.slug, final, aiOutput.content); void noteSent(app.id, MESSAGE[aiOutput.action] === "ceo" ? "ceo" : MESSAGE[aiOutput.action] === "linkedin" ? "linkedin" : "email", toPerson?.name, toPerson?.title); scheduleFollowUp(app.slug, app.company, app.role, 5, { name: toPerson?.name }); }} />
                    ) : <pre className="paper" tabIndex={0}>{aiOutput.content}</pre>) : (
                      <div className="say bad stack tight">
                        <p>Nothing came back. Try again.</p>
                        <p><button className="btn main" onClick={() => handleGenerate(aiOutput.action)}>Regenerate</button></p>
                      </div>
                    )}
                    {aiOutput.notes && <details className="well"><summary>Notes for you, never sent</summary><pre style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{aiOutput.notes}</pre></details>}
                    {aiOutput.content?.trim() && !MESSAGE[aiOutput.action] && <EditBox change={changeOutput} undo={versionHistory.length ? handleUndoRefine : undefined} ideas={["Make it shorter", "Less formal", "Stronger first line", "More about my newest work"]} />}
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

                <ProblemSolverPanel app={app} onChange={solver => setApp(prev => (prev ? { ...prev, solver } : prev))} onPeople={peopleSet => setApp(prev => (prev ? { ...prev, peopleSet } : prev))} />

                {showContacts && (() => {
                  const profile = getProfile();
                  return profile ? <ContactsPanel app={app} profile={profile} onApp={changes => setApp(prev => (prev ? { ...prev, ...changes } : prev))} onClose={() => setShowContacts(false)} /> : null;
                })()}

                {!resumeContent && savedResume && (
                  <section className="panel pad stack">
                    <div className="line apart">
                      <h2>Saved resume</h2>
                      <div className="line">
                        {resumeSaved && <span className="is-good" role="status">Saved</span>}
                        <button className="btn small" onClick={() => { navigator.clipboard.writeText(savedResume); }}>Copy</button>
                        <button className="btn small" onClick={() => {
                          if (editingResume) {
                            handleSaveResumeEdit();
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
                    {checkingResumeEditEnrichment && <p className="fine">Checking your edits for facts your profile does not have yet...</p>}
                    {resumeEditEnrichItems && resumeEditEnrichItems.length > 0 && <ProfileMergeReview items={resumeEditEnrichItems} onDone={() => setResumeEditEnrichItems(null)} />}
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
                        <div><dt>Kind of job</dt><dd>{app.afScore.archetype?.primary}{app.afScore.archetype?.secondary && ` + ${app.afScore.archetype.secondary}`}</dd></div>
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

            {tab === "form" && <KitPanel app={app} />}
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
                  ["Kind of job", app.bucketName || app.bucket],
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
    {showResumeExport && resumeContent && (
      <ResumeExportView
        content={resumeContent}
        archetype={resumeArchetypeUsed}
        app={app}
        onClose={() => setShowResumeExport(false)}
        onChange={changeResume} onUndo={olderResumes.length ? undoResume : undefined} ideas={RESUME_IDEAS}
        onExported={({ content: exported, ...m }) => {
          const resumeExport = { ...m, archetype: resumeArchetypeUsed ?? null, exportedAt: new Date().toISOString() };
          // Persist the content that was actually exported together with its
          // measurement in ONE write, so the measurement is never cleared.
          const md = resumeContentToMarkdown(exported);
          setResumeContent(exported);
          setSavedResume(md);
          setApp(prev => prev ? { ...prev, resumeContent: exported, resumeMarkdown: md, resumeExport } : prev);
          updateApplication(app.id, { resumeContent: exported, resumeMarkdown: md, resumeExport });
        }}
      />
    )}
    {showResumeBuilder && app && (
      <ResumeBuilder
        app={app}
        onClose={() => setShowResumeBuilder(false)}
        onConfirm={async (data, archetype, audit, atsReadable, evaluation) => {
          await persistResumeContent(data, archetype, audit, atsReadable, evaluation);
          setShowResumeBuilder(false);
          setShowResumeExport(true);
        }}
      />
    )}
    </>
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

// The settings that actually drove this resume, shown next to the counter so
// a misclassification (wrong archetype, wrong page ceiling) is never silent.
function ResolvedResumeSettings({ app, archetype }: { app: Application; archetype: ResumeArchetype | null }) {
  if (!archetype) return null;
  const profile = getProfile();
  const maxPages = profile ? resolveConfiguredMaxPages(profile, app, archetype) : null;
  const exp = app.resumeExport;
  const stale = exp && (exp.archetype !== archetype || (exp.maxPages !== null && maxPages !== null && exp.maxPages !== maxPages));
  const item = (k: string, v: string, color?: string) => (
    <span style={{ whiteSpace: "nowrap" }}><span style={{ color: "var(--text-tertiary)" }}>{k} </span><span style={{ color: color ?? "var(--text-primary)" }}>{v}</span></span>
  );
  return (
    <p data-testid="resolved-resume-settings" style={{ margin: "6px 0 0", display: "flex", flexWrap: "wrap", gap: "4px 14px", fontSize: "0.9rem",  }}>
      {item("Kind of resume:", RESUME_ARCHETYPE_LABELS[archetype] ?? archetype.replace(/_/g, " "))}
      {maxPages !== null && item("At most", `${maxPages} page${maxPages === 1 ? "" : "s"}`)}
      {exp
        ? item(
            stale ? "Last file (older settings):" : "Last file:",
            `${exp.pageCount} page${exp.pageCount === 1 ? "" : "s"}${exp.pageCount === 2 && exp.pageTwoFillPercent !== null ? `, the second about ${exp.pageTwoFillPercent}% full` : ""}`,
            stale ? "var(--text-tertiary)" : maxPages !== null && exp.pageCount > maxPages ? "var(--error)" : exp.pageCount < (maxPages ?? 1) ? "var(--champagne)" : "var(--success)",
          )
        : item("Last file:", "none yet", "var(--text-tertiary)")}
    </p>
  );
}
