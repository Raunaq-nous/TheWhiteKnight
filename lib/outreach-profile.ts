// What a stranger at another company may be told. The person's CURRENT
// employer is left out: its name, its bullets and the tools built there. A
// message to an outsider must not disclose that work, and people who worked
// there are not contacted (lib/people-set.ts). Pure and client-safe.

import { normalizeName } from "./profile-merge";
import type { Profile } from "./profile";

const isNow = (e: Profile["experience"][number]) => e.current === true || /\b(present|current|now)\b/i.test(e.tenure ?? "");

/** The current employer's name(s). */
export function currentEmployers(profile: Pick<Profile, "experience">): string[] {
  return [...new Set((profile.experience ?? []).filter(isNow).map(e => e.company.trim()).filter(Boolean))];
}

/** "Bain & Company", "Bain and Company" and "Bain" are one name; matched as whole words. */
export function mentionsCompany(text: string, company: string): boolean {
  const n = normalizeName(company).replace(/\s+and$/, "");
  return n.length > 2 && ` ${normalizeName(text)} `.includes(` ${n} `);
}

export function outreachProfile(profile: Profile): Profile {
  const now = currentEmployers(profile);
  if (!now.length) return profile;
  const names = (t: string | null | undefined) => !!t && now.some(c => mentionsCompany(t, c));
  const clean = (t: string) => t.split(/\n/).filter(l => !names(l)).join("\n");
  return {
    ...profile,
    headline: names(profile.headline) ? "" : profile.headline,
    experience: profile.experience.map(e => (now.includes(e.company.trim())
      ? { ...e, company: "(current employer: never name it, and never describe the work there)", bullets: "", location: "" }
      : { ...e, bullets: clean(e.bullets) })),
    projects: (profile.projects ?? []).filter(p => !names(p.employer) && !names(`${p.name} ${p.description} ${p.outcomes ?? ""}`)),
  };
}
