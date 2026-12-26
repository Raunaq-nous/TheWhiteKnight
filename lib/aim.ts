// WHERE TO AIM. Most jobs are talked about before they are posted, so a person
// also works the other way round: what they are good for on one page, two or
// three kinds of company that need it, the companies by name, a few they leave
// out and why, and a way in to each. The list is shown to people who know the
// field, and their answers make it better. Pure and client-safe; the messages
// here are written without any AI, so they cost nothing.
import { mentionsCompany } from "./outreach-profile";
import type { Contact } from "./contacts-store";

export type OnePage = { line: string; strongest: string[]; jobs: string[]; /** Each rests on words from the profile. */ proof: { text: string; from: string }[]; roles: string[]; notFor: string[]; blurb: string; headline: string; about: string; madeAt: string };
export const RATINGS = [["need", "They have the problem you solve"], ["strength", "You are unusually good at it"], ["proof", "You can show it"], ["energy", "You would enjoy it there"], ["reach", "You can get to the people"]] as const;
export type Rating = (typeof RATINGS)[number][0];
export const WAYS = { intro: "Through people you know", direct: "Writing to them yourself", recruiter: "Recruiters", events: "Events and groups", public: "Work you show in public" } as const;
export type Way = keyof typeof WAYS;
export type Group = { id: string; name: string; role: string; why: string[]; mustHave: string[]; filters: string; ways: Way[]; rate: Partial<Record<Rating, number>> };
export const STAGES_AIM = { new: "Not started", way: "You have a way in", asked: "You asked or wrote", talked: "First talk held", ongoing: "Still talking", role: "About a role", closed: "Closed" } as const;
export type AimStage = keyof typeof STAGES_AIM;
export type Target = { id: string; company: string; website?: string; group: string; why: string; tier: "A" | "B" | "C"; stage: AimStage; /** Something that changed there: the reason to write now. */ news?: string; note?: string; from: "you" | "suggested" | string; hiring?: boolean; /** Left out for now. */ out?: { reason: string; unless?: string }; addedAt: string };
export type Version = { n: number; at: string; added: string[]; removed: string[] };
export type Aim = { page: OnePage | null; groups: Group[]; list: Target[]; versions: Version[]; done: string[] };
export const EMPTY: Aim = { page: null, groups: [], list: [], versions: [], done: [] };
export const MOST_GROUPS = 3, MOST_LIST = 120, MOST_OUT = 8;

