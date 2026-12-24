"use client";

import { useState } from "react";
import { getProfile, saveProfile } from "../lib/profile";

export type ProfileSuggestion = {
  type: "skill" | "certification" | "achievement" | "voice_note";
  description: string;
  value: string;
};

type Props = {
  suggestions: ProfileSuggestion[];
  onDismiss: () => void;
};

function typeLabel(type: ProfileSuggestion["type"]): string {
  switch (type) {
    case "skill": return "Skill";
    case "certification": return "Cert";
    case "achievement": return "Achievement";
    case "voice_note": return "Preference";
  }
}

function applyToProfile(s: ProfileSuggestion) {
  const profile = getProfile();
  if (!profile) return;

  if (s.type === "skill") {
    // Append to existing "Other" skills category, or add one
    const updated = { ...profile.skills };
    const otherKey = Object.keys(updated).find(k => k.toLowerCase().includes("other")) ?? "Other";
    if (updated[otherKey]) {
      updated[otherKey] = updated[otherKey].includes(s.value)
        ? updated[otherKey]
        : `${updated[otherKey]}, ${s.value}`;
    } else {
      updated[otherKey] = s.value;
    }
    saveProfile({ ...profile, skills: updated });

  } else if (s.type === "certification") {
    const newCert = {
      id: Math.random().toString(36).slice(2, 9),
      name: s.value,
      issuer: "",
      date: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
      relevance: "",
    };
    saveProfile({ ...profile, certifications: [...(profile.certifications ?? []), newCert] });

  } else {
    // achievement or voice_note — append to voiceNotes
    const prefix = s.type === "achievement" ? "Achievement" : "Note";
    const addition = `\n\n${prefix}: ${s.value}`;
    saveProfile({ ...profile, voiceNotes: (profile.voiceNotes ?? "") + addition });
  }
}

export function ProfileEnrichmentBanner({ suggestions, onDismiss }: Props) {
  const [dismissed, setDismissed] = useState<Set<number>>(new Set());
  const [accepted, setAccepted] = useState<Set<number>>(new Set());

  const active = suggestions.filter((_, i) => !dismissed.has(i) && !accepted.has(i));

  if (active.length === 0) return null;

  const handleAccept = (i: number) => {
    applyToProfile(suggestions[i]);
    setAccepted(prev => new Set([...prev, i]));
    if (active.length === 1) onDismiss();
  };

  const handleSkip = (i: number) => {
    setDismissed(prev => new Set([...prev, i]));
    if (active.length === 1) onDismiss();
  };

  return (
    <section className="panel on stack tight" style={{ marginBottom: 26 }}>
      <div className="line apart"><h3>New facts about you ({active.length})</h3><button className="btn small" onClick={onDismiss}>Dismiss all</button></div>
      <ul className="rows">
        {suggestions.map((s, i) => dismissed.has(i) || accepted.has(i) ? null : (
          <li key={i} className="line apart">
            <div className="grow"><span className="tag">{typeLabel(s.type)}</span> {s.description}<br /><b>&quot;{s.value}&quot;</b></div>
            <button className="btn small main" onClick={() => handleAccept(i)}>Add to profile</button>
            <button className="btn small" onClick={() => handleSkip(i)}>Skip</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
