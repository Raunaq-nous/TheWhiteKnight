"use client";

import { useEffect, useState } from "react";
import { Header, Footer } from "../components";
import { COUNTRIES, SHEET_FIELDS, type AnswerSheet, type YesNo } from "../../lib/answer-sheet";

export default function AnswersPage() {
  const [sheet, setSheet] = useState<AnswerSheet | null>(null);
  const [state, setState] = useState("");
  const [error, setError] = useState("");
  const [ext, setExt] = useState<{ connected: boolean; lastUsed: string | null } | null>(null);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/apply/sheet").then(r => r.json()).then(d => (d.sheet ? setSheet(d.sheet) : setError(d.error ?? "Could not load your answers"))).catch(() => setError("Could not load your answers"));
    fetch("/api/apply/extension").then(r => (r.ok ? r.json() : null)).then(setExt).catch(() => {});
  }, []);
  const set = <K extends keyof AnswerSheet>(k: K, v: AnswerSheet[K]) => { setSheet(s => (s ? { ...s, [k]: v } : s)); setState(""); };
  const save = async () => {
    setState("Saving..."); setError("");
    const r = await fetch("/api/apply/sheet", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sheet) }).catch(() => null), d = await r?.json().catch(() => null);
    if (!r?.ok) { setState(""); return setError(d?.error ?? "Could not save. Try again."); }
    setSheet(d.sheet); setState("Saved");
  };
  const connect = async () => {
    const r = await fetch("/api/apply/extension", { method: "POST" }), d = await r.json();
    if (!r.ok) return setError(d.error ?? "Could not make a code");
    setCode(`${window.location.origin}|${d.code}`); setExt({ connected: true, lastUsed: null });
  };
  const yesNo = (k: "relocate" | "office", label: string) => (
    <label className="field"><span>{label}</span><select value={sheet![k]} onChange={e => set(k, e.target.value as YesNo)}><option value="">Leave it for me</option><option value="yes">Yes</option><option value="no">No</option></select></label>
  );

  return (
    <>
      <Header />
      <main className="page slim stack">
        {error && <p className="say bad" role="alert">{error}</p>}
        {sheet && <section className="panel pad stack">
          <div><h2>Your answer sheet</h2><p style={{ marginTop: 8 }}>Anything you leave empty is left for you on the form.</p></div>
          <div className="two">{SHEET_FIELDS.map(f => <label key={f.key} className="field"><span>{f.label}</span><input value={sheet[f.key]} onChange={e => set(f.key, e.target.value)} placeholder={f.hint} /></label>)}</div>
          <fieldset style={{ border: 0 }} className="stack tight"><legend><b>Where can you work without a company sponsoring your visa?</b></legend>
            <p className="fine">Tick every country that is true for you. Forms ask this often and it is a legal answer. A country you do not tick is answered as &quot;I need sponsorship&quot;.</p>
            <div className="chips">{COUNTRIES.map(c => <button key={c} type="button" className="chip" aria-pressed={sheet.workCountries.includes(c)} onClick={() => set("workCountries", sheet.workCountries.includes(c) ? sheet.workCountries.filter(x => x !== c) : [...sheet.workCountries, c])}>{c}</button>)}</div></fieldset>
          <div className="two">{yesNo("relocate", "Would you move for a job?")}{yesNo("office", "Would you work from an office some or most days?")}</div>
          <div className="line"><button className="btn main big" onClick={save} disabled={state === "Saving..."}>Save</button>{state && <span className="is-good" role="status">{state}</span>}</div>
          <p className="fine">Questions about citizenship, health, gender, criminal record, agreements or a company&apos;s AI rules are never answered for you and never stored here.</p>
        </section>}

        <section className="panel pad stack" id="extension" style={{ scrollMarginTop: 90 }}>
          <div className="line apart"><h2>The browser extension</h2>{ext && <span className={`tag ${ext.connected ? "is-good" : ""}`}>{ext.connected ? (ext.lastUsed ? `Last used ${new Date(ext.lastUsed).toLocaleDateString()}` : "Code made") : "Not connected"}</span>}</div>
          <p>It fills a job&apos;s form with the answers you approved. It works on Greenhouse and Ashby forms. It cannot submit a form, answer for you, or see your other data. It needs Chrome, Edge or Brave on a computer.</p>
          <ol className="stack tight" style={{ listStyle: "decimal", paddingLeft: 22 }}>
            <li><a href="/api/apply/extension?download=1">Download the extension</a> and unzip it. Keep the folder: the browser reads it from there.</li>
            <li>Open <code>chrome://extensions</code>, switch on <b>Developer mode</b> at the top right, press <b>Load unpacked</b> and choose the <code>career-os-extension</code> folder.</li>
            <li>Make a code here, press the Career OS icon in the browser&apos;s toolbar, and paste it.</li>
          </ol>
          <div className="line"><button className="btn main" onClick={connect}>{ext?.connected ? "Make a new code" : "Make a code"}</button>{ext?.connected && <button className="btn" onClick={async () => { const r = await fetch("/api/apply/extension", { method: "DELETE" }); if (r.ok) { setExt(await r.json()); setCode(""); } }}>Disconnect it</button>}</div>
          {code && <div className="say good stack tight" role="status"><p>Shown once. It works for 90 days and replaces any earlier code. Treat it like a password.</p><p style={{ overflowWrap: "anywhere" }}><code>{code}</code></p><p><button className="btn small" onClick={async () => { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy it"}</button></p></div>}
        </section>
      </main>
      <Footer />
    </>
  );
}