export const inList = (a: Aim) => a.list.filter(t => !t.out), leftOut = (a: Aim) => a.list.filter(t => t.out);
export const versionOf = (a: Aim) => a.versions.at(-1)?.n ?? 0;
/** A new version when the names on it changed since the last one. */
export function newVersion(a: Aim, now = new Date()): Aim {
  const names = inList(a).map(t => t.company), last = a.versions.at(-1), before = new Set<string>();
  for (const v of a.versions) { v.added.forEach(n => before.add(n)); v.removed.forEach(n => before.delete(n)); }
  const added = names.filter(n => !before.has(n)), removed = [...before].filter(n => !names.includes(n));
  return last && !added.length && !removed.length ? a : { ...a, versions: [...a.versions, { n: (last?.n ?? 0) + 1, at: now.toISOString(), added, removed }].slice(-20) };
}
// ─── People ─────────────────────────────────────────────────────────────────
export const KNOWS = { connector: "Knows people there", decides: "Decides who is hired", recruiter: "Recruiter", peer: "Does similar work", adviser: "Gives good advice" } as const;
export type Knows = keyof typeof KNOWS;
export type Talk = { at: string; how: "call" | "met" | "email" | "event"; learned: string; promised: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() || mentionsCompany(a, b) || mentionsCompany(b, a);
/** Who can get them into a company: people who work there first, then those who said they can open it. */
export function waysIn(t: Target, people: Contact[]): Contact[] {
  const there = people.filter(p => p.company && same(p.company, t.company)), can = people.filter(p => !there.includes(p) && p.opens?.some(o => same(o, t.company)));
  return [...there, ...can];
}
const DAY = 86_400_000;
export type Week = { due: Contact[]; drifting: Contact[]; intros: Contact[]; noWay: Target[]; showList: Contact[] };
/** What a half hour once a week should look at. */
export function week(people: Contact[], a: Aim, now = new Date(), reached: Set<string> = new Set()): Week {
  const soon = new Date(now.getTime() + 7 * DAY).toISOString().slice(0, 10), v = versionOf(a), talked = (p: Contact) => !!p.talks?.length || !!p.lastContactedAt;
  return {
    due: people.filter(p => p.nextTouch && p.nextTouch <= soon).sort((x, y) => x.nextTouch!.localeCompare(y.nextTouch!)),
    drifting: people.filter(p => talked(p) && !p.nextTouch && !p.done && !reached.has(p.id)),
    intros: people.filter(p => p.introducedBy && !talked(p)),
    noWay: inList(a).filter(t => t.tier !== "C" && (t.stage === "new" || t.stage === "way") && !waysIn(t, people).length).slice(0, 10),
    showList: v ? people.filter(p => (p.knows === "connector" || p.knows === "adviser" || p.knows === "recruiter") && (p.sawList ?? 0) < v) : [],
  };
}
// ─── Words ──────────────────────────────────────────────────────────────────
const HARSH = /\b(toxic|mess|terrible|awful|hate|stupid|idiots?|dysfunctional|beneath|worst|useless|incompetent|arrogant|clueless|joke|crooks?|liars?|bad (?:boss|ceo|culture|management|people|company))\b/i;
/** A reason for leaving a company out is seen by others: it is about fit, scope, place or time, never about people. */
export const harsh = (reason: string): boolean => HARSH.test(reason);

export function listText(a: Aim, name: string, opts: { out?: boolean } = {}): string {
  const v = a.versions.at(-1), groups = a.groups.map(g => { const l = inList(a).filter(t => t.group === g.id).sort((x, y) => x.tier.localeCompare(y.tier) || x.company.localeCompare(y.company)); return l.length ? `${g.name.toUpperCase()}\n${g.role ? `Looking for: ${g.role}\n` : ""}${l.map(t => `  ${t.company}${t.why ? `: ${t.why}` : ""}`).join("\n")}` : ""; }).filter(Boolean);
  const rest = inList(a).filter(t => !a.groups.some(g => g.id === t.group)), out = leftOut(a).filter(t => !harsh(t.out!.reason));
  return [`${name ? `${name}: ` : ""}companies I would like to work with${v ? `, version ${v.n}, ${v.at.slice(0, 10)}` : ""}`, ...groups, ...(rest.length ? [`OTHERS\n${rest.map(t => `  ${t.company}${t.why ? `: ${t.why}` : ""}`).join("\n")}`] : []), ...(opts.out && out.length ? [`LOOKED AT, NOT FOR NOW\n${out.map(t => `  ${t.company}: ${t.out!.reason}${t.out!.unless ? ` (would look again if ${t.out!.unless})` : ""}`).join("\n")}`] : [])].join("\n\n");
}
export const NOTES = { list: "Ask what they think of your list", recruiter: "Tell a recruiter where you fit", start: "Start a talk before there is a job", thanks: "Thank them, with what you will do", intro: "Ask for the introduction they offered", link: "Send one useful link", page: "Ask if your page is clear" } as const;
export type NoteKind = keyof typeof NOTES;
const kinds = (a: Aim) => a.groups.map(g => g.name.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())).slice(0, MOST_GROUPS), and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const firstOf = (n?: string) => n?.trim().split(/\s+/)[0] || "[First Name]", low = (s: string) => s.trim().replace(/[.\s]+$/, "").replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase());

