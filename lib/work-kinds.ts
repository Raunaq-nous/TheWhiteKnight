// WHAT KIND OF WORK A POSTING IS, AND WHETHER THIS PERSON COULD DO IT FROM
// WHERE THEY ARE. A student is not only looking for "intern" in a title:
// long internships, part-time work, research and a first job all count. A
// remote job counts only if it is open to the person's country. Pure and
// client-safe.

import { COUNTRIES, countriesIn } from "./answer-sheet";
import type { CareerStage } from "./career-plan";

export type WorkKind = "internship" | "long-internship" | "part-time" | "research" | "first-job" | "freelance" | "full-time";
export const WORK_KINDS: { id: WorkKind; label: string; hint: string }[] = [
  { id: "internship", label: "Internship", hint: "Summer or a few months" }, { id: "long-internship", label: "Long internship", hint: "Six months or more" },
  { id: "part-time", label: "Part-time", hint: "Alongside studies or another job" }, { id: "research", label: "Research", hint: "With a lab, university or research team" },
  { id: "first-job", label: "First job", hint: "Graduate and junior roles" }, { id: "freelance", label: "Freelance", hint: "Paid by the project" }, { id: "full-time", label: "Full-time", hint: "" },
];
export const KIND_LABEL = Object.fromEntries(WORK_KINDS.map(k => [k.id, k.label])) as Record<WorkKind, string>;
export const kindsForStage = (s: CareerStage): WorkKind[] => (s === "student" ? ["internship", "long-internship", "part-time", "research", "first-job", "freelance"] : s === "early" ? ["first-job", "full-time", "research", "freelance"] : ["full-time", "freelance"]);
/** The kinds a stage may choose from. */
export const kindChoices = (s: CareerStage) => WORK_KINDS.filter(k => (s === "student" ? k.id !== "full-time" : s === "early" ? true : ["full-time", "part-time", "research", "freelance"].includes(k.id)));

const INTERN = /\b(intern(ship)?s?|co-?op|apprentice(ship)?|industrial placement|placement (year|student))\b/i;
const FIRST = /\b(new ?grad(uate)?s?|graduate|fresher|entry[- ]level|early[- ]careers?|campus|trainee|junior|jr|associate (software|product|data|machine|ai|consultant|analyst|engineer|developer|designer)|engineer (i|1)|developer (i|1)|analyst (i|1)|sde[- ]?(i|1))\b/i;
const RESEARCH = /\b(research (assistant|intern|associate|fellow|trainee|apprentice|student|scholar|resident)|student researcher|(junior|project) (research )?(fellow|associate)|jrf|research role|undergraduate research\w*|ai resident|residency)\b/i;
const PART = /\b(part[- ]?time|working student|werkstudent|student (assistant|job|worker|engineer|developer)|hourly)\b/i;
const FREE = /\b(freelance|freelancer|contractor|bounty|gig|paid project)\b/i;
const LONG = /\b(6|six|7|8|9|10|11|12|twelve|nine)[- ]*(\+|to|-|–)?[- ]*(\d{1,2}[- ]*)?months?\b|\b(year[- ]long|one[- ]year|12-month|off[- ]cycle|industrial placement|placement year)\b/i;

/** Every kind a posting is, from its title, the words around "months", and what the source says about it. */
export function kindsOf(title: string, text = "", hint = ""): WorkKind[] {
  const out = new Set<WorkKind>(), t = `${title} ${hint}`;
  if (INTERN.test(t)) { out.add("internship"); if (LONG.test(title) || (/internship|intern\b/i.test(text) && new RegExp(`(duration|length|period|for|of|internship|intern)[^.]{0,40}(${LONG.source})`, "i").test(text.slice(0, 8000)))) out.add("long-internship"); }
  if (RESEARCH.test(t)) out.add("research");
  if (PART.test(t)) out.add("part-time");
  if (FREE.test(t)) out.add("freelance");
  if (FIRST.test(t) && !out.has("research")) out.add("first-job"); // "Junior Research Fellow" is research
  return [...out];
}

