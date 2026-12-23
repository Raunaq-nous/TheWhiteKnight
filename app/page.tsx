"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { STATUSES } from "./data";
import { ScoreBar, StatusPill, Header, Footer } from "./components";
import { getApplications, deleteApplication, Application } from "../lib/store";
import { hasProfile } from "../lib/profile";
import Water from "./water";

const STAGE: Record<string, string> = {
  sourced: "Found",
  reviewed: "Looked at",
  applied: "Sent, waiting",
  interview: "Talking to them",
  offer: "They said yes",
  rejected: "They said no",
};

function AppCard({ app, onDelete }: { app: Application; onDelete: (id: string, label: string) => void }) {
  return (
    <div className="card">
      <Link href={`/application/?slug=${app.slug}`}>
        <b className="card-company">{app.company}</b>
        <span className="card-role">{app.role}</span>
        <span className="card-location">{app.location}{app.remote ? ", remote" : ""}</span>
        <ScoreBar score={app.score} />
        <span className="card-meta"><span>{app.bucket}</span><StatusPill status={app.status} days={app.days ?? 0} /></span>
        {app.capturedAt && <span className="card-meta">Saved {app.capturedAt}</span>}
      </Link>
      <button className="card-x" onClick={() => app.id && onDelete(app.id, `${app.company}, ${app.role}`)} aria-label={`Delete ${app.company}, ${app.role}`} title="Delete">×</button>
    </div>
  );
}

export default function Dashboard() {
  const [apps, setApps] = useState<Application[]>([]);
  const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState<string>();
  const [reach, setReach] = useState(3);

  useEffect(() => {
    if (!hasProfile()) {
      window.location.href = "/onboard";
      return;
    }
    const read = () => setApps(getApplications());
    read();
    setReady(true);
    window.addEventListener("careeros-data-change", read);
    return () => window.removeEventListener("careeros-data-change", read);
  }, []);

  const handleDelete = (id: string, label: string) => {
    if (!confirm(`Delete ${label}? This cannot be undone.`)) return;
    deleteApplication(id);
    setApps(getApplications());
  };

  const counts: Record<string, number> = {};
  STATUSES.forEach(s => { counts[s] = apps.filter(a => a.status === s).length; });
  const live = apps.filter(a => a.status !== "rejected").sort((a, b) => b.score - a.score);
  const avgScore = apps.length > 0 ? (apps.reduce((sum, a) => sum + a.score, 0) / apps.length).toFixed(1) : "0.0";
  const interviewRate = apps.length > 0 ? Math.round((apps.filter(a => ["interview", "offer"].includes(a.status)).length / apps.length) * 100) : 0;
  const inReach = live.filter(a => 10 - a.score <= reach);
  const job = live.find(a => a.id === picked) ?? inReach[0] ?? live[0];

  return (
    <div className="page-shell">
      <Header />
      <main className="home-page">
        <section className="shore">
          <div className="say">
            <h1>Which job is worth the jump?</h1>
            {job ? (
              <div className="pick" aria-live="polite">
                <h2>{job.role}</h2>
                <p>{job.company}, {job.location}{job.remote ? ", remote" : ""}</p>
                <ScoreBar score={job.score} />
                {job.nextAction && <p><small>Next</small>{job.nextAction}</p>}
                <Link className="btn btn-primary" href={`/application/?slug=${job.slug}`}>Open this job</Link>
              </div>
            ) : ready && (
              <div className="pick">
                <h2>No jobs in the water yet</h2>
                <p>Bring in one you have seen. It lands near or far, by how much of it you can already do.</p>
                <Link className="btn btn-primary" href="/ingest/">Add your first job</Link>
              </div>
            )}
            {live.length > 0 && (
              <label className="far-in">
                How far would you jump?
                <input type="range" min="1" max="6" step="0.5" value={reach} onChange={e => setReach(Number(e.target.value))} aria-valuetext={`${inReach.length} of ${live.length} jobs`} />
                <small>{inReach.length} of {live.length} jobs are in reach</small>
              </label>
            )}
          </div>
          <Water apps={live} pickedId={job?.id} reach={reach} onPick={setPicked} />
        </section>

        <section className="container board">
          <div className="section-header">
            <h2>What am I waiting for?</h2>
            <div className="acts">
              <Link href="/batch/" className="btn">Scan portals</Link>
              <Link href="/ingest/" className="btn btn-primary">Add a job</Link>
            </div>
          </div>
          <dl className="facts">
            <div><dt>Active</dt><dd>{live.length}</dd></div>
            <div><dt>Avg score</dt><dd>{avgScore}</dd></div>
            <div><dt>Interview rate</dt><dd>{interviewRate}%</dd></div>
          </dl>
          <div className="pipeline">
            {STATUSES.map(status => (
              <section className={`column st-${status}`} key={status}>
                <h3><span>{STAGE[status]}<small>{status}</small></span><b>{counts[status]}</b></h3>
                {apps.filter(a => a.status === status).map(app => <AppCard app={app} key={app.id} onDelete={handleDelete} />)}
                {counts[status] === 0 && <p className="none">No applications</p>}
              </section>
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
