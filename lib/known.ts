// BE KNOWN: three ways to be remembered by the people who matter to a search.
// One useful link sent now and then, short recorded talks with people in the
// field, and events used with a plan. Pure and client-safe. Nothing here is
// sent by the app: a note opens in the person's own Gmail, addressed to those
// who said yes, and they press send.
import type { Contact } from "./contacts-store";
import { validAddress } from "./mail-message";

export const CREDIT = "Adapted from You Are the Product (Umbrex), with permission.";
export type Format = "one" | "two" | "quote";
export const FORMATS: Record<Format, string> = { one: "One link", two: "Two links", quote: "One link and one quote or number" };
export const EVERY = { 7: "Every week", 14: "Every two weeks", 30: "Every month" } as const;
export type Every = keyof typeof EVERY;
export type Draft = { format: Format; subject: string; link: string; why: string; link2: string; quote: string };
export type Issue = { id: string; at: string; subject: string; text: string; /** Ids of the people it went to. */ to: string[] };
export const EPISODE = { idea: "To ask", asked: "Asked", agreed: "Said yes", recorded: "Recorded", out: "Published" } as const;
export type EpisodeStage = keyof typeof EPISODE;
export type Episode = { id: string; name: string; company: string; contactId?: string; stage: EpisodeStage; when?: string; link?: string; thanked?: boolean };
export type Meet = { name: string; company: string; met?: boolean; followed?: boolean };
export type Gathering = { id: string; name: string; date: string; link?: string; why?: string; meet: Meet[] };
export type Known = { letter: { topic: string; readers: string; every: Every; draft: Draft; issues: Issue[] }; show: { who: string; problem: string; field: string; fits: string[]; episodes: Episode[] }; events: Gathering[] };
export const NO_DRAFT: Draft = { format: "one", subject: "", link: "", why: "", link2: "", quote: "" };
export const NOBODY_YET: Known = { letter: { topic: "", readers: "", every: 14, draft: NO_DRAFT, issues: [] }, show: { who: "", problem: "", field: "", fits: [], episodes: [] }, events: [] };

