// PROJECTS THAT COULD USE THIS PERSON'S HELP, and the researcher or maintainer
// behind each. Rules decide what is alive, open and answering; the model only
// matches it to the person and must quote both sides. Pure and client-safe.

export const HELP_KINDS = ["code", "data", "research", "design", "writing", "translation", "testing", "teaching", "strategy", "legal"] as const;
export type HelpKind = (typeof HELP_KINDS)[number];
export const HELP_LABEL: Record<HelpKind, string> = { code: "Code", data: "Data", research: "Research", design: "Design", writing: "Writing and docs", translation: "Translation", testing: "Testing", teaching: "Teaching", strategy: "Strategy and partners", legal: "Legal review" };

/** Someone who put their name to the work in public. No address is kept here. */
export type Person = { name: string; at?: string; country?: string; orcid?: string; /** Why this person: "Contact person for the software". */ role: string };
/** Something the project itself asked for, in its own words. */
export type Need = { id: string; text: string; url: string; date: string | null };
export type Project = {
  id: string; name: string; about: string; url: string; repo?: string; person?: Person; foundIn: string; sourceUrl: string; topics: string[];
  license?: string | null; stars?: number; pushedAt?: string | null; archived?: boolean;
  /** People outside the team whose work was merged lately; null: not known. */
  outsiders?: number | null; needs: Need[]; guide?: { url: string; ai?: "asks" | "refuses" } | null;
  date?: string | null;
};
export type Match = { fit: number; help: HelpKind; how: string; yours: string; needId: string | null; first: string };
export type Suggestion = Project & { match: Match; score: number; reasons: string[] };
export type HelpState = "saved" | "writing" | "helping" | "hidden";
export type HelpMine = { state: HelpState; at: string; project: Suggestion; message?: { draft: string; toCheck: string[] } };

const DAY = 86_400_000;
export const daysSince = (d: string | null | undefined, now: Date): number | null => { const t = new Date(d ?? "").getTime(); return Number.isNaN(t) ? null : Math.max(0, Math.floor((now.getTime() - t) / DAY)); };

/** "github.com/a/b/tree/main" and "https://github.com/A/B.git" are one project. */
export function repoOf(url: string | null | undefined): string | null {
  const m = (url ?? "").match(/(github\.com|gitlab\.com|codeberg\.org)\/([\w.-]+)\/([\w.-]+)/i);
  if (!m || /^(topics|orgs|features|search|about|sponsors|marketplace)$/i.test(m[2])) return null;
  return `${m[1].toLowerCase()}/${m[2]}/${m[3].replace(/\.git$/i, "").replace(/[.]+$/, "")}`;
}
export const isGithub = (repo: string | undefined | null): repo is string => !!repo?.startsWith("github.com/");

/** One entry for one project, the fullest of what each source said. */
export function mergeProjects(all: Project[]): Project[] {
  const by = new Map<string, Project>();
  for (const p of all) {
    const k = (p.repo ?? p.url).toLowerCase(), had = by.get(k);
    if (!had) { by.set(k, p); continue; }
    // A named contact person beats an author; an author beats nobody.
    const rank = (x?: Person) => (!x ? 0 : /contact/i.test(x.role) ? 3 : x.at ? 2 : 1);
    by.set(k, { ...had, ...Object.fromEntries(Object.entries(p).filter(([key, v]) => v != null && (had as Record<string, unknown>)[key] == null)), person: rank(p.person) > rank(had.person) ? p.person : had.person, about: p.about.length > had.about.length ? p.about : had.about, topics: [...new Set([...had.topics, ...p.topics])].slice(0, 12), needs: [...had.needs, ...p.needs.filter(n => !had.needs.some(h => h.url === n.url))] });
  }
  return [...by.values()];
}

/** Alive, open and reachable. What is not known does not count against it; what is known and bad does. */
export function usable(p: Project, now: Date): boolean {
  if (p.archived || p.license === "") return false;
  const quiet = daysSince(p.pushedAt, now);
  if (quiet !== null && quiet > 240) return false;
  if (isGithub(p.repo) && p.stars === undefined) return false; // the page is gone or private
  return !!p.name && !!p.about && /^https:\/\//.test(p.url);
}

/** 0 to 100: the fit counts most; then whether outsiders get anywhere, whether help was asked for, and whether one person matters there. */
export function scoreOf(p: Project, fit: number, asked: boolean, now: Date): { score: number; reasons: string[] } {
  const reasons: string[] = []; let s = Math.max(0, Math.min(100, fit)) * 0.5;
  if (p.outsiders) { s += Math.min(22, 8 + p.outsiders * 2); reasons.push(`${p.outsiders} ${p.outsiders === 1 ? "person" : "people"} from outside had work accepted in six months`); }
  if (asked) { s += 16; reasons.push("They asked for this"); } else if (p.needs.length) s += 6;
  const quiet = daysSince(p.pushedAt, now);
  if (quiet !== null && quiet <= 45) { s += 6; reasons.push(quiet < 2 ? "Worked on this week" : `Last worked on ${quiet} days ago`); } else if (quiet !== null && quiet > 120) s -= 6;
  if (p.person?.at) { s += 6; } else if (p.person) s += 3;
  if (p.stars !== undefined) { if (p.stars >= 15 && p.stars <= 4000) s += 4; else if (p.stars > 20_000) s -= 8; else if (p.stars < 3 && !p.person?.at) s -= 6; }
  if (p.guide) { s += 4; reasons.push("Has a guide for new contributors"); }
  if (p.guide?.ai === "refuses") reasons.push("Says no to AI-written work: do it by hand");
  return { score: Math.round(Math.max(0, Math.min(100, s))), reasons };
}

const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The words the model says are the person's must really be in their profile. */
export const isTheirs = (quote: string, facts: string) => flat(quote).split(" ").length >= 2 && flat(facts).includes(flat(quote));

/** The best, without one university or owner filling the list. */
export function pickHelp(all: Suggestion[], n = 12): Suggestion[] {
  const out: Suggestion[] = [], count = new Map<string, number>();
  for (const s of [...all].sort((a, b) => b.score - a.score)) { const k = (s.person?.at || s.repo?.split("/")[1] || s.name).toLowerCase(), c = count.get(k) ?? 0; if (c < 2 && out.length < n) { out.push(s); count.set(k, c + 1); } }
  return out;
}
