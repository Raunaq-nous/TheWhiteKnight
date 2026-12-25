"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Header, Footer, ScoreBar, StatusPill, Hold, STAGE, shapeOf } from "../components";
import { RemovedJobs } from "../removed-jobs";
import { TrackBadge } from "../track-badge";
import { getApplications, Application } from "../../lib/store";

export default function ApplicationsPage() {
  const [apps, setApps] = useState<Application[]>([]);

  useEffect(() => {
    setApps(getApplications());
    const handler = () => setApps(getApplications());
    window.addEventListener("careeros-data-change", handler);
    return () => window.removeEventListener("careeros-data-change", handler);
  }, []);

  const sorted = [...apps].sort((a, b) => b.score - a.score);

  return (
    <>
      <Header />
      <main className="page stack">
        <div className="line apart">
          <h2>{apps.length} {apps.length === 1 ? "job" : "jobs"}</h2>
          <Link href="/ingest/" className="btn">Add a job</Link>
        </div>
        {sorted.length === 0 ? (
          <p className="panel">No applications yet. <Link href="/ingest/">Add a job to get started</Link></p>
        ) : (
          <ul className="list">
            {sorted.map(app => (
              <li key={app.id}>
                <Link href={`/application/?slug=${app.slug}`}>
                  <Hold paint={STAGE[app.status].paint} shape={shapeOf(app.id)} w={50} h={40} />
                  <b>{app.company}</b>
                  <span className="role">{app.role}</span>
                  <small>{app.location}{app.remote ? ", remote" : ""}</small>
                  <small className="less">{app.bucket} <TrackBadge track={app.track} compact /></small>
                  <ScoreBar score={app.score} />
                  <StatusPill status={app.status} days={app.days ?? 0} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <RemovedJobs />
      </main>
      <Footer />
    </>
  );
}
