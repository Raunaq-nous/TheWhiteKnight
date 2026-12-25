"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Header, Footer, ScoreBar, StatusPill, STAGE, STATUSES, Hold, Thing, shapeOf, ageOf, Say } from "../components";
import { useLook } from "../use-look";
import Wall from "./wall";
import Board from "./board";
import { getApplications, deleteApplication, Application } from "../../lib/store";
import { moveJob } from "../../lib/move";
import { hasProfile } from "../../lib/profile";

/** What needs you first: an offer, then talks, then the jobs nearest to being sent. */
const URGENT: Application["status"][] = ["offer", "interview", "reviewed", "sourced", "applied"];

const JobsMap = (p: React.ComponentProps<typeof Wall>) => (useLook() === "chess" ? <Board {...p} /> : <Wall {...p} />);

export default function Jobs() {
  const [apps, setApps] = useState<Application[]>([]);
  const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState<string>();
  const [reach, setReach] = useState(6);

  useEffect(() => {
    if (!hasProfile()) {
      window.location.href = "/start";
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

  const byFit = [...apps].sort((a, b) => b.score - a.score);
  const live = byFit.filter(a => a.status !== "rejected");
  const avgScore = apps.length > 0 ? (apps.reduce((sum, a) => sum + a.score, 0) / apps.length).toFixed(1) : "0.0";
  const interviewRate = apps.length > 0 ? Math.round((apps.filter(a => ["interview", "offer"].includes(a.status)).length / apps.length) * 100) : 0;
  const inReach = live.filter(a => 10 - a.score <= reach);
  const todo = live.filter(a => a.nextAction).sort((a, b) => URGENT.indexOf(a.status) - URGENT.indexOf(b.status) || b.score - a.score);
  const job = apps.find(a => a.id === picked) ?? todo[0] ?? live[0];
  const above = job && job.status !== "rejected" && job.status !== "offer" ? STATUSES[STATUSES.indexOf(job.status) + 1] : undefined;

  return (
    <>
      <Header />
      <main>
        <section className="home">
          <div className="ask">
            <h1>{live.length ? <Say climb="Which hold is next?" chess="What is your next move?" /> : <Say climb="An empty wall is a good start" chess="Every game starts with one move" />}</h1>
            {job ? (
              <div className="pick" aria-live="polite">
                <div>
                  <h2>{job.role}</h2>
                  <p>{job.company}, {job.location}{job.remote ? ", remote" : ""}</p>
                </div>
                <div className="line apart"><StatusPill status={job.status} days={job.days ?? 0} /><ScoreBar score={job.score} /></div>
                {job.nextAction && <p><small>Next</small><br />{job.nextAction}</p>}
                <Link className="btn main" href={`/application/?slug=${job.slug}`}>Open this job</Link>
                {above && <button className="btn" onClick={() => moveJob(job, above)}>{STAGE[job.status].up}</button>}
              </div>
            ) : ready && (
              <div className="pick">
                <h2><Say climb="Put up the first hold" chess="Put the first piece on the board" /></h2>
                <p>Bring in a job you have seen. The better you fit, the bigger <Say climb="the hold" chess="the piece" />. The further you get, the higher it goes.</p>
                <Link className="btn main" href="/today/">See today&apos;s picks</Link>
                <Link className="btn" href="/ingest/">Add a job you have seen</Link>
              </div>
            )}
            {live.length > 0 && (
              <label className="how">
                Show jobs that fit {(10 - reach).toFixed(1)} or better
                <input type="range" min="1" max="6" step="0.5" value={reach} onChange={e => setReach(Number(e.target.value))} aria-valuetext={`${inReach.length} of ${live.length} jobs`} />
                <span className="fine">{inReach.length} of {live.length} jobs. Bigger <Say climb="holds" chess="pieces" /> fit you better.</span>
              </label>
            )}
          </div>
          <JobsMap apps={byFit} pickedId={job?.id} reach={reach} onPick={setPicked} />
        </section>

        <div className="page stack wide">
          {todo.length > 0 && (
            <section className="cols">
              <div className="panel pad">
                <h2>What needs you now</h2>
                <ul className="rows next" style={{ marginTop: 22 }}>
                  {todo.slice(0, 5).map(a => (
                    <li key={a.id}>
                      <Link href={`/application/?slug=${a.slug}`}>
                        <Hold paint={STAGE[a.status].paint} shape={shapeOf(a.id)} w={46} h={38} />
                        <span className="grow"><b>{a.nextAction}</b><br /><small>{a.role}, {a.company}</small></span>
                        <small>{ageOf(a.days ?? 0)}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="panel pad stack">
                <h2>How is it going?</h2>
                <dl className="facts">
                  <div><dt>Active</dt><dd>{live.length}</dd></div>
                  <div><dt>Average fit</dt><dd>{avgScore}</dd></div>
                  <div><dt>Interview rate</dt><dd>{interviewRate}%</dd></div>
                </dl>
                <p className="fine">The interview rate is the share of all your saved jobs that reached a talk or an offer.</p>
              </div>
            </section>
          )}

          <section className="stack">
            <div className="line apart">
              <h2>Every job, by stage</h2>
              <div className="line">
                <Link href="/applications/" className="btn">See them as a list</Link>
                <Link href="/batch/" className="btn">Search the job sites</Link>
              </div>
            </div>
            <div className="board" tabIndex={0} role="group" aria-label="Jobs by stage">
              {STATUSES.map(status => {
                const here = apps.filter(a => a.status === status);
                return (
                  <section key={status}>
                    <h3><Hold paint={STAGE[status].paint} shape={1} w={26} />{STAGE[status].name}<b>{here.length}</b></h3>
                    {here.map(app => (
                      <div className="card" key={app.id}>
                        <Link href={`/application/?slug=${app.slug}`}>
                          <b>{app.company}</b>
                          <span>{app.role}</span>
                          <small>{app.location}{app.remote ? ", remote" : ""}</small>
                          <ScoreBar score={app.score} />
                          <small>{app.bucket}, {ageOf(app.days ?? 0)}{app.capturedAt && <><br />Saved {app.capturedAt}</>}</small>
                        </Link>
                        <button className="x" onClick={() => app.id && handleDelete(app.id, `${app.company}, ${app.role}`)} aria-label={`Delete ${app.company}, ${app.role}`} title="Delete">×</button>
                      </div>
                    ))}
                    {here.length === 0 && <p className="fine">No applications</p>}
                  </section>
                );
              })}
            </div>
          </section>

          {ready && apps.length === 0 && (
            <div className="wallpaper empty">
              <Thing name="mat" />
              <div><h3>Nobody has said no yet</h3><p>When one does, <Say climb="it lands on the mat and stays there" chess="it is laid down here and stays" />, so you can ask them why.</p></div>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
