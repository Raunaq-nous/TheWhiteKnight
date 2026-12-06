"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ResumeContent } from "../lib/resume-schema";
import { buildResumePlan } from "../lib/resume-structure";
import { ResumeArchetype, RESUME_MAX_PAGES } from "../lib/resume-archetype";
import type { FormatGateViolation, OutcomeWarning } from "../lib/resume-format-gate";
import type { Application } from "../lib/store";
import { getProfile, saveProfile } from "../lib/profile";
import { rewriteBulletFromAnswer, replaceBulletInProfile } from "../lib/profile-enrichment";
import { showToast } from "../lib/toast";

// Targeted, named question for a bullet the format gate flagged as having
// no identifiable outcome — same "name the specific thing" convention as
// buildReactiveProbeQuestion (lib/resume-requirement-map.ts), never generic.
function buildOutcomeGapQuestion(w: OutcomeWarning): string {
  return `Your bullet under ${w.company} ("${w.text}") doesn't have an explicit outcome. What was the concrete result — a number, a decision it enabled, or what it produced?`;
}

// This preview is a visual approximation only — it no longer has any role
// in whether the exported document fits one page. The actual PDF is a
// direct LibreOffice conversion of the generated .docx (lib/resume-docx.ts,
// lib/server/resume-pdf-pipeline.ts), verified server-side by the PDF
// extraction gate (lib/resume-pdf-extract-gate.ts), which is what this
// on-screen render used to try to reproduce with browser font metrics.

function sortedBullets(bullets: ResumeContent["experience"][number]["bullets"]) {
  return [...bullets].sort((a, b) => a.priority - b.priority);
}

function hrefFor(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

type LinkKind = "linkedin" | "github" | "portfolio";

function linkKindFor(label: string): LinkKind {
  const l = label.toLowerCase();
  if (l.includes("linkedin")) return "linkedin";
  if (l.includes("github")) return "github";
  return "portfolio";
}

// Small inline SVG badges (built from plain shapes/text, not traced brand
// logo paths) — inline SVG survives browser print-to-PDF, unlike icon
// fonts or background images, which is why this isn't a font-icon library.
function LinkIcon({ kind }: { kind: LinkKind }) {
  const size = 12;
  if (kind === "linkedin") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" style={{ verticalAlign: "-1.5px", marginRight: 3 }}>
        <rect width="16" height="16" rx="3" fill="#0a58ca" />
        <text x="8" y="11.5" textAnchor="middle" fontSize="8" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fill="#fff">in</text>
      </svg>
    );
  }
  if (kind === "github") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" style={{ verticalAlign: "-1.5px", marginRight: 3 }}>
        <rect width="16" height="16" rx="3" fill="#24292e" />
        <text x="8" y="11.5" textAnchor="middle" fontSize="6.5" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fill="#fff">GH</text>
      </svg>
    );
  }
  // portfolio / website — simple globe built from primitives only.
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ verticalAlign: "-1.5px", marginRight: 3 }}>
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="#0a58ca" strokeWidth="1.2" />
      <ellipse cx="8" cy="8" rx="2.8" ry="6.5" fill="none" stroke="#0a58ca" strokeWidth="1" />
      <line x1="1.5" y1="8" x2="14.5" y2="8" stroke="#0a58ca" strokeWidth="1" />
    </svg>
  );
}

