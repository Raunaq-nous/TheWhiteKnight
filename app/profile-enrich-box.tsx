"use client";

import { useState } from "react";
import { getProfile } from "../lib/profile";
import { extractProfileData } from "../lib/profile-enrichment";
import { diffExtractionAgainstProfile, missingSectionWarnings, MergeDiffItem } from "../lib/profile-merge";
import { ProfileMergeReview } from "./profile-merge-review";

/** Feature 1: paste freeform text (old CV, website content, a brain-dump) -> extract -> review -> merge. */
export function ProfileEnrichBox() {
  const [text, setText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState<MergeDiffItem[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  // C7: the person's latest resume. Everything it says is extracted as
  // written; code lists what the profile lacks and where the two disagree.
  // Only items the person approves are written.
  const handleResumeFile = async (file: File) => {
    const profile = getProfile();
    if (!profile) { setError("No profile found."); return; }
    setImporting(true);
    setError("");
    setItems(null);
    setWarnings([]);
    try {
      let resumeText = "";
      if (/\.(txt|md)$/i.test(file.name) || file.type.startsWith("text/")) {
        resumeText = await file.text();
      } else {
        const base64 = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = e => res(((e.target?.result as string) ?? "").split(",")[1] ?? "");
          r.onerror = () => rej(new Error("Could not read the file."));
          r.readAsDataURL(file);
        });
        const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        const resp = await fetch(isPdf ? "/api/extract-pdf" : "/api/extract-resume", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(isPdf ? { base64 } : { base64, mimeType: file.type }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || "Could not read the resume.");
        resumeText = data.text ?? "";
      }
      if (resumeText.trim().length < 30) throw new Error("The resume had too little readable text.");
      const extracted = await extractProfileData(resumeText.trim(), profile, undefined, "resume_import");
      const diff = diffExtractionAgainstProfile(extracted, profile, { conflicts: true });
      setItems(diff);
      // Sections the resume would still leave out (no profile data, and nothing in this import fills them).
      const fills = new Set(diff.filter(d => d.action === "add").map(d => d.entityType));
      setWarnings(missingSectionWarnings(profile).filter(w =>
        !(w.startsWith("INDEPENDENT BUILDS") && fills.has("project")) && !(w.startsWith("SECTOR EXPERIENCE") && fills.has("sector")),
      ));
      if (diff.length === 0) setError("Your profile already has everything in this resume, and nothing conflicts.");
    } catch (e: any) {
      setError(e.message || "Import failed.");
    } finally {
      setImporting(false);
    }
  };

  const handleExtract = async () => {
    const profile = getProfile();
    if (!profile) { setError("No profile found."); return; }
    if (text.trim().length < 30) { setError("Paste a bit more text — at least a few sentences."); return; }
    setExtracting(true);
    setError("");
    setItems(null);
    try {
      const extracted = await extractProfileData(text.trim(), profile);
      const diff = diffExtractionAgainstProfile(extracted, profile);
      setItems(diff);
      if (diff.length === 0) setError("Nothing new found — everything in this text already looks like it's on your profile.");
    } catch (e: any) {
      setError(e.message || "Extraction failed.");
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
      <div className="label" style={{ marginBottom: 8 }}>IMPORT YOUR LATEST RESUME</div>
      <div style={{ fontSize: "0.75rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", marginBottom: 8, lineHeight: 1.5 }}>
        Upload your latest resume (PDF, text or a photo). You get a list of what your profile lacks and what conflicts with it (titles, dates, locations, company names). Approve or reject each item; only approved items are saved, and existing wording is never overwritten without your approval.
      </div>
      <input type="file" accept=".pdf,.txt,.md,image/*" disabled={importing || extracting}
        onChange={e => { const f = e.target.files?.[0]; if (f) handleResumeFile(f); e.target.value = ""; }} />
      {importing && <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", color: "var(--accent)", marginTop: 6 }}>Reading the resume...</div>}
      {warnings.length > 0 && (
        <div style={{ marginTop: 8, fontFamily: "var(--font-mono)", fontSize: "0.6875rem", color: "var(--accent)", lineHeight: 1.5 }}>
          {warnings.map(w => <div key={w}>{w}</div>)}
        </div>
      )}
      <div className="label" style={{ margin: "16px 0 8px" }}>ENRICH FROM TEXT</div>
      <div style={{ fontSize: "0.75rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", marginBottom: 12, lineHeight: 1.5 }}>
        Paste an old CV, your website copy, or a brain-dump. We'll extract experience, projects, skills, publications, and certifications, and show you a diff to accept or reject item by item — nothing is added automatically.
      </div>
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="Paste freeform text here..."
        rows={6}
        disabled={extracting}
        style={{ width: "100%", padding: 10, background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.8125rem", resize: "vertical", borderRadius: 4 }}
      />
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
        <button className="btn btn-primary" style={{ padding: "6px 14px", fontSize: "0.75rem" }} onClick={handleExtract} disabled={extracting || !text.trim()}>
          {extracting ? "EXTRACTING..." : "EXTRACT"}
        </button>
      </div>
      {error && (
        <div style={{ marginTop: 8, color: "var(--error)", fontFamily: "var(--font-mono)", fontSize: "0.6875rem" }}>{error}</div>
      )}
      {items && items.length > 0 && (
        <ProfileMergeReview items={items} offerPortfolioPush onDone={() => { setItems(null); setText(""); setWarnings([]); }} />
      )}
    </div>
  );
}
