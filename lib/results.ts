// WHAT IS WORKING. Which jobs, resumes and messages lead to a conversation.
// Counts only what was really sent, gives a company time before calling it
// silence, and says a difference is real only when it is unlikely to be luck.
// Pure and client-safe.

import { RESUME_ARCHETYPE_LABELS } from "./resume-archetype";
import { SOURCE_META, type JobSource } from "./job-sources";
import type { Application } from "./store";

export type Status = Application["status"];
export type StageChange = { status: Status; at: string };
export type MessageKind = "email" | "linkedin" | "referral" | "ceo" | "follow-up";
/** A message the person says they sent. `problem`: it was built on a researched problem. */
export type SentMessage = { id: string; at: string; kind: MessageKind; to: string; title?: string; problem: boolean; reply?: "yes" | "no"; repliedAt?: string; askedAt?: string };
export const MESSAGE_LABEL: Record<MessageKind, string> = { email: "Emails to hiring managers", linkedin: "LinkedIn messages", referral: "Referral requests", ceo: "Emails to a CEO", "follow-up": "Follow-ups" };

export const JOB_WAIT_DAYS = 14, MESSAGE_WAIT_DAYS = 7;
/** Fewer finished cases than this on either side, and no comparison is made. */
export const ENOUGH = 8;
// Shared out over the groups of a comparison. In 700 simulated histories where nothing
// mattered, the whole page showed a "finding" by luck in 1 to 3 of 100 (checked 2026-12-25).
const LUCK = 0.01, DAY = 86_400_000;

type App = Application;
const had = (a: App, ...s: Status[]) => s.includes(a.status) || !!a.history?.some(h => s.includes(h.status));
/** Applied to for real. A job archived without applying is "rejected" too, and is not one. */
export function wasSent(a: App): boolean {
  if (a.status === "sourced" || a.status === "reviewed") return false; // moved back: it was a slip
  return a.status !== "rejected" || !!a.appliedAt || had({ ...a, status: "sourced" }, "applied", "interview", "offer") || (a.interviews?.length ?? 0) > 0;
}
export const gotTalk = (a: App) => wasSent(a) && (had(a, "interview", "offer") || (a.interviews?.length ?? 0) > 0);
export const sentOn = (a: App): string => a.appliedAt ?? a.history?.find(h => h.status === "applied")?.at ?? a.updatedAt;
const firstTalk = (a: App) => a.history?.find(h => h.status === "interview" || h.status === "offer")?.at ?? null;

export type Outcome = "talk" | "no" | "silent" | "waiting";
export function outcomeOf(a: App, now: Date): Outcome {
  if (gotTalk(a)) return "talk";
  if (a.status === "rejected") return "no";
  return now.getTime() - new Date(sentOn(a)).getTime() >= JOB_WAIT_DAYS * DAY ? "silent" : "waiting";
}

export type Row = { value: string; sent: number; done: number; good: number };
export type Comparison = { id: string; question: string; rows: Row[]; /** Set only when the gap is unlikely to be luck. */ finding: string | null; /** Otherwise, what is missing. */ need: string | null };

// Chance of a gap at least this wide if there were no real difference (Fisher's exact test, two-sided).
const lf: number[] = [0];
const logFact = (n: number) => { for (let i = lf.length; i <= n; i++) lf[i] = lf[i - 1] + Math.log(i); return lf[n]; };
export function chanceOfLuck(goodA: number, doneA: number, goodB: number, doneB: number): number {
  const good = goodA + goodB, all = doneA + doneB, p = (k: number) => Math.exp(logFact(doneA) - logFact(k) - logFact(doneA - k) + logFact(doneB) - logFact(good - k) - logFact(doneB - good + k) - logFact(all) + logFact(good) + logFact(all - good));
  const seen = p(goodA);
  let sum = 0;
  for (let k = Math.max(0, good - doneB); k <= Math.min(good, doneA); k++) if (p(k) <= seen * (1 + 1e-7)) sum += p(k);
  return Math.min(1, sum);
}

export function compare(id: string, question: string, cases: { value: string | null; done: boolean; good: boolean }[], noun: string): Comparison {
  const by = new Map<string, Row>();
  for (const c of cases) { if (!c.value) continue; const r = by.get(c.value) ?? { value: c.value, sent: 0, done: 0, good: 0 }; r.sent++; if (c.done) { r.done++; if (c.good) r.good++; } by.set(c.value, r); }
  const rows = [...by.values()].sort((a, b) => b.good / (b.done || 1) - a.good / (a.done || 1) || b.sent - a.sent);
  const total = rows.reduce((t, r) => ({ done: t.done + r.done, good: t.good + r.good }), { done: 0, good: 0 });
  // Each group against all the others; the clearest gap speaks.
  const tests = rows.filter(r => r.done >= ENOUGH && total.done - r.done >= ENOUGH).map(r => ({ r, od: total.done - r.done, og: total.good - r.good })).map(t => ({ ...t, luck: chanceOfLuck(t.r.good, t.r.done, t.og, t.od), up: t.r.good / t.r.done > t.og / t.od }))
    // Two groups are one gap seen from both sides: lead with the side that works.
    .sort((a, b) => (Math.abs(a.luck - b.luck) < 1e-9 ? Number(b.up) - Number(a.up) : a.luck - b.luck));
  const best = tests[0];
  if (best && best.luck * tests.length < LUCK) return { id, question, rows, need: null, finding: `${best.r.value}: ${best.r.good} of ${best.r.done} led to a ${noun}, against ${best.og} of ${best.od} for the rest.` };
  if (rows.length < 2) return { id, question, rows, finding: null, need: "There is only one kind so far, so nothing to compare." };
  if (best) return { id, question, rows, finding: null, need: "No clear difference yet." };
  const second = [...rows].sort((a, b) => b.done - a.done)[1], short = Math.max(1, ENOUGH - second.done);
  return { id, question, rows, finding: null, need: `Too early to say: ${short} more finished under "${second.value}" would allow a first comparison.` };
}