// Visual approximation only, always rendered at scale 1 — see the module
// header comment. contentRef is kept as an unused optional hook point, not
// load-bearing for anything.
function ResumePage({ content, scale, contentRef }: { content: ResumeContent; scale: number; contentRef?: React.Ref<HTMLDivElement> }) {
  // A visual approximation of the DOCX (the .docx is the source of truth):
  // the same plan, so the same sections, headings and order.
  const bodyPt = 9.5 * scale;
  const headingStyle: React.CSSProperties = {
    fontFamily: "Arial, Helvetica, sans-serif", fontSize: `${10.5 * scale}pt`, fontWeight: 700, letterSpacing: "0.04em",
    borderBottom: "1px solid #111", margin: `${10 * scale}px 0 ${4 * scale}px`, paddingBottom: 1,
  };
  const subLabelStyle: React.CSSProperties = {
    fontFamily: "Arial, Helvetica, sans-serif", fontSize: `${8 * scale}pt`, fontWeight: 700, letterSpacing: "0.06em",
    textTransform: "uppercase", color: "#666", margin: `${4 * scale}px 0 ${2 * scale}px`,
  };
  const pageStyle: React.CSSProperties = {
    fontFamily: "Calibri, Carlito, Arial, sans-serif", fontSize: `${bodyPt}pt`, lineHeight: 1.3, color: "#1a1a1a",
    width: "210mm", minHeight: "297mm", padding: "11mm 14mm", background: "#fff", boxSizing: "border-box",
  };
  const plan = buildResumePlan(content);
  return (
    <div ref={contentRef} className="resume-page" style={pageStyle} data-testid="resume-page">
      {plan.map((n, i) => {
        if (n.kind === "header") return (
          <div key={i} style={{ textAlign: "center", marginBottom: 8 * scale }}>
            <div style={{ fontSize: `${16 * scale}pt`, fontWeight: 700, letterSpacing: "0.04em" }}>{n.name.toUpperCase()}</div>
            <div style={{ fontSize: `${8.5 * scale}pt` }}>{n.contactLine}</div>
            {n.links.length > 0 && (
              <div style={{ fontSize: `${8.5 * scale}pt` }}>
                {n.links.map((l, j) => (
                  <span key={j}>
                    {j > 0 && "  |  "}
                    <a href={hrefFor(l.url)} target="_blank" rel="noreferrer" style={{ color: "#1155CC", fontWeight: l.emphasis ? 700 : 400 }}>{l.label}</a>
                  </span>
                ))}
              </div>
            )}
          </div>
        );
        if (n.kind === "heading") return <div key={i} style={headingStyle} data-testid="resume-heading">{n.text}</div>;
        if (n.kind === "paragraph") return <p key={i} style={{ margin: `0 0 ${4 * scale}px` }}>{n.text}</p>;
        if (n.kind === "roleLine") {
          const [first, ...rest] = n.left.split(" | ");
          return (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, borderTop: "1px dotted #999", paddingTop: 3 * scale, marginTop: 5 * scale }}>
              <span><strong>{first}</strong>{rest.length ? ` | ${rest.join(" | ")}` : ""}</span>
              <span style={{ color: "#555", whiteSpace: "nowrap" }}>{n.right}</span>
            </div>
          );
        }
        if (n.kind === "subLabel") return <div key={i} style={subLabelStyle}>{n.text}</div>;
        if (n.kind === "bullet") return (
          <div key={i} style={{ display: "flex", gap: 6, margin: `${1.5 * scale}px 0 0 ${8 * scale}px` }}>
            <span>•</span>
            <span>{n.boldPrefix && n.text.startsWith(n.boldPrefix) ? <><strong>{n.boldPrefix}</strong>{n.text.slice(n.boldPrefix.length)}</> : n.text}</span>
          </div>
        );
        return <div key={i} style={{ margin: `${1.5 * scale}px 0` }}>{n.label ? <><strong>{n.label}:</strong> {n.text}</> : n.text}</div>;
      })}
    </div>
  );
}

/**
 * On-screen preview + export trigger for the DOCX-first pipeline
 * (lib/resume-docx.ts, lib/server/resume-pdf-pipeline.ts). This component
 * used to BE the PDF (browser print-to-PDF via window.print(), with a
 * font-scale-stepping safety net to try to force one page). That approach
 * is gone: the .docx is the source of truth, the .pdf is a direct
 * LibreOffice conversion of it, and both are gated server-side (format
 * gate before generation, PDF-extraction gate after) — so there is nothing
 * left for this component to measure or fit. It only shows a visual
 * approximation and triggers the real export.
 */