const DAY = 86_400_000, day = (d: Date) => d.toISOString().slice(0, 10), first = (n?: string) => n?.trim().split(/\s+/)[0] || "[First Name]", low = (s: string) => s.trim().replace(/[.\s]+$/, "").replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase());
// ─── The note ───────────────────────────────────────────────────────────────
/** Only people who said yes and have an address. Nobody is ever added by the app. */
export const readers = (people: Contact[]): Contact[] => { const seen = new Set<string>(); return people.filter(p => { const e = p.email?.trim().toLowerCase() ?? ""; return p.letter === "yes" && validAddress(e) && !seen.has(e) && !!seen.add(e); }); };
export const nextNote = (k: Known): string | null => { const last = k.letter.issues.at(-1); return last ? day(new Date(new Date(last.at).getTime() + k.letter.every * DAY)) : null; };
export const subjects = (topic: string) => { const t = topic.trim() || "[topic]"; return [`One thing this week: ${t}`, `${t[0].toUpperCase()}${t.slice(1)}: one link`, `A quick read on ${t}`]; };
export function noteText(d: Draft, me: string): string {
  return ["Hi,", `${d.format === "quote" && d.quote.trim() ? `"${d.quote.trim().replace(/^"|"$/g, "")}"\n\n` : ""}One thing I found useful:\n${d.link.trim() || "[The link]"}`, `Why it matters: ${d.why.trim() || "[One or two sentences]"}`, ...(d.format === "two" ? [`Also worth seeing:\n${d.link2.trim() || "[The second link]"}`] : []), me.trim() || "[Your name]", "If you would rather not get this, reply \"stop\" and I will take you off."].join("\n\n");
}
const web = (u: string) => { try { const x = new URL(u.trim()); return /^https?:$/.test(x.protocol) && x.hostname.includes("."); } catch { return false; } };
/** What is in the way of sending, then what would make it better. */
export function noteFaults(d: Draft): { stop: string[]; better: string[] } {
  const words = d.why.trim().split(/\s+/).filter(Boolean).length;
  return { stop: [...(web(d.link) ? [] : ["Add the link, starting with https://"]), ...(d.format === "two" && !web(d.link2) ? ["Add the second link, or choose One link"] : []), ...(d.format === "quote" && !d.quote.trim() ? ["Add the quote or number, or choose One link"] : []), ...(words < 4 ? ["Say in a sentence why it matters"] : []), ...(d.subject.trim() ? [] : ["Choose a subject"])],
    better: words > 60 ? [`${words} words. Two sentences are enough: long notes stop being written, and stop being read.`] : [] };
}
/** Opens the note in their own Gmail: to themselves, everyone else hidden from each other. Null when it does not fit in a link. */
export function openNote(m: { me: string; bcc: string[]; subject: string; text: string }, device: { ua: string; touchMac?: boolean }): { url: string; how: "tab" | "app" } | null {
  const e = (s: string) => encodeURIComponent(s.replace(/\r?\n/g, "\r\n")), list = m.bcc.map(encodeURIComponent).join(","), ios = /iPhone|iPad|iPod/i.test(device.ua) || !!device.touchMac;
  const url = ios ? `googlegmail:///co?to=${e(m.me)}&bcc=${list}&subject=${e(m.subject)}&body=${e(m.text)}` : /Android/i.test(device.ua) ? `mailto:${m.me.split("@").map(encodeURIComponent).join("@")}?bcc=${list}&subject=${e(m.subject)}&body=${e(m.text)}` : `https://mail.google.com/mail/?view=cm&fs=1&authuser=${encodeURIComponent(m.me)}&to=${encodeURIComponent(m.me)}&bcc=${list}&su=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.text)}`;
  return url.length > 7500 ? null : { url, how: ios || /Android/i.test(device.ua) ? "app" : "tab" };
}
// ─── Talks with people in the field ─────────────────────────────────────────
export const showLine = (s: Known["show"]) => `Conversations with ${s.who.trim() || "[who]"} about ${s.problem.trim() || "[one problem]"} in ${s.field.trim() || "[your field]"}`;
export const FITS = [["narrow", "I can name one narrow subject"], ["enjoy", "I like asking people questions"], ["keep", "I can do one a month for half a year"], ["small", "People in this field know each other"]] as const;
export const questions = (s: Known["show"]): string[] => ["What do you do, and what does your team look after?", `What is hardest about ${s.problem.trim() || "[the problem]"} right now?`, "How do you decide what to do about it? What did you try that did not work?", `What do you see changing in ${s.field.trim() || "[the field]"}?`, "What would you tell someone starting on this today?", "Who else should I speak with about this?"];
// ─── Messages, written by rule ──────────────────────────────────────────────
export const ASKS = { letter: "Ask if they want your note", guest: "Invite them to a talk", thanks: "Thank them, and ask who is next", before: "Ask who you should meet there", after: "Follow up after the event" } as const;
export type AskKind = keyof typeof ASKS;
export function ask(kind: AskKind, k: Known, x: { me: string; to?: string; event?: Gathering; link?: string }): string {
  const hi = `Hi ${first(x.to)},`, by = `\n\n${x.me.split(" ")[0] || x.me}`, topic = k.letter.topic.trim() || "[topic]", s = k.show, often = { 7: "weekly", 14: "short", 30: "monthly" }[k.letter.every];
  if (kind === "letter") return `Subject: A short note on ${topic}\n\n${hi}\n\nI send a ${often} note on ${topic}: one link, and two sentences on why it matters. I think you would find it useful.\n\nWant me to add you? It is optional, and you can stop any time.${by}`;
  if (kind === "guest") return `Subject: 20 minutes on ${s.problem.trim() || "[the problem]"}?\n\n${hi}\n\nI record short conversations with ${s.who.trim() || "[who]"} about ${s.problem.trim() || "[the problem]"} in ${s.field.trim() || "[the field]"}. I would like to hear how you approach it.\n\nIt takes 20 to 25 minutes on a call. I send four questions before, and nothing is published until you have agreed to it.\n\nWould you be open to it?${by}`;
  if (kind === "thanks") return `Subject: Thank you for the conversation\n\n${hi}\n\nThank you for your time. What stayed with me: [one thing they said].${x.link ? `\n\nHere it is: ${x.link}` : ""}\n\nWho else should I speak with about ${s.problem.trim() || "[the problem]"}? If you are happy to introduce me to one or two people, I will write a short note you can pass on.${by}`;
  if (kind === "before") return `Subject: ${x.event?.name ?? "[the event]"}\n\n${hi}\n\nAre you going to ${x.event?.name ?? "[the event]"}${x.event?.date ? ` on ${x.event.date}` : ""}? I will be there${x.event?.why?.trim() ? `, mostly for ${low(x.event.why)}` : ""}.\n\nIs there anyone you think I should meet?${by}`;
  return `Subject: Good to meet you at ${x.event?.name ?? "[the event]"}\n\n${hi}\n\nIt was good to meet you at ${x.event?.name ?? "[the event]"}. I have been thinking about what you said on [what you talked about].\n\n[Something useful for them: a link, a name, an answer.]\n\nWould 15 minutes in the next two weeks suit you?${by}`;
}
// ─── What needs doing ───────────────────────────────────────────────────────
export type Todo = { key: string; say: string; part: "note" | "talks" | "events" };
export function todos(k: Known, people: Contact[], now = new Date()): Todo[] {
  const today = day(now), due = nextNote(k), out: Todo[] = [];
  if (due && due <= today && readers(people).length) out.push({ key: "note", part: "note", say: `Your note on ${k.letter.topic || "your subject"} is due` });
  for (const e of k.show.episodes) { if (e.stage === "recorded" && !e.thanked) out.push({ key: e.id, part: "talks", say: `Thank ${e.name} for the talk, and ask who is next` }); if (e.stage === "agreed" && !e.when) out.push({ key: e.id, part: "talks", say: `${e.name} said yes: agree a day` }); }
  for (const g of k.events) {
    const days = Math.round((new Date(`${g.date}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / DAY), left = g.meet.filter(m => m.met && !m.followed).map(m => m.name);
    if (days > 0 && days <= 14 && !g.meet.length) out.push({ key: g.id, part: "events", say: `${g.name} is in ${days} ${days === 1 ? "day" : "days"}: choose who you want to meet` });
    else if (days <= 0 && days >= -14 && left.length) out.push({ key: g.id, part: "events", say: `Write to ${left.join(", ")} from ${g.name}, within two days if you can` });
    else if (days < 0 && days >= -7 && g.meet.length && !g.meet.some(m => m.met)) out.push({ key: g.id, part: "events", say: `${g.name}: who did you meet?` });
  }
  return out;
}
/** People the last notes reached lately: they are not drifting. */
export const reached = (k: Known, now = new Date()): Set<string> => new Set(k.letter.issues.filter(i => now.getTime() - new Date(i.at).getTime() < 45 * DAY).flatMap(i => i.to));
