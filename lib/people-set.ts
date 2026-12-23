// THE PEOPLE FOR ONE JOB: the likely hiring manager and the two or three
// people most likely to refer. Ranked by what makes someone say yes: shared
// employer, shared school, same kind of work, same place. A reason is given
// only when it is visible in the person's public profile text. Pure.

import { normalizeName } from "./profile-merge";
import type { Profile } from "./profile";

export type PersonCard = {
  name: string; title?: string; company: string; linkedinUrl?: string; email?: string; location?: string;
  source: "exa" | "apollo"; confidence: "high" | "medium" | "low"; snippet?: string;
};
export type FoundPerson = PersonCard & { text?: string };
export type RankedPerson = PersonCard & { score: number; reasons: string[]; connection?: string };
export type PeopleSet = { hiringManager: RankedPerson | null; otherManagers: RankedPerson[]; referrals: RankedPerson[]; notes: string[]; madeAt: string };

const SENIOR = /\b(chief|vp|vice president|head|director|founder|co-?founder|general manager|gm|president|partner)\b/i;
const MANAGES = /\b(manager|lead|leader|principal|head|director|vp|vice president|chief)\b/i;
const RECRUITER = /\b(recruit\w*|talent|sourcer|people partner|human resources|hr)\b/i;
const JUNIOR = /\b(intern|student|trainee|apprentice)\b/i;

/** Titles of the person who would run this team, from the role's own words. */
export function managerTitles(role: string): string[] {
  const r = role.toLowerCase();
  const out: string[] = [];
  if (/deploy|forward/.test(r)) out.push("Head of Deployment", "Head of Forward Deployed Engineering", "Director of Deployment Strategy");
  if (/applied ai|architect|solution/.test(r)) out.push("Head of Applied AI", "Director of Solutions", "Head of Solutions Architecture");
  if (/transform|adoption|outcome|success/.test(r)) out.push("Head of AI Transformation", "Head of Customer Success", "Director of AI Outcomes");
  if (/strateg|engagement|consult/.test(r)) out.push("Head of Strategy", "Director of Professional Services", "Head of Engagement Management");
  if (!out.length) out.push(`Head of ${role}`, `Director ${role}`);
  return [...new Set([...out, "Regional General Manager"])].slice(0, 6);
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(w => w.length > 3 && !["senior", "manager", "lead", "with", "and", "head"].includes(w)));
const has = (text: string, name: string) => {
  const n = normalizeName(name).replace(/\s+and$/, "");
  return n.length > 3 && ` ${normalizeName(text)} `.includes(` ${n} `);
};

/** The background a stranger could share with this person. */
export function sharedGround(profile: Profile): { employers: string[]; schools: string[]; places: string[] } {
  return {
    employers: [...new Set(profile.experience.map(e => e.company.trim()).filter(Boolean))].slice(0, 5),
    schools: [...new Set((profile.education ?? []).map(e => e.institution.trim()).filter(Boolean))].slice(0, 3),
    places: (profile.location ?? "").split(/[,/]/).map(x => x.trim()).filter(x => x.length > 3),
  };
}

