"use client";

import { useState } from "react";
import { getProfile } from "../lib/profile";
import { updateApplication, type Application } from "../lib/store";
import { detectResumeArchetypeDetailed, resolveYearsClaim, type ResumeArchetype } from "../lib/resume-archetype";

/**
 * The years of experience this job's resume states (docs/MASTER-PROFILE-SPEC.md
 * Part 3), chosen by code from the career track and archetype, with the
 * reason, and an override for this application only.
 */
export function YearsClaimBox({ app, archetypeChoice, onChanged }: { app: Application; archetypeChoice?: ResumeArchetype; onChanged: (changes: Partial<Application>) => void }) {
  const profile = getProfile();
  const [draft, setDraft] = useState(app.yearsOverride ?? "");
  if (!profile) return null;
  const archetype = detectResumeArchetypeDetailed(profile, app, archetypeChoice).archetype;
  const claim = resolveYearsClaim(profile, app, archetype);
  const save = (value: string | null) => {
    updateApplication(app.id, { yearsOverride: value });
    onChanged({ yearsOverride: value });
    setDraft(value ?? "");
  };
  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 16, marginBottom: 16, fontFamily: "var(--font-mono)", fontSize: "0.75rem" }}>
      <div className="label" style={{ marginBottom: 6 }}>YEARS OF EXPERIENCE ON THIS RESUME</div>
      <div style={{ color: "var(--text-primary)", marginBottom: 4 }}><strong>{claim.years} years</strong></div>
      <div style={{ color: "var(--text-tertiary)", marginBottom: 8 }}>Because: {claim.reason}.</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Override, e.g. 10+"
          style={{ width: 140, padding: 6, background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "inherit", borderRadius: 4 }} />
        <button className="btn" style={{ fontSize: "0.625rem", padding: "4px 10px" }} disabled={!draft.trim() || draft.trim() === (app.yearsOverride ?? "")} onClick={() => save(draft.trim())}>OVERRIDE</button>
        {app.yearsOverride && <button className="btn" style={{ fontSize: "0.625rem", padding: "4px 10px" }} onClick={() => save(null)}>USE THE TABLE</button>}
      </div>
    </div>
  );
}
