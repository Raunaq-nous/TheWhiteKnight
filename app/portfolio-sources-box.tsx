"use client";

import { useEffect, useState } from "react";

type View = { builtIn: boolean; website: string; github: string; pdfName: string; owner: boolean };
const field = { width: "100%", padding: "8px 10px", background: "transparent", border: "1px solid var(--border)", borderRadius: "var(--radius)" } as const;
const mono = { fontFamily: "var(--font-mono)", fontSize: "0.6875rem", color: "var(--text-tertiary)" } as const;

/** Where this person's work is read from: their website, GitHub or a PDF. */
export function PortfolioSourcesBox({ onRead }: { onRead: () => void }) {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string[]>([]);
  useEffect(() => { fetch("/api/portfolio/sources").then(r => r.json()).then(d => setV(d.sources ?? null)).catch(() => {}); }, []);
  if (!v) return null;
  const save = async (extra: object = {}) => {
    setBusy(true); setMsg([]);
    try {
      const res = await fetch("/api/portfolio/sources", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ website: v.website, github: v.github, ...extra }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? "Could not save");
      setV(d.sources); setMsg([`${d.tools} pieces of work found.`, ...d.problems]); onRead();
    } catch (e) { setMsg([(e as Error).message]); } finally { setBusy(false); }
  };
  const pdf = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setMsg([]);
    try {
      const base64 = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = no; r.readAsDataURL(f); });
      const res = await fetch("/api/extract-pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ base64 }) });
      const d = await res.json();
      if (!res.ok) throw new Error(/only images/i.test(d.error ?? "") ? "That PDF is all pictures, so there is no text to read. Use one with captions or descriptions." : d.error);
      await save({ pdfText: d.text, pdfName: f.name });
    } catch (e) { setMsg([(e as Error).message]); setBusy(false); }
  };
  return (
    <section style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 20, marginBottom: 16 }}>
      <div className="label" style={{ marginBottom: 10 }}>WHERE YOUR WORK IS</div>
      {v.builtIn && <p style={{ ...mono, marginBottom: 10 }}>Your portfolio and SpurLabs sites are already connected. Anything here is added to them.</p>}
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", marginBottom: 12 }}>
        <label><span style={mono}>WEBSITE</span><input style={field} value={v.website} onChange={e => setV({ ...v, website: e.target.value })} placeholder="yourname.com" autoCapitalize="none" /></label>
        <label><span style={mono}>GITHUB USER NAME</span><input style={field} value={v.github} onChange={e => setV({ ...v, github: e.target.value })} placeholder="yourname" autoCapitalize="none" /></label>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn btn-primary" onClick={() => save()} disabled={busy}>{busy ? "READING..." : "SAVE AND READ"}</button>
        <label className="btn" style={{ cursor: "pointer" }}>{v.pdfName ? "REPLACE PDF" : "ADD A PDF"}<input type="file" accept="application/pdf,.pdf" onChange={e => { void pdf(e.target.files?.[0]); e.target.value = ""; }} disabled={busy} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} /></label>
        {v.pdfName && <><span style={mono}>{v.pdfName}</span><button className="btn" onClick={() => save({ removePdf: true })} disabled={busy}>REMOVE PDF</button></>}
      </div>
      {msg.map(m => <div key={m} role="status" style={{ ...mono, marginTop: 8 }}>{m}</div>)}
    </section>
  );
}