export function rankPeople(people: FoundPerson[], ctx: { profile: Profile; role: string; location?: string; now?: Date }): PeopleSet {
  const ground = sharedGround(ctx.profile);
  const roleWords = words(ctx.role);
  const self = normalizeName(ctx.profile.name ?? "");
  const seen = new Set<string>();
  const unique = people.filter(p => {
    const key = (p.linkedinUrl ?? `${p.name}|${p.company}`).toLowerCase().replace(/\/+$/, "");
    if (seen.has(key) || normalizeName(p.name) === self || JUNIOR.test(p.title ?? "")) return false;
    seen.add(key);
    return true;
  });
  const overlap = (p: FoundPerson) => [...words(p.title ?? "")].filter(w => roleWords.has(w));
  const strip = ({ text: _text, ...p }: FoundPerson): PersonCard => p;
  const jobPlaces = (ctx.location ?? "").split(/[,;/]/).map(x => x.trim()).filter(x => x.length > 3 && !/remote/i.test(x));
  const near = (p: FoundPerson) => jobPlaces.find(x => has(`${p.location ?? ""} ${p.snippet ?? ""}`, x));

  const managers: RankedPerson[] = unique.filter(p => MANAGES.test(p.title ?? "") && !RECRUITER.test(p.title ?? "")).map(p => {
    const reasons: string[] = [];
    let score = SENIOR.test(p.title ?? "") ? 30 : 15;
    const same = overlap(p);
    if (same.length) { score += 15 * Math.min(3, same.length); reasons.push(`title shares "${same.slice(0, 3).join(", ")}" with the role`); }
    if (/\b(chief|president|founder)\b/i.test(p.title ?? "")) score -= 15; // too senior to run the team directly
    const place = near(p);
    if (place) { score += 15; reasons.push(`based in ${place}`); }
    if (p.confidence === "low") score -= 15;
    if (p.email) score += 3;
    return { ...strip(p), score, reasons: reasons.length ? reasons : [`leads a team at ${p.company}`] };
  }).sort((a, b) => b.score - a.score);
  const hiringManager = managers[0]?.score >= 30 ? managers[0] : null;

  const referrals: RankedPerson[] = unique.filter(p => p.linkedinUrl !== hiringManager?.linkedinUrl || !hiringManager?.linkedinUrl).filter(p => p.name !== hiringManager?.name && !RECRUITER.test(p.title ?? "")).map(p => {
    const text = `${p.text ?? ""} ${p.snippet ?? ""}`;
    const reasons: string[] = [];
    let score = 0;
    let connection: string | undefined;
    // A shared employer or school only counts when it is not the target company itself.
    const employer = ground.employers.find(e => !has(p.company, e) && has(text, e));
    if (employer) { score += 60; connection = `both worked at ${employer}`; reasons.push(connection); }
    const school = ground.schools.find(x => has(text, x));
    if (school) { score += 30; connection = connection ? `${connection}, and both studied at ${school}` : `both studied at ${school}`; reasons.push(`both studied at ${school}`); }
    const same = overlap(p);
    if (same.length) { score += 10 + 5 * Math.min(2, same.length); reasons.push(`does the same kind of work (${same.slice(0, 2).join(", ")})`); }
    const place = near(p);
    if (place) { score += 10; reasons.push(`based in ${place}`); }
    if (/\b(chief|president|founder|vp|vice president)\b/i.test(p.title ?? "")) score -= 15;
    if (p.confidence === "low") score -= 15;
    return { ...strip(p), score, reasons, ...(connection ? { connection } : {}) };
  }).filter(p => p.score >= 15).sort((a, b) => b.score - a.score).slice(0, 3);

  const notes: string[] = [];
  if (!hiringManager) notes.push("No clear hiring manager was found: check the posting for a name, or search by title below.");
  if (referrals.length < 2) notes.push(`Only ${referrals.length} likely referral${referrals.length === 1 ? "" : "s"} found in public profiles: use the LinkedIn links below to look yourself.`);
  const now = ctx.profile.experience.find(e => e.current)?.company;
  if (now && referrals.some(r => r.connection?.includes(`worked at ${now}`))) notes.push(`Someone below shares your current employer, ${now}: they may still know your colleagues, so choose what you tell them.`);
  if (referrals.length && !referrals.some(r => r.connection)) notes.push("Nobody found shares an employer or school with you, so these are warm at best: ask a question before asking for a referral.");
  return { hiringManager, otherManagers: managers.filter(m => m !== hiringManager).slice(0, 3), referrals, notes, madeAt: (ctx.now ?? new Date()).toISOString() };
}

/** LinkedIn people searches for the person to open by hand (the app never fetches LinkedIn). */
export function manualPeopleSearches(company: string, profile: Profile): { label: string; url: string }[] {
  const g = sharedGround(profile);
  const link = (q: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`;
  return [...g.employers.slice(0, 3), ...g.schools.slice(0, 2)].map(x => ({ label: `${company} + ${x}`, url: link(`"${company}" "${x}"`) }));
}
