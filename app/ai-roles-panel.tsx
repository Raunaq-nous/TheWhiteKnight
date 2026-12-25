"use client";

import { useEffect, useMemo, useState } from "react";
import { getProfile } from "../lib/profile";
import { isCompanyDirect, SOURCE_META, type JobSource } from "../lib/job-sources";
import { REACH_LABEL, type Reach } from "../lib/work-kinds";
import { jobSitesFor, JOB_SITE_ACCESS_LABEL } from "../lib/job-sites";
import { getModelSettings } from "../lib/model-settings";

type Role = { url: string; title: string; company: string; location?: string; publishedDate?: string; label?: string; fit: number; inPlace: boolean; inPipeline: boolean; otherPostings?: number; reach?: Reach; stretch?: boolean; source?: string; closes?: string; needs?: string };
type Board = { company: string; board: string; postings: number; matched: number; error?: string };
type Search = { ranAt: string; roles: Role[]; boards: Board[] };
type Result = { url: string; company: string; title: string; saved: boolean; score?: number; recommendation?: string; reason?: string };

const MAX_PICK = 10;
const mono = { fontFamily: "var(--font-mono)", fontSize: "0.9rem", color: "var(--text-tertiary)" } as const;
const box = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 20, marginBottom: 16 } as const;

/** Roles that fit this person (their plan, or the owner's AI search) from every target company's own board; chosen ones are scored and added to the pipeline. */
export function AiRolesPanel() {
  const [search, setSearch] = useState<Search | null>(null);
  const [busy, setBusy] = useState<"" | "find" | "save">("");
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<Result[]>([]);
  const [everywhere, setEverywhere] = useState(false);
  const [limit, setLimit] = useState(30);

  useEffect(() => { fetch("/api/jobs/ai-roles").then(r => r.json()).then(d => setSearch(d.search ?? null)).catch(() => {}); }, []);

  const post = async (body: object, kind: "find" | "save") => {
    setBusy(kind); setError("");
    try {
      const res = await fetch("/api/jobs/ai-roles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "The search failed");
      setSearch(data.search);
      if (data.results) { setResults(data.results); setPicked(new Set()); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  const save = () => {
    const s = getModelSettings();
    void post({ action: "save", urls: [...picked], providerSettings: s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined }, "save");
  };
  const toggle = (url: string) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(url)) next.delete(url); else if (next.size < MAX_PICK) next.add(url);
    return next;
  });

  // Nothing local: show what exists elsewhere, and say so, rather than an empty list.
  const noneHere = !!search && search.roles.length > 0 && !search.roles.some(r => r.inPlace);
  const roles = useMemo(() => (search?.roles ?? []).filter(r => everywhere || noneHere || r.inPlace), [search, everywhere, noneHere]);
  const failed = (search?.boards ?? []).filter(b => b.error);

  return (
    <>
      <section style={box}>
        <div className="label" style={{ marginBottom: 8 }}>Roles at your target companies</div>
        <p style={{ fontSize: "1rem", color: "var(--text-secondary)", marginBottom: 12 }}>
          Reads each company&apos;s own job board for the kinds of role you are going for. Choose up to {MAX_PICK} to score and add to your pipeline.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button className="btn btn-primary" onClick={() => post({ action: "find" }, "find")} disabled={!!busy}>{busy === "find" ? "Reading boards..." : search ? "Search again" : "Find roles"}</button>
          {picked.size > 0 && <button className="btn" onClick={save} disabled={!!busy}>{busy === "save" ? "Scoring..." : `Score and add ${picked.size}`}</button>}
          {search && <label style={{ ...mono, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={everywhere} onChange={e => setEverywhere(e.target.checked)} /> Show roles outside my locations</label>}
        </div>
        {error && <div role="alert" style={{ ...mono, color: "var(--error)", marginTop: 10 }}>{error}</div>}
        {results.length > 0 && <div role="status" style={{ marginTop: 12 }}>{results.map(r => (
          <div key={r.url} style={{ ...mono, color: r.saved ? "var(--success)" : "var(--error)" }}>{r.company}: {r.title}. {r.saved ? (r.score !== undefined ? `Added, ${r.score}/10, ${r.recommendation}.` : `Added; ${r.reason}.`) : `Not added: ${r.reason}.`}</div>
        ))}</div>}
        {search && <div style={{ ...mono, margin: "12px 0" }}>{search.boards.length} boards read {new Date(search.ranAt).toLocaleString()}. {search.roles.filter(r => r.inPlace).length} roles in your locations, {search.roles.length} in all.</div>}
        {noneHere && <p style={{ fontSize: "1rem", color: "var(--text-secondary)", marginBottom: 8 }}>None of these are in your locations today. The sites below are more likely to have local ones; these are the matches elsewhere.</p>}
        {search && !search.roles.length && <p style={{ fontSize: "1rem", color: "var(--text-secondary)" }}>No board has one of your job titles today. Add more titles to your <a href="/start/" style={{ color: "var(--accent)" }}>career plan</a>, or use the sites below.</p>}
        {roles.slice(0, limit).map(r => (
          <label key={r.url} style={{ display: "flex", gap: 10, padding: "10px 0", borderTop: "1px solid var(--border-light)", alignItems: "flex-start", cursor: r.inPipeline ? "default" : "pointer" }}>
            <input type="checkbox" checked={picked.has(r.url)} disabled={r.inPipeline || !!busy} onChange={() => toggle(r.url)} style={{ marginTop: 3 }} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: "1rem", color: "var(--text-primary)" }}><strong>{r.company}</strong> {r.title}</span>
              <span style={{ ...mono, display: "block", marginTop: 2 }}>{r.location ?? "Location not stated"}{r.otherPostings ? ` (and ${r.otherPostings} more posting${r.otherPostings === 1 ? "" : "s"})` : ""} · {r.label ?? "Matches your plan"}{r.reach && r.reach !== "here" ? ` · ${REACH_LABEL[r.reach]}` : ""}{r.needs ? ` · Needs a finished degree` : r.stretch ? " · A stretch" : ""}{r.closes ? ` · Closes ${r.closes}` : ""}{r.source && !isCompanyDirect(r.source) ? ` · via ${SOURCE_META[r.source as JobSource]?.label ?? r.source}` : ""}{r.publishedDate ? ` · ${new Date(r.publishedDate).toLocaleDateString()}` : ""}{r.inPipeline ? " · in your pipeline" : ""}</span>
            </span>
            <a href={r.url} target="_blank" rel="noopener noreferrer" style={{ ...mono, color: "var(--accent)" }}>Open</a>
          </label>
        ))}
        {roles.length > limit && <button className="btn" style={{ marginTop: 10 }} onClick={() => setLimit(limit + 50)}>Show more ({roles.length - limit})</button>}
        {failed.length > 0 && <details style={{ ...mono, marginTop: 12 }}><summary>{failed.length} boards could not be read</summary>{failed.map(b => <div key={b.board}>{b.company}: {b.error}</div>)}</details>}
      </section>
      <section style={box}>
        <div className="label" style={{ marginBottom: 8 }}>Other job sites, and how to apply</div>
        {jobSitesFor(getProfile()).map(s => (
          <div key={s.name} style={{ padding: "10px 0", borderTop: "1px solid var(--border-light)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <a href={s.url} target={s.url.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer" style={{ fontSize: "1rem", color: "var(--accent)" }}>{s.name}</a>
              <span style={mono}>{JOB_SITE_ACCESS_LABEL[s.access]}</span>
            </div>
            <div style={{ fontSize: "0.9rem", color: "var(--text-secondary)", marginTop: 4, lineHeight: 1.5 }}>{s.why} <strong>How to apply:</strong> {s.apply}</div>
          </div>
        ))}
      </section>
    </>
  );
}