/** The one page as plain words, for a friend, a recruiter or a file. */
export function pageText(a: Aim): string {
  const p = a.page; if (!p) return "";
  const part = (h: string, l: string[]) => (l.length ? `${h}\n${l.map(x => `  ${x}`).join("\n")}` : "");
  return [p.line, part("WHERE I AM STRONGEST", p.strongest), part("WHAT GETS DONE", p.jobs), part("PROOF", p.proof.map(x => x.text)), part("ROLES THAT FIT", p.roles), part("NOT FOR ME", p.notFor)].filter(Boolean).join("\n\n");
}
/** Plain starting messages. Only what the person wrote themselves is in them, so there is nothing to invent. */
export function note(kind: NoteKind, a: Aim, x: { me: string; to?: string; target?: Target; talk?: Talk; added?: string[]; removed?: string[]; first?: string[]; intro?: { name: string; company?: string }; link?: string; why?: string }): string {
  const hi = `Hi ${firstOf(x.to)},`, by = `\n\n${x.me.split(" ")[0] || x.me}`, where = and(kinds(a)), n = inList(a).length, blurb = a.page?.blurb?.trim() ?? "", proof = a.page?.proof[0]?.text ?? "";
  if (kind === "list") return `Subject: Would you look over my list?\n\n${hi}\n\nI am being deliberate about my next move. I have listed ${n || "the"} companies where I think I would be useful${where ? `: ${where}` : ""}.\n\nWhat do you think of this list? I would like to hear what is missing, what you would cross off, and which three you would start with.\n\nThe list is below. If a short call is easier than writing, 15 minutes any day next week would be great.${by}${n ? `\n\n\n${listText(a, "", { out: true })}` : ""}`;
  if (kind === "recruiter") return `Subject: Where I fit, in case it helps\n\n${hi}\n\n${blurb || "[Two sentences on what you do best.]"}\n\nTo make it easy to place me: I am looking at ${where || "[the kinds of company]"}${a.page?.roles.length ? `, as ${and(a.page.roles.slice(0, 2))}` : ""}.${a.page?.notFor.length ? ` Not a fit: ${low(a.page.notFor[0])}.` : ""}\n\nAre you working on anything close to that? I can send my list of companies on one page if it helps.${by}`;
  if (kind === "start") return `Subject: ${x.target?.news ? `${x.target.company}: ${low(x.target.news).slice(0, 60)}` : `A question about ${x.target?.company ?? "[the company]"}`}\n\n${hi}\n\n${x.target?.news ? `I saw this about ${x.target.company}: ${low(x.target.news)}.` : `[What changed at ${x.target?.company ?? "the company"} that made you write now.]`} ${proof ? `I have worked on something close to it: ${low(proof)}.` : "[One thing you did that is close to it.]"}\n\nI am not writing about a vacancy. I would like to understand what is hardest about it for you right now, and I am glad to share what worked and what did not. Would 15 minutes suit you in the next two weeks?${by}`;
  if (kind === "thanks") return `Subject: Thank you, and what I will do\n\n${hi}\n\nThank you for your time.${x.talk?.learned ? ` What stayed with me: ${low(x.talk.learned)}.` : ""}\n\n${[x.added?.length ? `I am adding ${and(x.added)}.` : "", x.removed?.length ? `I am taking off ${and(x.removed)}.` : "", x.first?.length ? `I will start with ${and(x.first)}.` : ""].filter(Boolean).join("\n") || "[What you will do because of the talk.]"}${x.talk?.promised ? `\n\nI promised to ${low(x.talk.promised)}, and I will.` : ""}${x.intro ? `\n\nYou kindly offered to introduce me to ${x.intro.name}${x.intro.company ? ` at ${x.intro.company}` : ""}. Here are two lines you can pass on:\n\n${blurb || "[Two sentences on what you do best.]"}` : ""}${by}`;
  if (kind === "intro") return `Subject: The introduction to ${x.intro?.name ?? "[name]"}\n\n${hi}\n\nIf you are still happy to introduce me to ${x.intro?.name ?? "[name]"}${x.intro?.company ? ` at ${x.intro.company}` : ""}, here are two lines you can pass on as they are:\n\n${blurb || "[Two sentences on what you do best.]"}\n\nNo hurry, and no problem at all if the time is not right.${by}`;
  if (kind === "page") return `Subject: Is this clear?\n\n${hi}\n\nI am trying to say in a few lines what I am good for. You know my work, so I would trust your answer:\n\n${pageText(a) || "[Your page]"}\n\nWhat is most convincing? What is unclear, or could be said of anyone? And how would you put it in one sentence?${by}`;
  return `Subject: This made me think of you\n\n${hi}\n\n${x.link || "[The link]"}\n\n${x.why || "[One or two sentences: why it matters for them.]"}\n\nNo need to answer.${by}`;
}
/** Parts still to be filled in by hand: shown as warnings, so none is sent by mistake. */
export const blanks = (t: string): string[] => [...new Set(t.match(/\[[^\]\n]{3,90}\]/g) ?? [])].map(b => `Fill in ${b}`);

// ─── Saying the same thing everywhere ───────────────────────────────────────
export const EVERYWHERE = [
  ["photo", "A recent, clear photo of your face, dressed for the work you want"],
  ["banner", "A calm picture behind it that belongs to your field, not the grey default"],
  ["headline", "The line under your name says what you do for whom, not a row of titles"],
  ["about", "About is written as I, opens with what you are known for, and has two or three results"],
  ["bullets", "Each job says what changed because of you, not what you were responsible for"],
  ["featured", "Something you made is pinned at the top"],
  ["match", "Dates, titles and results are the same as in your resume"],
] as const;
