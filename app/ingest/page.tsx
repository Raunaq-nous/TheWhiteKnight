"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Header, Footer, Hold, Say } from "../components";
import { saveApplication, generateSlug, generateId, TargetBucket } from "../../lib/store";
import { scoreJobWithAI } from "../../lib/scoring";
import { getProfile } from "../../lib/profile";
import { getModelSettings } from "../../lib/model-settings";
import { getIntegrationSettings } from "../../lib/integration-settings";

const MOCK_BUCKETS: TargetBucket[] = [
  {
    id: "ai-product",
    name: "AI Product",
    description: "Senior AI/ML product roles",
    titlesMatch: ["ai product manager", "agentic", "ml product", "ai product"],
    titlesExclude: ["junior", "intern"],
    sectorsPreferred: ["saas", "fintech", "ai-frontier-tech"],
    geographies: ["India", "UAE", "Remote"],
    keywordsRequired: ["ai", "ml", "llm", "agentic", "product"],
    keywordsBoost: ["agentic workflow", "rag", "multi-agent"],
    targetCompanies: ["Anthropic", "talabat", "OpenAI"],
    seniority: ["senior", "lead", "principal"],
    weight: 0.3
  },
  {
    id: "mbb-strategy",
    name: "MBB Strategy",
    description: "Top-tier consulting",
    titlesMatch: ["engagement manager", "project leader"],
    titlesExclude: ["associate"],
    sectorsPreferred: ["energy", "financial services"],
    geographies: ["India", "UAE", "Saudi Arabia", "UK"],
    keywordsRequired: ["strategy", "consulting"],
    keywordsBoost: ["due diligence", "financial modeling"],
    targetCompanies: ["BCG", "McKinsey"],
    seniority: ["senior", "principal"],
    weight: 0.3
  }
];

async function extractTextFromImage(base64: string, mimeType: string): Promise<string> {
  const response = await fetch("/api/extract-jd", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base64, mimeType }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || `Vision extraction failed: ${response.status}`);
  }
  const { text } = await response.json();
  return text;
}

async function extractTextFromPdf(base64: string): Promise<string> {
  const response = await fetch("/api/extract-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base64 }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || `PDF extraction failed: ${response.status}`);
  }
  const { text } = await response.json();
  return text;
}

async function parseJDFields(text: string, providerSettings?: any) {
  const response = await fetch("/api/parse-jd", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, providerSettings }),
  });
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

async function fetchUrlContent(url: string, exaApiKey?: string): Promise<string> {
  const response = await fetch("/api/fetch-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, exaApiKey }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || `URL fetch failed: ${response.status}`);
  }
  const { text } = await response.json();
  return text;
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => resolve(e.target?.result as string ?? "");
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsText(file);
  });
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      const result = e.target?.result as string ?? "";
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

