"use client";

import { useEffect, useMemo, useState } from "react";
import type { CatalogTool, PortfolioCatalog } from "../../lib/portfolio-catalog";
import { Header, Footer } from "../components";
import { PortfolioSourcesBox } from "../portfolio-sources-box";
import { PortfolioSyncBox } from "../portfolio-sync-box";

type State = PortfolioCatalog & { stale?: boolean; changes?: { added: string[]; removed: string[] } };
const mono = { fontFamily: "var(--font-mono)", fontSize: "0.6875rem", color: "var(--text-tertiary)" } as const;
const LINKS: [keyof CatalogTool["links"], string][] = [["walkthrough", "WALKTHROUGH"], ["film", "FILM"], ["demo", "TRY IT"], ["page", "PAGE"], ["live", "LIVE APP"], ["code", "CODE"]];

export default function PortfolioPage() {
  const [data, setData] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");

  const load = async (refresh: boolean) => {
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/portfolio/catalog${refresh ? "?refresh=1" : ""}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not read the portfolio");
      setData(body);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { void load(false); }, []);

  const shown = useMemo(() => (data?.tools ?? []).filter(t => `${t.name} ${t.line} ${t.problem ?? ""} ${t.tags.join(" ")}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  return (
    <>
    <Header />
    <main className="container" style={{ paddingTop: 24, paddingBottom: 64, flex: 1 }}>
      <h1 style={{ marginBottom: 6 }}>Portfolio</h1>
      <p style={{ color: "var(--text-secondary)", fontSize: "0.8125rem", marginBottom: 16 }}>
        Your own work, read from the places below and refreshed on its own. Pitches and messages pick from this list.
      </p>
      <PortfolioSourcesBox onRead={() => { void load(false); }} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <input aria-label="Search tools" placeholder="Search tools" value={q} onChange={e => setQ(e.target.value)} style={{ flex: "1 1 220px" }} />
        <button className="btn btn-primary" onClick={() => load(true)} disabled={busy}>{busy ? "READING..." : "RE-READ NOW"}</button>
      </div>
      {error && <div style={{ ...mono, color: "var(--error)", marginBottom: 12 }}>{error}</div>}
      {data && (
        <div style={{ ...mono, marginBottom: 16 }}>
          {data.tools.length} pieces of work{data.tools.some(t => t.links.walkthrough || t.links.film) ? `, ${data.tools.filter(t => t.links.walkthrough || t.links.film).length} with a video` : ""}. Read {new Date(data.readAt).toLocaleString()}.
          {data.changes && (data.changes.added.length || data.changes.removed.length) ? ` New: ${data.changes.added.join(", ") || "none"}. Gone: ${data.changes.removed.join(", ") || "none"}.` : ""}
          {data.problems.slice(0, 5).map(p => <div key={p} style={{ color: "var(--error)" }}>{p}</div>)}
        </div>
      )}
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))", marginBottom: 32 }}>
        {shown.map(t => (
          <div key={t.id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 14, background: "var(--surface)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <strong style={{ fontSize: "0.875rem" }}>{t.name}</strong>
              <span style={mono}>{t.site.toUpperCase()}{t.videoSeconds ? ` · ${Math.round(t.videoSeconds)}s` : ""}</span>
            </div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)", margin: "6px 0 10px", lineHeight: 1.5 }}>{t.line}</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {LINKS.map(([k, label]) => t.links[k] ? <a key={k} href={t.links[k]} target="_blank" rel="noopener noreferrer" style={{ ...mono, color: "var(--accent)" }}>{label}</a> : null)}
            </div>
            {!t.shareable && <div style={{ ...mono, color: "var(--error)", marginTop: 8 }}>Never put in a message: contains {t.blockedBy}.</div>}
          </div>
        ))}
      </div>
      {data?.tools.some(t => t.site === "portfolio") && <PortfolioSyncBox />}
    </main>
    <Footer />
    </>
  );
}
