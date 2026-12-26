// THE PEOPLE FOR ONE JOB: first the managers who could be hiring, then a
// founder, then people likely to refer (a shared PAST employer or school, the
// same kind of work, the same place). Anyone who has worked at the person's
// current employer is left out: writing to them would mean discussing that
// work. A reason is given only when the public profile shows it. Pure.

import { normalizeName } from "./profile-merge";
import type { Profile } from "./profile";
import { currentEmployers, mentionsCompany } from "./outreach-profile";

export type PersonCard = {
  name: string; title?: string; company: string; linkedinUrl?: string; email?: string; location?: string;
  source: "exa" | "apollo" | "you"; confidence: "high" | "medium" | "low"; snippet?: string;
  history?: { employers: string[]; schools: string[] };
};
export type FoundPerson = PersonCard & { text?: string };
export type RankedPerson = PersonCard & { score: number; reasons: string[]; connection?: string };
export type PeopleSet = {
  /** For a student: whoever runs campus or early-career hiring there. */
  recruiter?: RankedPerson | null;
  hiringManager: RankedPerson | null; otherManagers: RankedPerson[]; founders?: RankedPerson[]; referrals: RankedPerson[];
  /** How many were left out because they have worked at the current employer. */
  leftOut?: number;
  notes: string[]; madeAt: string;
};

export type AddAs = "hiring" | "referral" | "founder";
/** Someone the person found themselves goes first: they know better than a search. */
export function withPerson(set: PeopleSet | null, p: { name: string; title?: string; company: string; email?: string; linkedinUrl?: string }, as: AddAs, now = new Date()): PeopleSet {
  const base: PeopleSet = set ?? { hiringManager: null, otherManagers: [], founders: [], referrals: [], notes: [], madeAt: now.toISOString() };
  const one: RankedPerson = { ...p, source: "you", confidence: "high", score: 100, reasons: ["You added them"] }, not = (x: RankedPerson) => x.name.trim().toLowerCase() !== p.name.trim().toLowerCase();
  const s = { ...base, hiringManager: base.hiringManager && not(base.hiringManager) ? base.hiringManager : null, otherManagers: base.otherManagers.filter(not), founders: (base.founders ?? []).filter(not), referrals: base.referrals.filter(not) };
  if (as === "founder") return { ...s, founders: [one, ...s.founders] };
  if (as === "referral") return { ...s, referrals: [one, ...s.referrals] };
  return { ...s, hiringManager: one, otherManagers: s.hiringManager ? [s.hiringManager, ...s.otherManagers] : s.otherManagers };
}
/** A correction to someone's address, wherever they are in the set. */
export function withAddress(set: PeopleSet, name: string, email: string): PeopleSet {
  const f = <T extends RankedPerson | null | undefined>(p: T): T => (p && p.name === name ? { ...p, email: email || undefined } : p);
  return { ...set, recruiter: f(set.recruiter), hiringManager: f(set.hiringManager), otherManagers: set.otherManagers.map(f), founders: set.founders?.map(f), referrals: set.referrals.map(f) };
}

const SENIOR = /\b(chief|vp|vice president|head|director|founder|co-?founder|general manager|gm|president|partner)\b/i;
const MANAGES = /\b(manager|lead|leader|principal|head|director|vp|vice president|chief)\b/i;
const RECRUITER = /\b(recruit\w*|talent|sourcer|people partner|human resources|hr)\b/i;
const FOUNDER = /\b(co-?founder|founder|ceo|chief executive)\b/i;
const JUNIOR = /\b(intern|student|trainee|apprentice)\b/i;

/** Titles of the person who would run this team, from the role's own words. */
export function managerTitles(role: string): string[] {
  const r = role.toLowerCase();
  const out: string[] = [];
  if (/deploy|forward/.test(r)) out.push("Head of Deployment", "Head of Forward Deployed Engineering", "Director of Deployment Strategy");
  if (/applied ai|architect|solution/.test(r)) out.push("Head of Applied AI", "Director of Solutions", "Head of Solutions Architecture");
  if (/transform|adoption|outcome|success/.test(r)) out.push("Head of AI Transformation", "Head of Customer Success", "Director of AI Outcomes");
  if (/strateg|engagement|consult/.test(r)) out.push("Head of Strategy", "Director of Professional Services", "Head of Engagement Management");
  if (/\b(brand|art director|creative|copy)\b/.test(r)) out.push("Head of Brand", "Creative Director", "Chief Marketing Officer", "Head of Design");
  else if (/design|\bux\b|\bui\b/.test(r)) out.push("Head of Design", "VP Design", "Design Director", "Chief Product Officer");
  if (/software|engineer|developer|backend|frontend|full.?stack|sde/.test(r) && !/deploy|forward|applied ai|solution/.test(r)) out.push("Engineering Manager", "Head of Engineering", "Director of Engineering");
  if (/data|machine learning/.test(r) && !out.length) out.push("Head of Data", "Machine Learning Lead", "Director of Data Science");
  if (/product manager|product management/.test(r)) out.push("Head of Product", "Group Product Manager", "Director of Product");
  const plain = role.replace(/\b(senior|junior|intern(ship)?|trainee|graduate|new grad)\b/gi, "").replace(/\s+/g, " ").trim();
  if (!out.length) out.push(`Head of ${plain}`, `Director ${plain}`);
  return [...new Set([...out, "Regional General Manager"])].slice(0, 6);
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(w => w.length > 3 && !["senior", "manager", "lead", "with", "and", "head"].includes(w)));
const has = mentionsCompany;

