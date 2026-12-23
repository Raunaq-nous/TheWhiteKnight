"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Header, Footer, ScoreBar, StatusPill } from "../components";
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
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <Header />
      <main className="container" style={{ paddingTop: 24, paddingBottom: 64, flex: 1 }}>
        <div className="section-header">
          <span className="label">{apps.length} total</span>
          <Link href="/ingest/" className="btn btn-primary">Add a job</Link>
        </div>

        {sorted.length === 0 ? (
          <p className="surface-card">No applications yet. <Link href="/ingest/" style={{ color: "var(--accent)" }}>Add a job to get started</Link></p>
        ) : (
          <div className="list">
            <div className="label"><span>Company</span><span>Role</span><span>Location</span><span>Bucket</span><span>Fit</span><span>Status</span></div>
            {sorted.map(app => (
              <Link key={app.id} href={`/application/?slug=${app.slug}`}>
                <b>{app.company}</b>
                <span>{app.role}</span>
                <span className="label">{app.location}</span>
                <span className="label">{app.bucket}</span>
                <ScoreBar score={app.score} />
                <span><StatusPill status={app.status} days={app.days ?? 0} /></span>
              </Link>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
