"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer } from "../components";
import type { TargetBucket } from "../../lib/store";
import { getBuckets, saveBuckets, resetBuckets } from "../../lib/buckets";

const toCsv = (a: string[]) => a.join(", ");
const fromCsv = (s: string) => s.split(",").map(x => x.trim()).filter(Boolean);
const empty = (): TargetBucket => ({ id: `bucket-${Date.now().toString(36)}`, name: "", description: "", titlesMatch: [], titlesExclude: [], sectorsPreferred: [], geographies: [], keywordsRequired: [], keywordsBoost: [], targetCompanies: [], seniority: [], weight: 0.2 });
const LISTS = [["titlesMatch", "Job titles"], ["titlesExclude", "Titles to leave out"], ["seniority", "Seniority"], ["geographies", "Places"], ["sectorsPreferred", "Sectors"], ["keywordsRequired", "Words it must have"], ["keywordsBoost", "Words that help"], ["targetCompanies", "Companies"]] as const;

/** A box that keeps what you type and turns it into a list when you leave it, so a comma can be typed. */
function List({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(toCsv(value));
  return <label className="field"><span>{label}</span><input value={text} onChange={e => { setText(e.target.value); onChange(fromCsv(e.target.value)); }} /></label>;
}

// The kinds of job every score is measured against (lib/buckets.ts), one list for adding a job, searching and the daily list.
export default function ConfigPage() {
  const [buckets, setBuckets] = useState<TargetBucket[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => { setBuckets(getBuckets()); }, []);
  const change = (next: TargetBucket[]) => { setBuckets(next); setDirty(true); };
  const set = (id: string, x: Partial<TargetBucket>) => change(buckets.map(b => (b.id === id ? { ...b, ...x } : b)));
  const save = async () => { if (await saveBuckets(buckets)) { setDirty(false); setSaved(true); setTimeout(() => setSaved(false), 2000); } };
  const reset = async () => { if (confirm("Go back to the original list? Your changes will be lost.") && await resetBuckets()) { setBuckets(getBuckets()); setRound(r => r + 1); setDirty(false); } };

  return (
    <>
      <Header />
      <main className="page stack">
        <div className="line apart"><div><h2>Kinds of job</h2><p className="fine" style={{ marginTop: 8 }}>Every job is scored against these. Separate items with commas.</p></div>
          <div className="line">{saved && <span className="is-good" role="status">Saved</span>}<button className="btn" onClick={reset}>Start over</button><button className="btn" onClick={() => change([...buckets, empty()])}>Add one</button><button className="btn main" onClick={save} disabled={!dirty}>Save</button></div></div>
        {buckets.map(b => (
          <section className="panel pad stack" key={`${b.id}-${round}`}>
            <div className="line apart"><h3>{b.name || "New kind of job"}</h3><button className="btn small bad" onClick={() => change(buckets.filter(x => x.id !== b.id))} aria-label={`Remove ${b.name || "this kind"}`}>Remove</button></div>
            <div className="two">
              <label className="field"><span>Name</span><input value={b.name} onChange={e => set(b.id, { name: e.target.value })} /></label>
              <label className="field"><span>How much it matters <small>(0 to 1)</small></span><input type="number" min={0} max={1} step={0.05} value={b.weight} onChange={e => set(b.id, { weight: Math.max(0, Math.min(1, parseFloat(e.target.value) || 0)) })} /></label>
              <label className="field span"><span>What it is</span><textarea rows={2} value={b.description} onChange={e => set(b.id, { description: e.target.value })} /></label>
              {LISTS.map(([k, l]) => <List key={k} label={l} value={b[k]} onChange={v => set(b.id, { [k]: v })} />)}
            </div>
          </section>
        ))}
        <p className="fine">Who you are is under <Link href="/profile/">What you have done</Link>. The companies it reads are under <Link href="/companies/">Companies</Link>.</p>
      </main>
      <Footer />
    </>
  );
}