/** The years of experience a posting asks for: the highest figure next to the word, so one strict line counts. Null when it does not say. */
export function yearsAsked(text: string): number | null {
  const found: number[] = [];
  for (const m of text.slice(0, 12_000).matchAll(/(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?)?\s*(?:years?|yrs?)\b([^.;\n]{0,70})/gi)) {
    const before = text.slice(Math.max(0, m.index! - 40), m.index!);
    if (/experience|industry|hands[- ]on|professional|background|working (with|in|on)|building|developing/i.test(`${m[2]} ${before}`) && !/founded|over the (last|past)|history|old\b/i.test(`${before} ${m[2]}`)) found.push(Number(m[1]));
  }
  return found.length ? Math.max(...found) : /\b(no (prior |previous )?experience (is )?(required|needed|necessary)|freshers? (are )?welcome|students? (are )?welcome)\b/i.test(text) ? 0 : null;
}

// ── Where ──
export type Reach = "here" | "remote" | "remote-ask" | "country" | "elsewhere";
export const REACH_LABEL: Record<Reach, string> = { here: "Where you would work", remote: "Remote, open to you", "remote-ask": "Remote, check your country is allowed", country: "Your country, another city", elsewhere: "You would have to move" };
const ANY = /\b(anywhere|worldwide|world-wide|global(ly)?|any ?(where|country|location)|all countries|international)\b/i;
const REGIONS: [RegExp, string[]][] = [
  [/\b(apac|asia[- ]?pacific|asia)\b/i, ["India", "Singapore", "Australia", "Japan", "South Korea", "Hong Kong"]], [/\b(emea)\b/i, ["United Kingdom", "Ireland", "Germany", "France", "Netherlands", "Spain", "Italy", "Switzerland", "Sweden", "Poland", "United Arab Emirates", "Saudi Arabia", "Qatar", "Israel"]],
  [/\b(europe|eu|eea)\b/i, ["Ireland", "Germany", "France", "Netherlands", "Spain", "Italy", "Sweden", "Poland", "United Kingdom", "Switzerland"]], [/\b(north america|americas)\b/i, ["United States", "Canada"]], [/\b(latam|latin america|south america)\b/i, ["Brazil", "Mexico"]], [/\b(middle east|gcc|mena|gulf)\b/i, ["United Arab Emirates", "Saudi Arabia", "Qatar"]],
];
/** The countries a location allows, regions included. */
export const countriesAllowed = (location: string): string[] => [...new Set([...countriesIn(location), ...REGIONS.filter(([re]) => re.test(location)).flatMap(([, c]) => c)])];

export type ReachInput = { location?: string; /** What the source itself says. */ remote?: boolean; places: string[]; wantsRemote: boolean; /** The caller's own city-by-city check. */ here: boolean };
export function reachOf(x: ReachInput): Reach {
  const loc = x.location ?? "", home = [...new Set(x.places.flatMap(countriesIn))];
  const isRemote = x.remote === true || /\bworldwide\b|\banywhere\b/i.test(loc) || /\b(remote|work from home|wfh|distributed|home[- ]based|virtual)\b/i.test(loc);
  if (x.here && !isRemote) return "here";
  if (isRemote && x.wantsRemote) {
    const allowed = countriesAllowed(loc);
    if (ANY.test(loc)) return "remote";
    if (allowed.length) return home.some(c => allowed.includes(c)) ? "remote" : /\bremote\b/i.test(loc) || x.remote ? "remote-ask" : "elsewhere";
    // "Remote" and nothing else: open as far as anyone can tell. A city we do not know says less than that.
    return loc.replace(/\b(remote|work from home|wfh|distributed|home[- ]based|virtual|fully|100%|hybrid|only|friendly)\b/gi, "").replace(/[^a-z]/gi, "") ? "remote-ask" : "remote";
  }
  if (x.here) return "here";
  return home.some(c => countriesIn(loc).includes(c)) ? "country" : "elsewhere";
}
export const REACH_ORDER: Reach[] = ["here", "remote", "country", "remote-ask", "elsewhere"];
export { COUNTRIES };
