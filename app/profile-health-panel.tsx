"use client";

import { useMemo, useState } from "react";
import { getProfile, saveProfile, type Profile } from "../lib/profile";
import { profileHealth, applyHealthFix, type HealthIssue, type HealthIssueKind } from "../lib/profile-health";
import { showToast } from "../lib/toast";

const TITLES: Record<HealthIssueKind, string> = {
  project_kind: "Project kinds to confirm",
  duplicate_engagement: "Same engagement in two places",
  duplicate_line: "Duplicate education or publication lines",
  repeated_phrase: "Repeated phrases",
  missing_data: "Missing data",
  forbidden_term: "Forbidden terms (left off resumes until fixed)",
  em_dash: "EM DASHES (RENDERED AS \", \" ON RESUMES)",
};

/**
 * Profile health (the same list as `npm run check:profile`). Nothing changes
 * until you click a fix: each click is one approval, saved on its own.
 */
export function ProfileHealthPanel({ onChanged }: { onChanged?: (p: Profile) => void }) {
  const [profile, setProfile] = useState<Profile | null>(() => getProfile());
  const [busy, setBusy] = useState<string | null>(null);
  const report = useMemo(() => (profile ? profileHealth(profile) : null), [profile]);
  if (!profile || !report) return null;

  const apply = async (issue: HealthIssue, key: string) => {
    if (!issue.fix) return;
    setBusy(key);
    try {
      const next = applyHealthFix(profile, issue.fix);
      if (await saveProfile(next)) {
        setProfile(next);
        onChanged?.(next);
        showToast(`Saved: ${issue.fixLabel?.toLowerCase() ?? "fix"}`, "ok");
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 16 }}>
      <div className="label" style={{ marginBottom: 8 }}>Profile health: {report.issues.length} ISSUE{report.issues.length === 1 ? "" : "S"}</div>
      <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.9rem", color: "var(--text-tertiary)", marginBottom: 12 }}>
        Nothing changes until you click a fix. Roles, newest first:
      </div>
      <div style={{ fontFamily: "var(--font-mono)", fontSize: "0.9rem", marginBottom: 12, lineHeight: 1.6 }}>
        {report.roles.map(r => (
          <div key={r.id}>{r.company} | {r.title} | {r.dates}{r.current ? " (current)" : ""}{r.excludedFromResume ? " (left off resumes)" : ""}</div>
        ))}
      </div>
      {(Object.keys(TITLES) as HealthIssueKind[]).map(kind => {
        const list = report.issues.filter(i => i.kind === kind);
        if (!list.length) return null;
        return (
          <div key={kind} style={{ marginBottom: 12 }}>
            <div className="label" style={{ fontSize: "0.9rem", color: kind === "forbidden_term" ? "var(--error, #e55)" : "var(--accent)", marginBottom: 4 }}>{TITLES[kind]} ({list.length})</div>
            {list.map((issue, i) => {
              const key = `${kind}-${i}`;
              return (
                <div key={key} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontFamily: "var(--font-mono)", fontSize: "0.9rem", marginBottom: 4 }}>
                  <div style={{ flex: 1, color: "var(--text-secondary)" }}>{issue.message}</div>
                  {issue.fix && (
                    <button className="btn small" style={{ flexShrink: 0 }} disabled={busy === key} onClick={() => apply(issue, key)}>
                      {busy === key ? "Saving..." : issue.fixLabel}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
