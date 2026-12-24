"use client";

import { useState, useRef } from "react";
import { getProfile } from "../lib/profile";
import { getModelSettings } from "../lib/model-settings";
import { getIntegrationSettings } from "../lib/integration-settings";

type QA = { question: string; answer: string };

type Props = {
  jdRaw?: string;
  companyName?: string;
  roleTitle?: string;
  savedAnswers?: QA[];
  onSave?: (qa: QA[]) => void;
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => resolve((e.target?.result as string ?? "").split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

async function visionExtractQuestions(base64: string, mimeType: string): Promise<string> {
  const res = await fetch("/api/extract-jd", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      base64,
      mimeType,
      instruction: "Extract all the questions from this application form image. List each question on a new line, exactly as written. Output only the questions, no answers.",
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ?? "Screenshot extraction failed");
  }
  const { text } = await res.json();
  return text;
}

async function fetchUrlQuestions(url: string, exaApiKey?: string): Promise<string> {
  const res = await fetch("/api/fetch-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, exaApiKey }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ?? "URL fetch failed");
  }
  const { text } = await res.json();
  return text;
}

export function FormQASection({ jdRaw, companyName, roleTitle, savedAnswers, onSave }: Props) {
  const [questionsText, setQuestionsText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [qa, setQA] = useState<QA[]>(savedAnswers ?? []);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [isChatting, setIsChatting] = useState(false);
  const [chatError, setChatError] = useState("");
  const [copiedAll, setCopiedAll] = useState(false);
  const screenshotRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const handleScreenshots = async (files: File[]) => {
    const images = files.filter(f => f.type.startsWith("image/"));
    if (images.length === 0) { setError("Please upload image files."); return; }
    setError("");
    setIsExtracting(true);
    try {
      const chunks: string[] = [];
      for (let i = 0; i < images.length; i++) {
        setStatus(`Extracting questions from image ${i + 1} of ${images.length}...`);
        const base64 = await readFileAsBase64(images[i]);
        const text = await visionExtractQuestions(base64, images[i].type || "image/jpeg");
        chunks.push(text);
      }
      const combined = chunks.join("\n\n");
      setQuestionsText(prev => prev.trim() ? prev.trim() + "\n\n" + combined : combined);
      setStatus("");
    } catch (e: any) {
      setError(e.message ?? "Extraction failed");
    } finally {
      setIsExtracting(false);
    }
  };

  const handleFetchUrl = async () => {
    if (!urlInput.trim()) return;
    setError("");
    setIsFetching(true);
    try {
      const { exaApiKey } = getIntegrationSettings();
      const text = await fetchUrlQuestions(urlInput.trim(), exaApiKey);
      setQuestionsText(prev => prev.trim() ? prev.trim() + "\n\n" + text : text);
      setStatus("");
    } catch (e: any) {
      setError(e.message ?? "Could not fetch URL");
    } finally {
      setIsFetching(false);
    }
  };

  const handleGenerate = async () => {
    if (!questionsText.trim()) { setError("Please add questions first."); return; }
    const profile = getProfile();
    if (!profile) { setError("Profile not found. Please complete your profile in Settings before generating answers."); return; }
    setError("");
    setIsGenerating(true);
    setStatus("Generating answers using your persona...");
    try {
      const modelSettings = getModelSettings();
      const providerSettings = modelSettings?.provider
        ? { provider: modelSettings.provider, model: modelSettings.model, apiKey: modelSettings.apiKey }
        : undefined;

      const res = await fetch("/api/generate-form-answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionsText,
          jdContext: jdRaw,
          companyName,
          roleTitle,
          profile,
          providerSettings,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "Generation failed");
      }

      const { qa: generated } = await res.json();
      setQA(generated ?? []);
      onSave?.(generated ?? []);
      setStatus("");
    } catch (e: any) {
      setError(e.message ?? "Answer generation failed");
    } finally {
      setIsGenerating(false);
    }
  };

  const copyAnswer = (idx: number, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    });
  };

  const copyAll = () => {
    const text = qa.map((item, i) => `Q${i + 1}: ${item.question}\n\nA: ${item.answer}`).join("\n\n---\n\n");
    navigator.clipboard.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1500);
  };

  const handleChat = async () => {
    if (!chatInput.trim() || !qa.length) return;
    const profile = getProfile();
    if (!profile) { setChatError("Profile not found."); return; }
    setChatError("");
    setIsChatting(true);
    try {
      const modelSettings = getModelSettings();
      const providerSettings = modelSettings?.provider
        ? { provider: modelSettings.provider, model: modelSettings.model, apiKey: modelSettings.apiKey }
        : undefined;
      const res = await fetch("/api/refine-form-answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qa,
          instruction: chatInput.trim(),
          jdContext: jdRaw,
          companyName,
          roleTitle,
          profile,
          providerSettings,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "Refine failed");
      }
      const { qa: updated } = await res.json();
      setQA(updated ?? qa);
      onSave?.(updated ?? qa);
      setChatInput("");
    } catch (e: any) {
      setChatError(e.message ?? "Chat refinement failed");
    } finally {
      setIsChatting(false);
    }
  };

  const startEdit = (idx: number) => {
    setEditingIdx(idx);
    setEditText(qa[idx].answer);
  };

  const saveEdit = () => {
    if (editingIdx === null) return;
    const updated = qa.map((item, i) => i === editingIdx ? { ...item, answer: editText } : item);
    setQA(updated);
    onSave?.(updated);
    setEditingIdx(null);
  };

  const busy = isExtracting || isFetching || isGenerating || isChatting;

  return (
    <section className="panel pad stack">
      <div>
        <h2>Answer their form</h2>
        <p style={{ marginTop: 10 }}>Paste a Google Form link, upload screenshots of the form, or type the questions. It answers each one from your persona and this job.</p>
        {qa.length > 0 && <p className="is-good" style={{ marginTop: 8 }}>{qa.length} answers saved</p>}
      </div>
      {error && <p className="say bad" role="alert">{error}</p>}

      <label className="field">
        <span>Form link <small>(Google Forms, Typeform and others)</small></span>
        <div className="line">
          <input className="grow" type="text" value={urlInput} onChange={e => setUrlInput(e.target.value)} onKeyDown={e => e.key === "Enter" && handleFetchUrl()} placeholder="https://docs.google.com/forms/..." disabled={busy} />
          <button className="btn main" onClick={handleFetchUrl} disabled={!urlInput.trim() || busy}>{isFetching ? "Fetching..." : "Fetch"}</button>
        </div>
      </label>
      <div className="line">
        <span>Or upload screenshots</span>
        <button className="btn small" onClick={() => cameraRef.current?.click()} disabled={busy}>Take a photo</button>
        <button className="btn small" onClick={() => screenshotRef.current?.click()} disabled={busy}>Choose files</button>
        <input ref={screenshotRef} type="file" accept="image/*" multiple onChange={e => { handleScreenshots(Array.from(e.target.files ?? [])); e.target.value = ""; }} hidden />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={e => { handleScreenshots(Array.from(e.target.files ?? [])); e.target.value = ""; }} hidden />
        {status && <span role="status">{status}</span>}
      </div>
      <div className="field">
        <span className="line apart">Questions <small className="grow">(paste or edit)</small>{questionsText && <button className="btn small bad" onClick={() => setQuestionsText("")} disabled={busy}>Clear</button>}</span>
        <textarea value={questionsText} onChange={e => setQuestionsText(e.target.value)} rows={8} disabled={busy} aria-label="Questions"
          placeholder={"1. Why do you want to work at this company?\n2. Describe a challenging situation you navigated.\n3. What is your greatest professional achievement?\n\nOr paste the raw form text. The questions are picked out for you."} />
      </div>
      <button className="btn main big" onClick={handleGenerate} disabled={!questionsText.trim() || busy}>{isGenerating ? "Writing answers..." : "Write my answers"}</button>

      {qa.length > 0 && (
        <>
          <div className="line apart"><h3>Your answers ({qa.length})</h3><button className="btn small" onClick={copyAll}>{copiedAll ? "Copied!" : "Copy all"}</button></div>
          {qa.map((item, idx) => (
            <article key={idx} className="well stack tight">
              <h4>{idx + 1}. {item.question}</h4>
              {editingIdx === idx ? (
                <>
                  <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={5} aria-label={`Answer ${idx + 1}`} />
                  <div className="line"><button className="btn small main" onClick={saveEdit}>Save</button><button className="btn small" onClick={() => setEditingIdx(null)}>Cancel</button></div>
                </>
              ) : (
                <>
                  <p style={{ whiteSpace: "pre-wrap" }}>{item.answer}</p>
                  <div className="line"><button className="btn small" onClick={() => copyAnswer(idx, item.answer)}>{copiedIdx === idx ? "Copied!" : "Copy"}</button><button className="btn small" onClick={() => startEdit(idx)}>Edit</button></div>
                </>
              )}
            </article>
          ))}
          <div className="stack tight">
            <h3>What should change?</h3>
            <p className="fine">For example: &quot;Make all answers more concise&quot;, &quot;Q2: add a consulting example&quot;, &quot;Rewrite answer 3 with a stronger result&quot;, &quot;Match the key skills from the JD in every answer&quot;.</p>
            <textarea value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder="What should change?" aria-label="What should change?" rows={3} disabled={isChatting}
              onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handleChat(); } }} />
            <div className="line apart"><small>Cmd/Ctrl+Enter to send</small><button className="btn main" onClick={handleChat} disabled={!chatInput.trim() || isChatting}>{isChatting ? "Refining..." : "Apply edit"}</button></div>
            {chatError && <p className="is-bad" role="alert">{chatError}</p>}
          </div>
        </>
      )}
    </section>
  );
}