const band = (n: number) => (n >= 8 ? "Fit 8 or more" : n >= 7 ? "Fit 7 to 8" : n >= 6 ? "Fit 6 to 7" : "Fit under 6");

export type Results = {
  funnel: { sent: number; answered: number; talks: number; offers: number; waiting: number; silent: number; no: number };
  week: { sent: number; messages: number; talks: number };
  daysToTalk: number | null;
  jobs: Comparison[]; messages: Comparison[]; messageCount: { sent: number; replies: number; waiting: number };
  ask: ({ kind: "job"; appId: string; slug: string; company: string; role: string; at: string } | { kind: "message"; appId: string; id: string; to: string; company: string; channel: MessageKind; at: string })[];
};

export function computeResults(apps: App[], now = new Date()): Results {
  const sent = apps.filter(wasSent), out = new Map(sent.map(a => [a.id, outcomeOf(a, now)]));
  const count = (o: Outcome) => sent.filter(a => out.get(a.id) === o).length, talks = count("talk"), no = count("no");
  const cases = (value: (a: App) => string | null) => sent.map(a => ({ value: value(a), done: out.get(a.id) !== "waiting", good: out.get(a.id) === "talk" }));
  const days = (a: string | undefined, b: string) => (new Date(b).getTime() - new Date(a ?? b).getTime()) / DAY;
  // Written to before anything came of it: a message after the first talk did not cause it.
  const wrote = (a: App) => (a.outreach ?? []).some(m => { const t = firstTalk(a); return !t || m.at <= t; });
  const msgs = apps.flatMap(a => (a.outreach ?? []).map(m => ({ a, m, done: !!m.reply || days(m.at, now.toISOString()) >= MESSAGE_WAIT_DAYS })));
  const mc = (value: (m: SentMessage) => string | null) => msgs.map(x => ({ value: value(x.m), done: x.done, good: x.m.reply === "yes" }));
  const since = new Date(now.getTime() - 7 * DAY).toISOString(), waits = sent.map(a => (firstTalk(a) ? days(sentOn(a), firstTalk(a)!) : null)).filter((d): d is number => d !== null && d >= 0).sort((a, b) => a - b);
  const due = (at: string, asked: string | undefined, after: number) => days(at, now.toISOString()) >= after && (!asked || days(asked, now.toISOString()) >= 7);
  return {
    funnel: { sent: sent.length, answered: talks + no, talks, offers: sent.filter(a => had(a, "offer")).length, waiting: count("waiting"), silent: count("silent"), no },
    week: { sent: sent.filter(a => sentOn(a) >= since).length, messages: msgs.filter(x => x.m.at >= since).length, talks: sent.filter(a => (firstTalk(a) ?? "") >= since).length },
    daysToTalk: waits.length ? Math.round(waits[Math.floor(waits.length / 2)]) : null,
    jobs: [
      compare("wrote", "Does writing to someone help?", cases(a => (wrote(a) ? "Form and a message" : "Form only")), "conversation"),
      compare("fit", "Does the fit score mean anything?", cases(a => (a.score > 0 ? band(a.score) : null)), "conversation"),
      compare("source", "Where do the good ones come from?", cases(a => SOURCE_META[a.source as JobSource]?.label ?? "Added by hand"), "conversation"),
      compare("found", "Is the daily list worth it?", cases(a => (a.dailyPick ? "The daily list" : "Jobs you chose")), "conversation"),
      compare("resume", "Which resume works?", cases(a => (a.resumeArchetype ? RESUME_ARCHETYPE_LABELS[a.resumeArchetype] : "Your own resume")), "conversation"),
      compare("speed", "Does applying early help?", cases(a => (days(a.createdAt || a.capturedAt, sentOn(a)) <= 3 ? "Within three days of finding it" : "Later than that")), "conversation"),
    ],
    messages: [compare("kind", "Which messages get an answer?", mc(m => MESSAGE_LABEL[m.kind]), "reply"), compare("problem", "Is the problem research worth it?", mc(m => (m.problem ? "Built on a researched problem" : "Without one")), "reply")],
    messageCount: { sent: msgs.length, replies: msgs.filter(x => x.m.reply === "yes").length, waiting: msgs.filter(x => !x.done).length },
    ask: [
      ...msgs.filter(x => !x.m.reply && due(x.m.at, x.m.askedAt, 3)).map(({ a, m }) => ({ kind: "message" as const, appId: a.id, id: m.id, to: m.to, company: a.company, channel: m.kind, at: m.at })),
      ...sent.filter(a => a.status === "applied" && due(sentOn(a), a.newsAskedAt, 7)).map(a => ({ kind: "job" as const, appId: a.id, slug: a.slug, company: a.company, role: a.role, at: sentOn(a) })),
    ].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 6),
  };
}
