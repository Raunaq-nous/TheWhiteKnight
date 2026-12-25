"use client";
import { useEffect, useState } from "react";
import type { RemovedJob } from "../lib/server/services/clean-jobs";

/** Jobs taken off the list because they are too old, each with a way back. */
export function RemovedJobs() {
  const [jobs, setJobs] = useState<RemovedJob[]>([]), [error, setError] = useState("");
  useEffect(() => { void fetch("/api/data/removed").then(r => (r.ok ? r.json() : null)).then(d => d && setJobs(d.jobs)).catch(() => {}); }, []);
  if (!jobs.length) return null;
  const back = async (id: string) => { const r = await fetch("/api/data/removed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null); if (r?.ok) window.location.reload(); else setError("It could not be brought back. Try again."); };
  return <details className="panel pad"><summary>{jobs.length} old {jobs.length === 1 ? "job was" : "jobs were"} taken off</summary>
    <p className="fine" style={{ margin: "10px 0" }}>31 days after the last date to apply, or after you saved it when no date was given. Jobs you applied to or wrote to someone about always stay. You can bring one back for 90 days.</p>
    {error && <p className="is-bad" role="alert">{error}</p>}
    <ul className="rows">{jobs.map(j => <li key={j.id} style={{ flexWrap: "wrap" }}><div style={{ flex: "1 1 220px", minWidth: 0 }}><b>{j.role}</b>, {j.company}<br /><small>{j.why}</small></div><button className="btn small" onClick={() => void back(j.id)}>Bring it back</button></li>)}</ul></details>;
}