export function ResumeExportView({
  content,
  archetype,
  app,
  onClose,
  onExported,
}: {
  content: ResumeContent;
  archetype?: ResumeArchetype | null;
  // Optional: needed only to resolve the page ceiling (MBB vs general
  // consulting, years-of-experience) via resolveMaxPages. Without it, the
  // export falls back to the archetype's own base maxPages server-side.
  app?: Application | null;
  onClose: () => void;
  // Called after a successful export with what the extraction gate measured.
  // `content` is what was actually exported (measure-and-fill may have added
  // or dropped bullets), so the caller can persist exactly that.
  onExported?: (m: { pageCount: number; pageTwoFillPercent: number | null; maxPages: number | null; content: ResumeContent }) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [exportState, setExportState] = useState<"idle" | "exporting" | "done" | "error">("idle");
  const [exportError, setExportError] = useState("");
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [pageTwoFillPercent, setPageTwoFillPercent] = useState<number | null>(null);
  const [warnings, setWarnings] = useState<FormatGateViolation[]>([]);
  const [fillWarning, setFillWarning] = useState<string | null>(null);
  const [outcomeWarnings, setOutcomeWarnings] = useState<OutcomeWarning[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [resolvedKeys, setResolvedKeys] = useState<Set<string>>(new Set());
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);

  useEffect(() => { setMounted(true); }, []);

  const handleExport = async () => {
    setExportState("exporting");
    setExportError("");
    try {
      const { exportResumeDocxAndPdf, downloadResumeExport } = await import("../lib/resume-export");
      const profile = getProfile();
      const maxPages = RESUME_MAX_PAGES;
      const result = await exportResumeDocxAndPdf(content, archetype, maxPages);
      const filename = (content.name || "resume").toLowerCase().replace(/\s+/g, "-");
      downloadResumeExport(result, filename);
      setPageCount(result.pageCount);
      setPageTwoFillPercent(result.pageTwoFillPercent);
      onExported?.({
        pageCount: result.pageCount,
        pageTwoFillPercent: result.pageTwoFillPercent ?? null,
        maxPages: result.maxPages ?? maxPages ?? null,
        content: result.resumeContent ?? content,
      });
      setWarnings(result.warnings);
      setFillWarning(result.fillWarning ?? null);
      setOutcomeWarnings(result.outcomeWarnings);
      setExportState("done");
    } catch (e: any) {
      setExportError(e.message || "Export failed.");
      setExportState("error");
    }
  };

  const warningKey = (w: OutcomeWarning) => `${w.company}::${w.bulletIndex}`;

  // Strengthens ONE flagged bullet with the user's supplied outcome and
  // writes it back into the CANONICAL PROFILE (lib/profile-enrichment.ts —
  // the same rewrite-in-place mechanism Feature 2's profile interview
  // uses), so every future resume for any JD benefits, not just this
  // already-exported document.
  const submitOutcomeAnswer = async (w: OutcomeWarning) => {
    const key = warningKey(w);
    const answer = answers[key]?.trim();
    if (!answer) return;
    const profile = getProfile();
    if (!profile) { showToast("No profile found.", "error"); return; }
    setSubmittingKey(key);
    try {
      const question = buildOutcomeGapQuestion(w);
      const { text: newText, category } = await rewriteBulletFromAnswer(profile, w.company, w.text, question, answer);
      if (!newText.trim()) { showToast("No usable outcome found in that answer.", "error"); return; }
      const nextProfile = replaceBulletInProfile(profile, "experience", w.company, w.text, newText, category);
      const ok = await saveProfile(nextProfile);
      if (!ok) { showToast("Rewrite failed to save to your profile.", "error"); return; }
      setResolvedKeys(prev => new Set(prev).add(key));
      showToast(`Updated in your profile: "${newText}"`, "ok");
    } catch (e: any) {
      showToast(e.message || "Couldn't process that answer.", "error");
    } finally {
      setSubmittingKey(null);
    }
  };

  if (!mounted) return null;

  return createPortal(
    <div className="resume-export-root" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#525659", overflow: "auto" }}>
      <div className="resume-export-toolbar" style={{
        position: "sticky", top: 0, zIndex: 2, display: "flex", justifyContent: "center", flexWrap: "wrap",
        gap: 10, padding: "10px 16px", background: "#2d2f31", boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
      }}>
        <button onClick={handleExport} className="btn btn-primary" style={{ fontSize: "0.75rem" }} disabled={exportState === "exporting"}>
          {exportState === "exporting" ? "GENERATING DOCX + PDF..." : "EXPORT DOCX + PDF"}
        </button>
        {exportState === "done" && pageCount !== null && (
          <span style={{ color: "#8fd19e", fontFamily: "var(--font-mono)", fontSize: "0.7rem", alignSelf: "center" }}>
            MEASURED: {pageCount} PAGE{pageCount === 1 ? "" : "S"}
            {pageCount === 2 && pageTwoFillPercent !== null && ` — PAGE 2 ~${pageTwoFillPercent}% FULL`}
          </span>
        )}
        {exportState === "done" && fillWarning && (
          <span data-testid="fill-warning" style={{ color: "#e8b339", fontFamily: "var(--font-mono)", fontSize: "0.7rem", alignSelf: "center", maxWidth: 520 }}>
            {fillWarning}
          </span>
        )}
        {exportState === "error" && (
          <span style={{ color: "#e08a8a", fontFamily: "var(--font-mono)", fontSize: "0.7rem", alignSelf: "center", maxWidth: 520, whiteSpace: "pre-wrap" }}>
            {exportError}
          </span>
        )}
        <button onClick={onClose} className="btn" style={{ fontSize: "0.75rem" }}>CLOSE</button>
      </div>

      {exportState === "done" && warnings.length > 0 && (
        <div style={{ maxWidth: 700, margin: "16px auto 0", background: "var(--surface, #2d2f31)", border: "1px solid var(--border, #444)", borderRadius: "var(--radius, 6px)", padding: 14 }}>
          <div className="label" style={{ color: "var(--accent, #e8b339)", marginBottom: 8, fontSize: "0.625rem" }}>
            EXPORTED WITH {warnings.length} WARNING{warnings.length === 1 ? "" : "S"} — DOCUMENT IS STILL YOURS TO SEND
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: outcomeWarnings.length > 0 ? 14 : 0 }}>
            {warnings.map((w, i) => (
              <div key={i} style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", color: "#ccc" }}>
                <span style={{ color: "#e8b339" }}>{w.location}:</span> {w.reason}
              </div>
            ))}
          </div>

          {outcomeWarnings.length > 0 && (
            <>
              <div className="label" style={{ color: "var(--accent, #e8b339)", marginBottom: 8, fontSize: "0.625rem" }}>
                THESE BULLETS COULD BE STRONGER — SUPPLY A REAL OUTCOME
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {outcomeWarnings.map(w => {
                  const key = warningKey(w);
                  const resolved = resolvedKeys.has(key);
                  return (
                    <div key={key} style={{ opacity: resolved ? 0.6 : 1 }}>
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", color: "#ccc", marginBottom: 6 }}>
                        {resolved ? "UPDATED IN YOUR PROFILE — " : ""}{buildOutcomeGapQuestion(w)}
                      </div>
                      {!resolved && (
                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            type="text"
                            value={answers[key] ?? ""}
                            onChange={e => setAnswers(prev => ({ ...prev, [key]: e.target.value }))}
                            placeholder="Your answer..."
                            style={{ flex: 1, padding: 8, background: "#1c1e1f", border: "1px solid #444", color: "#eee", fontFamily: "var(--font-mono)", fontSize: "0.8125rem", borderRadius: 4 }}
                          />
                          <button
                            className="btn btn-primary"
                            style={{ fontSize: "0.75rem", padding: "6px 12px" }}
                            disabled={submittingKey === key || !answers[key]?.trim()}
                            onClick={() => submitOutcomeAnswer(w)}
                          >
                            {submittingKey === key ? "SAVING..." : "SAVE TO PROFILE"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      <div className="resume-export-scroll" style={{ display: "flex", justifyContent: "center", padding: "24px 0 48px" }}>
        <div className="resume-page-frame" style={{ boxShadow: "0 0 12px rgba(0,0,0,0.4)" }}>
          <ResumePage content={content} scale={1} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