/** The past background a stranger could share with this person. */
export function sharedGround(profile: Profile): { employers: string[]; schools: string[]; places: string[] } {
  return {
    // Past employers only: people from the current one are never contacted.
    employers: [...new Set(profile.experience.map(e => e.company.trim()).filter(c => c && !currentEmployers(profile).includes(c)))].slice(0, 5),
    schools: [...new Set((profile.education ?? []).map(e => e.institution.trim()).filter(Boolean))].slice(0, 3),
    places: (profile.location ?? "").split(/[,/]/).map(x => x.trim()).filter(x => x.length > 3),
  };
}

export function rankPeople(people: FoundPerson[], ctx: { profile: Profile; role: string; location?: string; now?: Date }): PeopleSet {
  const ground = sharedGround(ctx.profile);
  const roleWords = words(ctx.role);
  const self = normalizeName(ctx.profile.name ?? "");
  const seen = new Set<string>();
  const avoid = currentEmployers(ctx.profile);
  let leftOut = 0;
  const background = (p: FoundPerson) => [...(p.history?.employers ?? []), ...(p.history?.schools ?? []), p.text ?? "", p.snippet ?? "", p.title ?? ""].join(" | ");
  const unique = people.filter(p => {
    const key = (p.linkedinUrl ?? `${p.name}|${p.company}`).toLowerCase().replace(/\/+$/, "");
    if (seen.has(key) || normalizeName(p.name) === self || JUNIOR.test(p.title ?? "")) return false;
    seen.add(key);
    return true;
  }).filter(p => {
    const from = avoid.some(c => has(background(p), c));
    if (from) leftOut++;
    return !from;
  });
  const overlap = (p: FoundPerson) => [...words(p.title ?? "")].filter(w => roleWords.has(w));
  const strip = ({ text: _text, history: _history, ...p }: FoundPerson): PersonCard => p;
  const jobPlaces = (ctx.location ?? "").split(/[,;/]/).map(x => x.trim()).filter(x => x.length > 3 && !/remote/i.test(x));
  const near = (p: FoundPerson) => jobPlaces.find(x => has(`${p.location ?? ""} ${p.snippet ?? ""}`, x));

  const managers: RankedPerson[] = unique.filter(p => MANAGES.test(p.title ?? "") && !RECRUITER.test(p.title ?? "") && !FOUNDER.test(p.title ?? "")).map(p => {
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

  const student = ctx.profile.stage === "student" || ctx.profile.stage === "early";
  const campus = student ? unique.filter(p => RECRUITER.test(p.title ?? "")).sort((a, b) => Number(/campus|university|early|graduate/i.test(b.title ?? "")) - Number(/campus|university|early|graduate/i.test(a.title ?? "")))[0] : undefined;
  const recruiter: RankedPerson | null = campus ? { ...strip(campus), score: 40, reasons: [`${campus.title}: runs or works on hiring there`] } : null;
  const founders: RankedPerson[] = unique.filter(p => FOUNDER.test(p.title ?? "")).slice(0, 2).map(p => ({ ...strip(p), score: 50, reasons: [`${p.title}: write only with a problem worth their time`] }));
  const taken = new Set([...managers.slice(0, 3), ...founders].map(p => p.name));

  const referrals: RankedPerson[] = unique.filter(p => !taken.has(p.name) && !RECRUITER.test(p.title ?? "")).map(p => {
    const text = background(p);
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
  }).filter(p => p.score >= 15).sort((a, b) => b.score - a.score).slice(0, 2);

  const notes: string[] = [];
  if (!hiringManager) notes.push("No clear hiring manager was found: check the posting for a name, or search by title below.");
  if (leftOut) notes.push(`${leftOut} ${leftOut === 1 ? "person was" : "people were"} left out for having worked at your current employer.`);
  if (avoid.length && [...managers.slice(0, 3), ...founders, ...referrals].some(r => !unique.find(u => u.name === r.name)?.history)) notes.push(`Some profiles showed no work history: look for ${avoid[0]} on their page before writing.`);
  if (referrals.length && !referrals.some(r => r.connection)) notes.push("Nobody found shares an employer or school with you, so these are warm at best: ask a question before asking for a referral.");
  return { hiringManager, otherManagers: managers.filter(m => m !== hiringManager).slice(0, 2), founders, ...(recruiter ? { recruiter } : {}), referrals, leftOut, notes, madeAt: (ctx.now ?? new Date()).toISOString() };
}

/** LinkedIn people searches for the person to open by hand (the app never fetches LinkedIn). */
export function manualPeopleSearches(company: string, profile: Profile): { label: string; url: string }[] {
  const g = sharedGround(profile);
  const link = (q: string) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`;
  return [...new Set([...g.employers.slice(0, 3), ...g.schools.slice(0, 2)])].map(x => ({ label: `${company} + ${x}`, url: link(`"${company}" "${x}"`) }));
}