const PDF_TYPE = "application/pdf";
const WORD_TYPES = [
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
const TEXT_TYPES = ["text/plain", "text/markdown"];

export default function IngestPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLElement>(null);

  const [jdText, setJdText] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [location, setLocation] = useState("");
  const [seniority, setSeniority] = useState("senior");
  const [sector, setSector] = useState("");
  const [remote, setRemote] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");

  const [scoreResult, setScoreResult] = useState<any>(null);
  // The button is at the foot of the form, so bring the answer to the person.
  useEffect(() => { if (scoreResult) resultRef.current?.scrollIntoView({ block: "start" }); }, [scoreResult]);
  const [isScoring, setIsScoring] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [extractedFileName, setExtractedFileName] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [extractedFiles, setExtractedFiles] = useState<string[]>([]);
  const [autoPopulated, setAutoPopulated] = useState(false);

  const appendJD = (chunk: string) => {
    setJdText(prev => {
      const base = prev.trim();
      return base ? base + "\n\n" + chunk : chunk;
    });
  };

  const autoPopulateFields = async (text: string) => {
    setIsParsing(true);
    try {
      const modelSettings = getModelSettings();
      const providerSettings = modelSettings?.provider ? { provider: modelSettings.provider, model: modelSettings.model, apiKey: modelSettings.apiKey } : undefined;
      const fields = await parseJDFields(text, providerSettings);
      if (fields) {
        if (fields.company) setCompany(fields.company);
        if (fields.role) setRole(fields.role);
        if (fields.location) setLocation(fields.location);
        if (fields.sector) setSector(fields.sector);
        if (fields.seniority) setSeniority(fields.seniority);
        if (typeof fields.remote === "boolean") setRemote(fields.remote);
        if (fields.sourceUrl) setSourceUrl(prev => prev || fields.sourceUrl);
        setAutoPopulated(true);
        setTimeout(() => setAutoPopulated(false), 4000);
      }
    } catch {
      // Auto-populate is best-effort; don't show errors
    } finally {
      setIsParsing(false);
    }
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setErrorMsg("");

    const isPdf = (f: File) => f.type === PDF_TYPE || f.name.toLowerCase().endsWith(".pdf");
    const isWord = (f: File) => WORD_TYPES.includes(f.type) || f.name.toLowerCase().endsWith(".docx") || f.name.toLowerCase().endsWith(".doc");
    const isImage = (f: File) => f.type.startsWith("image/");
    const isText = (f: File) => TEXT_TYPES.includes(f.type) || f.name.endsWith(".txt") || f.name.endsWith(".md");

    const valid = files.filter(f => isPdf(f) || isWord(f) || isImage(f) || isText(f));
    if (valid.length === 0) {
      setErrorMsg("Unsupported file type. Accepted: PDF, Word (.docx), images (PNG/JPG/WEBP), and .txt files.");
      return;
    }

    const allExtracted: string[] = [];
    setIsExtracting(true);

    try {
      // Text files
      for (const f of valid.filter(isText)) {
        setExtractedFileName(`Reading ${f.name}...`);
        try {
          const t = await readFileAsText(f);
          appendJD(`--- ${f.name} ---\n\n${t}`);
          allExtracted.push(t);
          setExtractedFiles(prev => [...prev, f.name]);
        } catch (e: any) {
          setErrorMsg(`Failed to read ${f.name}: ${e.message}`);
        }
      }

      // PDF files
      for (const f of valid.filter(isPdf)) {
        setExtractedFileName(`Extracting PDF: ${f.name}...`);
        try {
          const base64 = await readFileAsBase64(f);
          const t = await extractTextFromPdf(base64);
          appendJD(`--- ${f.name} ---\n\n${t}`);
          allExtracted.push(t);
          setExtractedFiles(prev => [...prev, f.name]);
        } catch (e: any) {
          setErrorMsg(e.message || `Failed to extract ${f.name}`);
        }
      }

      // Word files - read as text (works for .docx sometimes, gracefully degrades)
      for (const f of valid.filter(isWord)) {
        setExtractedFileName(`Reading ${f.name}...`);
        try {
          const t = await readFileAsText(f);
          if (t.trim()) {
            appendJD(`--- ${f.name} ---\n\n${t}`);
            allExtracted.push(t);
            setExtractedFiles(prev => [...prev, f.name]);
          } else {
            setErrorMsg(`${f.name}: Word documents may not extract well. Try saving as PDF or copying the text.`);
          }
        } catch (e: any) {
          setErrorMsg(`Failed to read ${f.name}: ${e.message}`);
        }
      }

      // Image files
      const imageFiles = valid.filter(isImage);
      for (let i = 0; i < imageFiles.length; i++) {
        const f = imageFiles[i];
        setExtractedFileName(`Extracting image ${i + 1} of ${imageFiles.length}: ${f.name}...`);
        try {
          const base64 = await readFileAsBase64(f);
          const t = await extractTextFromImage(base64, f.type || "image/jpeg");
          appendJD(t);
          allExtracted.push(t);
          setExtractedFiles(prev => [...prev, f.name]);
        } catch (e: any) {
          setErrorMsg(e.message || `Image extraction failed for ${f.name}`);
        }
      }

      setExtractedFileName("");

      // Auto-populate fields from combined extracted text
      if (allExtracted.length > 0) {
        const combined = allExtracted.join("\n\n");
        await autoPopulateFields(combined);
      }
    } finally {
      setIsExtracting(false);
    }
  };

  const handleFetchUrl = async () => {
    if (!sourceUrl.trim()) return;
    setIsFetchingUrl(true);
    setErrorMsg("");
    try {
      const integrationSettings = getIntegrationSettings();
      const text = await fetchUrlContent(sourceUrl.trim(), integrationSettings.exaApiKey);
      setJdText(text);
      await autoPopulateFields(text);
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to fetch URL.");
    } finally {
      setIsFetchingUrl(false);
    }
  };

  const clearExtracted = () => {
    setJdText("");
    setExtractedFiles([]);
    setExtractedFileName("");
    setCompany("");
    setRole("");
    setLocation("");
    setSector("");
    setRemote(false);
    setAutoPopulated(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    handleFiles(Array.from(e.dataTransfer.files));
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  };

  const handleScore = async () => {
    setIsScoring(true);
    setErrorMsg("");
    try {
      const profile = getProfile();
      if (!profile) throw new Error("Set up your profile first, so there is something to compare the job with.");
      const bucketsForScoring = MOCK_BUCKETS.map(b => ({ id: b.id, name: b.name, description: b.description }));
      const result = await scoreJobWithAI(jdText, company, role, location, seniority, sector, remote, bucketsForScoring, profile);
      setScoreResult(result);
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to score job.");
    } finally {
      setIsScoring(false);
    }
  };

  const handleSave = () => {
    if (!scoreResult) return;

    const newApp = {
      id: generateId(),
      slug: generateSlug(company, role),
      company,
      role,
      location,
      remote,
      status: "sourced" as const,
      score: scoreResult.totalScore,
      bucket: scoreResult.bucket,
      bucketName: scoreResult.bucketName,
      sector,
      seniority,
      sourceUrl,
      capturedAt: new Date().toISOString().split("T")[0],
      jdRaw: jdText,
      jdParsed: scoreResult.parsed,
      afScore: {
        archetype: scoreResult.archetype,
        scores: scoreResult.scores,
        global: scoreResult.global,
        recommendation: scoreResult.recommendation,
        legitimacy: scoreResult.legitimacy,
      },
      nextAction: scoreResult.recommendation === "apply_immediately" ? "Apply now" :
                  scoreResult.recommendation === "apply" ? "Tailor and apply" :
                  scoreResult.recommendation === "review_manually" ? "Review JD, decide" : "Likely skip",
      contacts: [],
      interviews: [],
      reminders: [],
      resumeVersions: [],
      notes: "",
      emailEvents: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    saveApplication(newApp);
    router.push("/jobs/");
  };

  const busyExtracting = isExtracting || isParsing || isFetchingUrl;
  const isLinkedInUrl = /linkedin\.com/i.test(sourceUrl);

  const parts = [
    { key: "cv_match", label: "Your experience", old: "CV match" },
    { key: "north_star", label: "Where you want to go", old: "North star" },
    { key: "comp", label: "Pay", old: "Compensation" },
    { key: "culture", label: "How they work", old: "Culture" },
    { key: "red_flags", label: "Warning signs", old: "Red flags, 5 means none" },
  ];
  const evidence: string[] = scoreResult?.scores?.cv_match?.evidence ?? [];
  const gaps: string[] = scoreResult?.scores?.cv_match?.gaps ?? [];
  const legit = scoreResult?.legitimacy;

  return (
    <>
      <Header />
      <main className="page">
        <div className="cols">
          <section className="panel pad stack">
            {errorMsg && (
              <div className="say bad line apart" role="alert">
                <span className="grow">{errorMsg}</span>
                {errorMsg.includes("Settings") && <Link href="/settings/" className="btn small">Go to settings</Link>}
              </div>
            )}

            <div className="field">
              <label htmlFor="url"><b>Paste the link</b></label>
              <div className="line">
                <input id="url" className="grow" type="text" value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} placeholder="https://" />
                <button className="btn main" onClick={handleFetchUrl} disabled={!sourceUrl.trim() || busyExtracting}>{isFetchingUrl ? "Fetching..." : "Read the posting"}</button>
              </div>
              <p className="fine">
                A LinkedIn job, a company page, any posting. The fields below fill themselves in.
                {isLinkedInUrl && " This is a LinkedIn link: add an Exa.ai key in Settings for best results."}
              </p>
            </div>

            <div className="field">
              <div className="line apart">
                <label htmlFor="jd"><b>Or bring the text, a file or a photo</b></label>
                <div className="line">
                  <button className="btn small" onClick={() => cameraInputRef.current?.click()} disabled={busyExtracting}>Take a photo</button>
                  <button className="btn small" onClick={() => fileInputRef.current?.click()} disabled={busyExtracting}>Choose files</button>
                  {(extractedFiles.length > 0 || jdText) && <button className="btn small bad" onClick={clearExtracted} disabled={busyExtracting}>Clear</button>}
                </div>
                <input ref={fileInputRef} type="file" accept=".txt,.md,.pdf,.doc,.docx,image/*" multiple onChange={handleFileInput} hidden />
                <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" multiple onChange={handleFileInput} hidden />
              </div>
              {(extractedFiles.length > 0 || (isExtracting && extractedFileName) || isParsing) && (
                <div className="well" role="status">
                  {extractedFiles.length > 0 && <p>Captured ({extractedFiles.length}): {extractedFiles.join(", ")}</p>}
                  {isExtracting && extractedFileName && <p>{extractedFileName}</p>}
                  {isParsing && <p>Filling in the fields...</p>}
                </div>
              )}
              <textarea id="jd" className={dragOver ? "over" : undefined} value={jdText} onChange={e => setJdText(e.target.value)} rows={10}
                onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={handleDrop}
                placeholder="Paste the job description here, or drop a PDF, a picture or a text file on this box." />
              <p className="fine">PDF, Word (.docx), .txt, .md, PNG, JPG and WEBP all work.</p>
            </div>

            <div className="two">
              {autoPopulated && <p className="say good span" role="status">Fields filled in from the posting. Check them and correct what is wrong.</p>}
              <label className="field"><span>Company</span><input type="text" value={company} onChange={e => setCompany(e.target.value)} placeholder="e.g. Anthropic" /></label>
              <label className="field"><span>Role title</span><input type="text" value={role} onChange={e => setRole(e.target.value)} placeholder="e.g. AI Product Manager" /></label>
              <label className="field"><span>Location</span><input type="text" value={location} onChange={e => setLocation(e.target.value)} placeholder="e.g. San Francisco" /></label>
              <label className="field"><span>Sector</span><input type="text" value={sector} onChange={e => setSector(e.target.value)} placeholder="e.g. fintech" /></label>
              <label className="check"><input type="checkbox" checked={remote} onChange={e => setRemote(e.target.checked)} />This job is remote</label>
            </div>

            <div className="line">
              <button className="btn main big grow" onClick={handleScore} disabled={!company || !role || !jdText || isScoring || busyExtracting}>{isScoring ? "Reading and scoring..." : "How well do I fit?"}</button>
              <Link href="/jobs/" className="btn big">Cancel</Link>
            </div>
            {(!company || !role || !jdText) && <p className="fine">It needs a company, a role and the job description to start.</p>}
          </section>

          {scoreResult ? (
            <section ref={resultRef} className="panel pad on stack" style={{ scrollMarginTop: 90 }} aria-live="polite">
              <div>
                <p className={`num ${scoreResult.global >= 4 ? "is-good" : scoreResult.global >= 3.5 ? "is-mid" : "is-bad"}`}>{scoreResult.global?.toFixed(1)}<small> out of 5</small></p>
                <h2 style={{ marginTop: 14 }}>{scoreResult.recommendationLabel}</h2>
                <p>Kind of job (archetype): {scoreResult.archetype?.primary}{scoreResult.archetype?.secondary && ` + ${scoreResult.archetype.secondary}`}</p>
              </div>
              <button className="btn main big" onClick={handleSave}>Put it on the <Say climb="wall" chess="board" /></button>
              <div>
                {parts.map(({ key, label, old }, i) => {
                  const block = scoreResult.scores?.[key];
                  if (!block) return null;
                  return (
                    <div key={key} className="grip">
                      <Hold paint={block.score >= 4 ? "mint" : block.score >= 3 ? "yellow" : "stone"} shape={i + 1} className={block.score < 3 ? "none" : ""} />
                      <div><h3>{label}</h3><small>{old}</small></div>
                      <b className={block.score >= 4 ? "is-good" : block.score >= 3 ? "is-mid" : "is-bad"}>{block.score}/5</b>
                      <p className="span">{block.reasoning}</p>
                    </div>
                  );
                })}
              </div>
              {evidence.length > 0 && <div className="stack tight"><h3>Evidence of match</h3><ul className="dots">{evidence.slice(0, 5).map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
              {gaps.length > 0 && <div className="stack tight"><h3>Gaps</h3><ul className="dots">{gaps.slice(0, 5).map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
              {legit && (
                <div className="well stack tight">
                  <h3>Is the posting real?</h3>
                  <p className={legit.tier === "high_confidence" ? "is-good" : legit.tier === "suspicious" ? "is-bad" : "is-mid"}>{legit.tier?.replace(/_/g, " ")}</p>
                  {legit.signals?.length > 0 && <ul className="dots">{legit.signals.slice(0, 5).map((s: any, i: number) => <li key={i}><b className={s.weight === "positive" ? "is-good" : s.weight === "concerning" ? "is-bad" : ""}>{s.signal}:</b> {s.finding}</li>)}</ul>}
                </div>
              )}
            </section>
          ) : (
            <aside className="panel pad">
              <h2>What it will tell you</h2>
              <ul style={{ marginTop: 12 }}>
                {parts.map(({ key, label }, i) => <li key={key} className="grip"><Hold paint={["yellow", "blue", "mint", "pink", "chalk"][i]} shape={i + 1} /><h3>{label}</h3></li>)}
              </ul>
              <p className="fine" style={{ marginTop: 14 }}>Each one gets a mark out of 5 and a reason, and it checks whether the posting looks real. The job goes on the <Say climb="wall" chess="board" /> only when you say so.</p>
            </aside>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
