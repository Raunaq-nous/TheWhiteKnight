"use client";

import { AiRolesPanel } from "../ai-roles-panel";
import { useState, useEffect, useMemo } from "react";
import type { JobSource } from "../../lib/job-sources";
import Link from "next/link";
import { Header, Footer, Hold } from "../components";
import { getProfile } from "../../lib/profile";
import { getBuckets } from "../../lib/buckets";
import { runBatch, loadBatchState, clearBatchState, BatchState, BatchInput } from "../../lib/batch-runner";
import { getCompanyTargets, getEnabledTargets, Region } from "../../lib/company-targets";

type Tab = "scan" | "paste";

const REGION_NAMES: Record<Region, string> = { "middle-east": "Middle East", india: "India", apac: "APAC", global: "Global", europe: "Europe", "north-america": "North America" };

export default function BatchPage() {
  const [tab, setTab] = useState<Tab>("scan");
  const [batchState, setBatchState] = useState<BatchState | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  // SCAN tab state
  const [query, setQuery] = useState("AI Product Manager");
  const [regions, setRegions] = useState<Region[]>(["middle-east", "india", "apac", "global"]);
  const [scanning, setScanning] = useState(false);
  const [discovered, setDiscovered] = useState<{ title: string; company?: string; location?: string; url: string; snippet?: string; relevance?: number; source?: JobSource; via?: string; selected: boolean }[]>([]);

  // PASTE tab state
  const [pasteText, setPasteText] = useState("");

  useEffect(() => {
    setBatchState(loadBatchState());
    const refresh = () => setBatchState(loadBatchState());
    window.addEventListener("careeros-batch-change", refresh);
    return () => window.removeEventListener("careeros-batch-change", refresh);
  }, []);

  const runScan = async () => {
    setError(""); setScanning(true);
    try {
      const targets = getCompanyTargets();
      const profile = getProfile();

      // Build role keywords from profile to refine relevance scoring
      const roleKeywords: string[] = [];
      if (profile?.roleType) roleKeywords.push(profile.roleType.replace(/-/g, " "));
      if (profile?.headline) roleKeywords.push(profile.headline);
      // Take role title from most recent experience entry
      const latestRole = profile?.experience?.[0]?.role;
      if (latestRole) roleKeywords.push(latestRole);

      // Build excludes from years-of-experience and latest tenure heuristic
      const excludeKeywords: string[] = [];
      const yoe = parseInt((profile?.yearsOfExperience || "0").replace(/[^0-9]/g, ""), 10) || 0;
      const headlineLower = (profile?.headline || "").toLowerCase();
      if (yoe >= 7 || /senior|director|vp|head|lead|principal|chief/.test(headlineLower)) {
        excludeKeywords.push("intern", "junior", "entry-level", "fresher", "trainee");
      }
      if (yoe < 2 || /student|intern|graduate/.test(headlineLower)) {
        excludeKeywords.push("director", "vp", "head of", "chief", "principal");
      }

      const res = await fetch("/api/scan/jobs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query, regions,
          companies: targets.filter(t => t.enabled),
          // Exa and Adzuna keys are read on the server from your saved settings.
          numResults: 30,
          roleKeywords,
          excludeKeywords,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed");
      setDiscovered((data.jobs ?? []).map((j: any) => ({ ...j, selected: true })));
      if (!data.jobs || data.jobs.length === 0) {
        const before = data.counts?.beforeFiltering ?? 0;
        if (before > 0) {
          setError(`${before} jobs found but none scored high enough on relevance. Try a more specific query or add role keywords to your profile.`);
        } else {
          setError("No jobs found. Add an Adzuna or Exa.ai key in Settings → Integrations.");
        }
      }
    } catch (e: any) { setError(e.message); }
    finally { setScanning(false); }
  };

  const startBatchFromScan = async () => {
    const profile = getProfile();
    if (!profile) { setError("No profile found. Set up your profile first."); return; }
    const inputs: BatchInput[] = discovered.filter(d => d.selected).map(d => ({
      company: d.company ?? new URL(d.url).hostname.replace(/^www\.|jobs\.|careers\./g, "").split(".")[0],
      role: d.title,
      location: d.location ?? "",
      jdText: `${d.title}\n\n${d.snippet ?? ""}\n\nSource: ${d.url}`,
      jdUrl: d.url,
      source: d.source,
      ...(d.via ? { sourceVia: d.via } : {}),
    }));
    if (inputs.length === 0) { setError("Select at least one job."); return; }
    setError(""); setRunning(true);
    try { await runBatch(inputs, profile, getBuckets(), 2); }
    catch (e: any) { setError(e.message); }
    finally { setRunning(false); }
  };

  const startBatchFromPaste = async () => {
    const profile = getProfile();
    if (!profile) { setError("No profile found. Set up your profile first."); return; }
    const lines = pasteText.split(/\n\s*\n+/).map(b => b.trim()).filter(Boolean);
    const inputs: BatchInput[] = lines.map(block => {
      // Format: "Company | Role | Location\n[JD body]"
      const [headerLine, ...bodyLines] = block.split("\n");
      const parts = headerLine.split("|").map(s => s.trim());
      return {
        company: parts[0] ?? "Unknown",
        role: parts[1] ?? "Unknown",
        location: parts[2] ?? "",
        jdText: bodyLines.join("\n").trim() || headerLine,
      };
    });
    if (inputs.length === 0) { setError("Paste at least one block."); return; }
    setError(""); setRunning(true);
    try { await runBatch(inputs, profile, getBuckets(), 2); }
    catch (e: any) { setError(e.message); }
    finally { setRunning(false); }
  };

  const counts = useMemo(() => {
    if (!batchState) return null;
    const c = { queued: 0, scoring: 0, done: 0, error: 0 };
    for (const it of batchState.items) c[it.status as keyof typeof c]++;
    return c;
  }, [batchState]);

  const toggleRegion = (r: Region) => setRegions(prev => prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]);
  const toggleSelected = (idx: number) => setDiscovered(prev => prev.map((d, i) => i === idx ? { ...d, selected: !d.selected } : d));

  const picked = discovered.filter(d => d.selected).length;
  const placeOf = (d: { company?: string; url: string }) => { if (d.company) return d.company; try { return new URL(d.url).hostname; } catch { return d.url; } };

  return (
    <>
      <Header />
      <main className="page stack">
        <div className="tabs" style={{ marginBottom: 0 }} role="tablist" aria-label="Where to look">
          <button role="tab" className="chip" aria-selected={tab === "scan"} onClick={() => setTab("scan")}>Search the job sites</button>
          <button role="tab" className="chip" aria-selected={tab === "paste"} onClick={() => setTab("paste")}>Paste a list</button>
        </div>

        {error && <p className="say bad" role="alert">{error}</p>}

        {tab === "scan" && <AiRolesPanel />}
        {tab === "scan" && (
          <section className="panel pad stack">
            <label className="field"><b>What job do you want?</b>
              <input type="text" placeholder="e.g. AI Product Manager, Strategy Manager Consulting" value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            <div className="field"><b>Where?</b>
              <div className="chips">
                {(["middle-east", "india", "apac", "global", "europe", "north-america"] as Region[]).map(r => <button key={r} className="chip" aria-pressed={regions.includes(r)} onClick={() => toggleRegion(r)}>{REGION_NAMES[r]}</button>)}
              </div>
            </div>
            <div className="line">
              <button className="btn main big" onClick={runScan} disabled={scanning}>{scanning ? "Searching..." : "Search now"}</button>
              <Link href="/companies" className="btn big">Choose the companies</Link>
            </div>
            <details>
              <summary>Where does it look?</summary>
              <p className="fine" style={{ marginTop: 10 }}>It reads Adzuna (when configured) for structured listings, the Greenhouse, Ashby and Lever feeds of the companies you switched on, and Exa.ai across the job sites. Results are sorted by how close they are to your search and the role in your profile. Jobs scoring below 20/100 are dropped.</p>
            </details>
          </section>
        )}

        {tab === "scan" && discovered.length > 0 && (
          <section className="panel pad stack">
            <div className="line apart">
              <h2>Found {discovered.length}, {picked} selected</h2>
              <div className="line">
                <button className="btn small" onClick={() => setDiscovered(prev => prev.map(d => ({ ...d, selected: true })))}>All</button>
                <button className="btn small" onClick={() => setDiscovered(prev => prev.map(d => ({ ...d, selected: false })))}>None</button>
                <button className="btn main" onClick={startBatchFromScan} disabled={running}>{running ? "Scoring..." : "Score the selected jobs"}</button>
              </div>
            </div>
            <ul className="rows scroll">
              {discovered.map((d, i) => (
                <li key={i}><label className="line start grow" style={{ cursor: "pointer", gap: 16 }}>
                  <input type="checkbox" checked={d.selected} onChange={() => toggleSelected(i)} style={{ marginTop: 3 }} />
                  <span className="grow"><b>{d.title}</b><br />{placeOf(d)}{d.location ? `, ${d.location}` : ""}{d.source && <small> via {d.source}</small>}
                    {d.snippet && <span className="fine" style={{ display: "block" }}>{d.snippet.slice(0, 200)}</span>}</span>
                  {typeof d.relevance === "number" && <span className={d.relevance >= 60 ? "is-good" : ""}>{d.relevance}/100</span>}
                </label></li>
              ))}
            </ul>
          </section>
        )}

        {tab === "paste" && (
          <section className="panel pad stack">
            <label className="field"><b>Paste job descriptions</b>
              <span className="fine">One job per block. First line: <code>Company | Role | Location</code>. Then the full job description. Leave a blank line before the next job.</span>
              <textarea value={pasteText} onChange={e => setPasteText(e.target.value)} rows={14} placeholder={`Anthropic | AI Product Manager | Remote\nWe are looking for a senior AI PM...\n\nMcKinsey | Engagement Manager | Dubai\nLead consulting engagements...`} />
            </label>
            <p><button className="btn main big" onClick={startBatchFromPaste} disabled={running || !pasteText.trim()}>{running ? "Scoring..." : "Score them all"}</button></p>
          </section>
        )}

        {batchState && (
          <section className="panel pad on stack" aria-live="polite">
            <div className="line apart">
              <h2>{batchState.finishedAt ? "Done" : "Scoring your jobs"}</h2>
              {counts && <p>{counts.done} done, {counts.scoring} being read, {counts.queued} waiting, {counts.error} failed</p>}
              {batchState.finishedAt && <button className="btn small" onClick={() => { clearBatchState(); setBatchState(null); }}>Clear</button>}
            </div>
            <ul className="rows">
              {batchState.items.map((it, i) => (
                <li key={it.id} style={{ alignItems: "center" }}>
                  <Hold paint={it.status === "done" ? "chalk" : it.status === "error" ? "stone" : "yellow"} shape={i % 8 + 1} w={44} h={36} className={it.status === "queued" ? "none" : ""} />
                  <div className="grow"><b>{it.role}</b><br />{it.company}{it.location && `, ${it.location}`}{it.error && <p className="is-bad">{it.error}</p>}</div>
                  {it.status === "done" && it.score !== undefined && <h3 className={it.score >= 4 ? "is-good" : it.score >= 3.5 ? "is-mid" : ""}>{it.score.toFixed(1)}</h3>}
                  <span className={`tag ${it.status === "done" ? "is-good" : it.status === "error" ? "is-bad" : ""}`}>{it.status}</span>
                  {it.applicationSlug && <Link href={`/application/?slug=${it.applicationSlug}`} className="btn small">Open</Link>}
                </li>
              ))}
            </ul>
            <small>Batch {batchState.id}</small>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
