"use client";

import { useState, useEffect } from "react";
import { Header, Footer } from "../components";
import { CompanyTarget, Region, Sector, getCompanyTargets, saveCompanyTargets, resetCompanyTargets } from "../../lib/company-targets";
import { getProfile } from "../../lib/profile";
import { getModelSettings } from "../../lib/model-settings";

type Discovered = {
  name: string;
  region: Region[];
  sector: string;
  careersUrl: string;
  rationale: string;
  seniorityFit: string;
  selected: boolean;
};

const REGION_LABELS: Record<Region, string> = {
  "global": "Global",
  "middle-east": "Middle East",
  "apac": "APAC",
  "india": "India",
  "north-america": "N. America",
  "europe": "Europe",
};

const SECTOR_LABELS: Record<Sector, string> = {
  "consulting": "Consulting",
  "big-tech-strategy": "Big Tech (Strategy)",
  "ai-emerging": "AI / Emerging",
  "fintech": "Fintech",
  "ecommerce": "E-commerce",
  "investment": "Investment",
  "industry": "Industry",
};

export default function CompaniesPage() {
  const [targets, setTargets] = useState<CompanyTarget[]>([]);
  const [regionFilter, setRegionFilter] = useState<Region | "all">("all");
  const [sectorFilter, setSectorFilter] = useState<Sector | "all">("all");
  const [showOnlyEnabled, setShowOnlyEnabled] = useState(false);
  const [adding, setAdding] = useState(false);
  // ATS detector: domain or careers URL -> ATS + slug -> a new target.
  const [detectInput, setDetectInput] = useState("");
  const [detectMsg, setDetectMsg] = useState("");
  const [detecting, setDetecting] = useState(false);
  const detectAndAdd = async () => {
    if (!detectInput.trim()) return;
    setDetecting(true); setDetectMsg("");
    try {
      const res = await fetch("/api/companies/detect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: detectInput }) });
      const data = await res.json();
      if (!res.ok) { setDetectMsg(data.error ?? "Detection failed."); return; }
      if (!data.detected) { setDetectMsg(`No public ATS found (${data.reason}). Add it manually below.`); return; }
      const t: CompanyTarget = data.target;
      if (targets.some(x => x.id === t.id || (x.ats === t.ats && x.atsTenant === t.atsTenant))) { setDetectMsg(`${t.name} is already in your targets (${t.ats}).`); return; }
      persist([t, ...targets]);
      setDetectMsg(`Added ${t.name}: ${t.ats} (${t.atsTenant}).`);
      setDetectInput("");
    } catch (e: any) {
      setDetectMsg(e.message ?? "Detection failed.");
    } finally {
      setDetecting(false);
    }
  };
  const [draft, setDraft] = useState<Partial<CompanyTarget>>({ enabled: true, region: ["global"], sector: "ai-emerging", ats: "custom" });

  // AI discovery state
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<Discovered[]>([]);
  const [discoverError, setDiscoverError] = useState("");
  const [discoverRegion, setDiscoverRegion] = useState<Region | "auto">("auto");

  const runDiscover = async () => {
    setDiscoverError("");
    const profile = getProfile();
    if (!profile) { setDiscoverError("No profile found. Set up your profile first."); return; }
    setDiscovering(true);
    try {
      const settings = getModelSettings();
      const providerSettings = settings.provider !== "together"
        ? { provider: settings.provider, model: settings.model, apiKey: settings.apiKey }
        : undefined;
      const res = await fetch("/api/companies/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile,
          providerSettings,
          count: 25,
          region: discoverRegion === "auto" ? undefined : REGION_LABELS[discoverRegion],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Discovery failed");
      setDiscovered((data.companies ?? []).map((c: any) => ({ ...c, selected: true })));
    } catch (e: any) {
      setDiscoverError(e.message || "Discovery failed.");
    } finally {
      setDiscovering(false);
    }
  };

  const addDiscovered = () => {
    const existingNames = new Set(targets.map(t => t.name.toLowerCase()));
    const toAdd = discovered
      .filter(d => d.selected && !existingNames.has(d.name.toLowerCase()))
      .map(d => {
        const id = d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const region = (d.region?.length ? d.region : ["global" as Region]).filter((r): r is Region =>
          ["global", "middle-east", "apac", "india", "north-america", "europe"].includes(r as string)
        );
        // Map AI sector strings to our enum, defaulting to ai-emerging
        const validSectors = ["consulting", "big-tech-strategy", "ai-emerging", "fintech", "ecommerce", "investment", "industry"];
        const sector = (validSectors.includes(d.sector) ? d.sector : "ai-emerging") as Sector;
        return {
          id,
          name: d.name,
          region,
          sector,
          ats: "custom" as const,
          careersUrl: d.careersUrl.startsWith("http") ? d.careersUrl : `https://${d.careersUrl}`,
          enabled: true,
        };
      });
    if (toAdd.length === 0) return;
    persist([...toAdd, ...targets]);
    setDiscovered([]);
  };
  const toggleDiscovered = (i: number) => setDiscovered(prev => prev.map((d, idx) => idx === i ? { ...d, selected: !d.selected } : d));

  useEffect(() => { setTargets(getCompanyTargets()); }, []);

  const persist = (next: CompanyTarget[]) => {
    setTargets(next);
    saveCompanyTargets(next);
  };

  const toggle = (id: string) => persist(targets.map(t => t.id === id ? { ...t, enabled: !t.enabled } : t));
  const remove = (id: string) => persist(targets.filter(t => t.id !== id));
  const handleReset = () => { if (confirm("Reset to default company list? Custom additions will be removed.")) { resetCompanyTargets(); setTargets(getCompanyTargets()); } };
  const handleAdd = () => {
    if (!draft.name || !draft.careersUrl) return;
    const id = draft.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    persist([{ id, name: draft.name, region: draft.region ?? ["global"], sector: draft.sector ?? "ai-emerging", ats: draft.ats ?? "custom", atsTenant: draft.atsTenant, careersUrl: draft.careersUrl, enabled: true }, ...targets]);
    setDraft({ enabled: true, region: ["global"], sector: "ai-emerging", ats: "custom" });
    setAdding(false);
  };

  const filtered = targets.filter(t => {
    if (regionFilter !== "all" && !t.region.includes(regionFilter)) return false;
    if (sectorFilter !== "all" && t.sector !== sectorFilter) return false;
    if (showOnlyEnabled && !t.enabled) return false;
    return true;
  });

  const enabledCount = targets.filter(t => t.enabled).length;

  return (
    <>
      <Header />
      <main className="page stack">
        <div className="line apart">
          <h2>{enabledCount} of {targets.length} switched on</h2>
          <div className="line">
            <select value={discoverRegion} onChange={e => setDiscoverRegion(e.target.value as any)} aria-label="Where to suggest companies" style={{ width: "auto" }}>
              <option value="auto">Suggest anywhere</option>
              {Object.entries(REGION_LABELS).map(([k, v]) => <option key={k} value={k}>Suggest in {v}</option>)}
            </select>
            <button className="btn main" onClick={runDiscover} disabled={discovering}>{discovering ? "Looking..." : "Suggest companies for me"}</button>
            <button className="btn" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Add one"}</button>
            <button className="btn" onClick={handleReset}>Reset the list</button>
          </div>
        </div>

        <section className="panel stack tight" data-testid="ats-detector">
          <label className="field"><b>Add a company by its website or careers page</b>
            <span className="line"><input className="grow" placeholder="acme.com or https://acme.com/careers" value={detectInput} onChange={e => setDetectInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter") detectAndAdd(); }} />
              <button className="btn main" onClick={detectAndAdd} disabled={detecting}>{detecting ? "Looking..." : "Find its job board"}</button></span></label>
          {detectMsg && <p className="fine" role="status">{detectMsg}</p>}
        </section>

        {discoverError && <p className="say bad" role="alert">{discoverError}</p>}

        {discovered.length > 0 && (
          <section className="panel pad on stack">
            <div className="line apart">
              <h2>Suggested for you, {discovered.filter(d => d.selected).length} of {discovered.length} selected</h2>
              <div className="line">
                <button className="btn small" onClick={() => setDiscovered(prev => prev.map(d => ({ ...d, selected: true })))}>All</button>
                <button className="btn small" onClick={() => setDiscovered(prev => prev.map(d => ({ ...d, selected: false })))}>None</button>
                <button className="btn small" onClick={() => setDiscovered([])}>Dismiss</button>
                <button className="btn main" onClick={addDiscovered}>Add selected</button>
              </div>
            </div>
            <div className="cards scroll">
              {discovered.map((d, i) => (
                <label key={`${d.name}-${i}`} className="well stack tight" style={{ cursor: "pointer" }}>
                  <span className="line apart start"><h3>{d.name}</h3><input type="checkbox" checked={d.selected} onChange={() => toggleDiscovered(i)} /></span>
                  <small>{[d.sector, d.seniorityFit, d.region?.join(", ")].filter(Boolean).join(", ")}</small>
                  <span>{d.rationale}</span>
                  <small style={{ wordBreak: "break-all" }}>{d.careersUrl}</small>
                </label>
              ))}
            </div>
          </section>
        )}

        {adding && (
          <section className="panel pad on stack">
            <h2>Add a company</h2>
            <div className="three">
              <label className="field"><span>Company name</span><input value={draft.name ?? ""} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
              <label className="field"><span>Careers page</span><input value={draft.careersUrl ?? ""} onChange={e => setDraft({ ...draft, careersUrl: e.target.value })} placeholder="https://" /></label>
              <label className="field"><span>Sector</span><select value={draft.sector} onChange={e => setDraft({ ...draft, sector: e.target.value as Sector })}>{Object.entries(SECTOR_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="field"><span>Jobs run on <small>(ATS)</small></span>
                <select value={draft.ats} onChange={e => setDraft({ ...draft, ats: e.target.value as any })}>
                  <option value="custom">Custom site</option>
                  <option value="greenhouse">Greenhouse</option>
                  <option value="ashby">Ashby</option>
                  <option value="lever">Lever</option>
                  <option value="workday">Workday</option>
                  <option value="smartrecruiters">SmartRecruiters</option>
                  <option value="workable">Workable</option>
                  <option value="recruitee">Recruitee</option>
                  <option value="personio">Personio</option>
                  <option value="teamtailor">Teamtailor</option>
                  <option value="rippling">Rippling</option>
                </select>
              </label>
              <label className="field"><span>ATS tenant slug <small>(optional)</small></span><input value={draft.atsTenant ?? ""} onChange={e => setDraft({ ...draft, atsTenant: e.target.value })} /></label>
              <label className="field"><span>Region</span><select value={draft.region?.[0] ?? "global"} onChange={e => setDraft({ ...draft, region: [e.target.value as Region] })}>{Object.entries(REGION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            </div>
            <p><button className="btn main" onClick={handleAdd} disabled={!draft.name || !draft.careersUrl}>Save</button></p>
          </section>
        )}

        <div className="line">
          <select value={regionFilter} onChange={e => setRegionFilter(e.target.value as any)} aria-label="Region" style={{ width: "auto" }}>
            <option value="all">All regions</option>
            {Object.entries(REGION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={sectorFilter} onChange={e => setSectorFilter(e.target.value as any)} aria-label="Sector" style={{ width: "auto" }}>
            <option value="all">All sectors</option>
            {Object.entries(SECTOR_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={showOnlyEnabled} onChange={e => setShowOnlyEnabled(e.target.checked)} />Only the ones switched on</label>
        </div>

        <div className="cards">
          {filtered.map(t => (
            <article key={t.id} className={`panel stack tight${t.enabled ? "" : " off"}`}>
              <label className="line apart start" style={{ cursor: "pointer" }}><h3>{t.name}</h3><input type="checkbox" checked={t.enabled} onChange={() => toggle(t.id)} aria-label={`Search ${t.name}`} /></label>
              <p>{SECTOR_LABELS[t.sector]}<br /><small>{t.region.map(r => REGION_LABELS[r]).join(", ")}</small></p>
              <div className="line apart">
                <span className="tag">{t.ats}{t.atsTenant ? `: ${t.atsTenant}` : ""}</span>
                <span className="line"><a href={t.careersUrl} target="_blank" rel="noopener noreferrer">Visit</a><button className="btn small plain" onClick={() => remove(t.id)} aria-label={`Remove ${t.name}`}>Remove</button></span>
              </div>
            </article>
          ))}
        </div>
      </main>
      <Footer />
    </>
  );
}
