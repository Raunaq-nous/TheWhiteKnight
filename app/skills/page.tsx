"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { SkillTracks } from "../skill-tracks";
import { Header, Footer, Hold, Thing, shapeOf, Say } from "../components";
import { getProfile } from "../../lib/profile";
import { getApplications, Application } from "../../lib/store";
import { getPlan, savePlan, getStatuses, toggleStep, setStatus, StoredPlan } from "../../lib/skills-store";
import type { SkillBuilderResult } from "../../lib/prompts";

const LEVEL_ORDER: Array<"novice" | "intermediate" | "advanced" | "expert"> = ["novice", "intermediate", "advanced", "expert"];

const PAINT: Record<string, string> = { critical: "pink", high: "yellow", medium: "blue" };

export default function SkillBuilderPage() {
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [hasProfile, setHasProfile] = useState(false);
  const [invited, setInvited] = useState(true); // the tracks are the owner's own; an invited person has a plan instead
  const [applications, setApplications] = useState<Application[]>([]);
  const [plan, setPlan] = useState<StoredPlan | null>(null);
  const [statuses, setStatusesState] = useState<Record<string, any>>({});
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "critical" | "high" | "in-progress" | "completed">("all");
  const [expandedSkill, setExpandedSkill] = useState<string | null>(null);

  useEffect(() => {
    setInvited(!!getProfile()?.stage);
    setHasProfile(!!getProfile());
    setApplications(getApplications());
    setPlan(getPlan());
    setStatusesState(getStatuses());
    setProfileLoaded(true);

    const refresh = () => {
      setStatusesState(getStatuses());
      setPlan(getPlan());
    };
    window.addEventListener("careeros-skill-change", refresh);
    return () => window.removeEventListener("careeros-skill-change", refresh);
  }, []);

  const generatePlan = async () => {
    const profile = getProfile();
    if (!profile) { setError("Set up your profile first."); return; }
    setGenerating(true);
    setError("");
    try {
      const res = await fetch("/api/skill-builder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile, applications }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Request failed: ${res.status}`);
      }
      const { data } = await res.json() as { data: SkillBuilderResult };
      savePlan(data);
      setPlan(getPlan());
    } catch (e: any) {
      setError(e.message || "Generation failed");
    } finally {
      setGenerating(false);
    }
  };

  const filteredSkills = useMemo(() => {
    if (!plan) return [];
    const skills = plan.result.trackedSkills;
    if (filter === "all") return skills;
    if (filter === "critical") return skills.filter(s => s.priority === "critical");
    if (filter === "high") return skills.filter(s => s.priority === "high" || s.priority === "critical");
    if (filter === "in-progress") return skills.filter(s => {
      const stat = statuses[s.name];
      return stat && stat.completedSteps && stat.completedSteps.length > 0 && stat.completedSteps.length < s.learningPath.length;
    });
    if (filter === "completed") return skills.filter(s => {
      const stat = statuses[s.name];
      return stat && stat.completedSteps && stat.completedSteps.length === s.learningPath.length;
    });
    return skills;
  }, [plan, filter, statuses]);

  const aggregateStats = useMemo(() => {
    if (!plan) return { total: 0, critical: 0, inProgress: 0, completed: 0, totalWeeks: 0 };
    const skills = plan.result.trackedSkills;
    const total = skills.length;
    const critical = skills.filter(s => s.priority === "critical").length;
    let inProgress = 0;
    let completed = 0;
    let totalWeeks = 0;
    for (const s of skills) {
      const stat = statuses[s.name];
      const done = stat?.completedSteps?.length ?? 0;
      const all = s.learningPath.length;
      if (done === all && all > 0) completed++;
      else if (done > 0) inProgress++;
      totalWeeks += s.estimatedWeeks ?? 0;
    }
    return { total, critical, inProgress, completed, totalWeeks };
  }, [plan, statuses]);

  if (!profileLoaded || !hasProfile) return (
    <>
      <Header />
      <main className="page">
        {!profileLoaded ? "Loading..." : (
          <div className="wallpaper empty">
            <Thing name="chalkbag" />
            <div className="stack tight"><h2>No profile found</h2><p>It needs your profile to match each skill to something you have really done.</p><p><Link href="/profile/" className="btn main">Set up profile</Link></p></div>
          </div>
        )}
      </main>
      <Footer />
    </>
  );

  return (
    <>
      <Header />
      <main className="page stack">
        {error && <p className="say bad" role="alert">{error}</p>}
        {!invited && <SkillTracks />}

        {!plan ? (
          <div className="wallpaper empty">
            <Thing name="brush" />
            <div className="stack tight">
              <h2>{generating ? "Reading your jobs..." : "No plan yet"}</h2>
              <p>It reads every job you have saved, checks what they ask for against what you have done, and gives you steps for each gap, week by week.</p>
              <p>You have {applications.length} saved {applications.length === 1 ? "job" : "jobs"}.{applications.length === 0 && " Add at least one to see what employers ask for most. You can still make a plan from your profile alone."}</p>
              <p><button onClick={generatePlan} className="btn main big" disabled={generating}>{generating ? "Analyzing..." : "Make my first plan"}</button></p>
            </div>
          </div>
        ) : (
          <>
            <section className="panel pad on stack">
              <div className="line apart"><h2>Your next 90 days</h2><button className="btn" onClick={generatePlan} disabled={generating}>{generating ? "Analyzing..." : "Make a new plan"}</button></div>
              <p style={{ fontSize: 20 }}>{plan.result.recommendedFocus}</p>
              <small>Made on {new Date(plan.generatedAt).toLocaleDateString()} from {applications.length} {applications.length === 1 ? "application" : "applications"} and your profile</small>
            </section>

            <dl className="facts panel pad">
              {([["Skills tracked", aggregateStats.total], ["Critical", aggregateStats.critical], ["In progress", aggregateStats.inProgress], ["Completed", aggregateStats.completed], ["Weeks in all", aggregateStats.totalWeeks], ["Done", `${aggregateStats.total > 0 ? Math.round((aggregateStats.completed / aggregateStats.total) * 100) : 0}%`]] as [string, string | number][]).map(([dt, dd]) => <div key={dt}><dt>{dt}</dt><dd>{dd}</dd></div>)}
            </dl>

            <div className="two">
              <section className="panel pad stack tight"><h2><Say climb="You can hold these" chess="You already have these" /></h2><ul className="dots">{plan.result.topStrengths.map((s, i) => <li key={i}>{s}</li>)}</ul></section>
              <section className="panel pad stack tight"><h2>These are missing</h2><ul className="dots">{plan.result.topGaps.map((s, i) => <li key={i}>{s}</li>)}</ul></section>
            </div>

            <div className="chips">
              {([["all", "All"], ["critical", `Critical (${aggregateStats.critical})`], ["high", "High and critical"], ["in-progress", `In progress (${aggregateStats.inProgress})`], ["completed", `Completed (${aggregateStats.completed})`]] as [typeof filter, string][]).map(([key, label]) => (
                <button key={key} className="chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>
              ))}
            </div>

            <div className="two" style={{ alignItems: "start" }}>
              {filteredSkills.map(skill => {
                const stat = statuses[skill.name];
                const completedCount = stat?.completedSteps?.length ?? 0;
                const totalSteps = skill.learningPath.length;
                const stepProgress = totalSteps > 0 ? (completedCount / totalSteps) * 100 : 0;
                const progress = Math.round(Math.min(100, Math.max(0, skill.progressPercent, stepProgress)));
                const isExpanded = expandedSkill === skill.name;
                const currentLevel = stat?.manualLevel ?? skill.currentLevel;

                return (
                  <article key={skill.name} className={`panel stack${isExpanded ? " on span" : ""}`}>
                    <div className="line start" style={{ gap: 18 }}>
                      <Hold paint={PAINT[skill.priority] ?? "chalk"} shape={shapeOf(skill.name)} w={72} h={58} />
                      <div className="grow"><h3>{skill.name}</h3><small>{skill.category}, {skill.priority} priority. Asked for by {skill.demandFromJDs} {skill.demandFromJDs === 1 ? "job" : "jobs"}.</small></div>
                      <h3>{progress}%</h3>
                    </div>
                    <p>From <b>{currentLevel}</b> to <b>{skill.targetLevel}</b> in about {skill.estimatedWeeks} weeks. {completedCount} of {totalSteps} steps done.</p>
                    <div className="fit"><i style={{ "--w": `${progress}%`, width: "100%" } as React.CSSProperties} /></div>
                    <p><small>Next milestone</small><br />{skill.nextMilestone}</p>
                    <p><button className="btn small" onClick={() => setExpandedSkill(isExpanded ? null : skill.name)} aria-expanded={isExpanded}>{isExpanded ? "Hide the steps" : "Show the steps and evidence"}</button> <Link className="btn small" href={`/learn/?skill=${encodeURIComponent(skill.name)}`}>Learn it in your book</Link></p>

                    {isExpanded && (
                      <div className="two">
                        <div className="stack tight">
                          <h3>The steps</h3>
                          <p className="fine">Tick a step when you have done it.</p>
                          {skill.learningPath.map(step => {
                            const isDone = !!stat?.completedSteps?.includes(step.step);
                            return (
                              <label key={step.step} className="well line start" style={{ cursor: "pointer", gap: 14 }}>
                                <input type="checkbox" checked={isDone} onChange={() => { toggleStep(skill.name, step.step); setStatusesState(getStatuses()); }} />
                                <span className="grow" style={isDone ? { textDecoration: "line-through" } : undefined}>{step.action}<br /><small>{step.resource}, {step.weeks} {step.weeks === 1 ? "week" : "weeks"}</small></span>
                              </label>
                            );
                          })}
                        </div>
                        <div className="stack tight">
                          <h3>Evidence from your work</h3>
                          {skill.evidence.length === 0 ? <p>No direct evidence yet. Build something.</p> : skill.evidence.map((e, i) => <div key={i} className="well"><b>{e.source}</b><br />{e.description}</div>)}
                          <h3 style={{ marginTop: 14 }}>Did it get your level wrong?</h3>
                          <div className="chips">
                            {LEVEL_ORDER.map(lvl => (
                              <button key={lvl} className="chip" aria-pressed={currentLevel === lvl} onClick={() => {
                                setStatus(skill.name, { ...stat, manualLevel: lvl, completedSteps: stat?.completedSteps ?? [] });
                                setStatusesState(getStatuses());
                              }}>{lvl}</button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
