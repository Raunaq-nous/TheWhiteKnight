// THE DAILY LIST: out of everything scored, the few worth a real application
// today. Best score first, never more than a company allows, never one
// company's openings only. Pure and client-safe.

import { limitFor } from "./company-limits";
import type { Application } from "./store";
import type { Reach, WorkKind } from "./work-kinds";

export type DailySettings = {
  on: boolean;
  /** Jobs to score in a day, at most. */
  score: number;
  /** Jobs to put on the list. */
  picks: number;
  /** For how many of them to research the company, find the people and write the messages. */
  outreach: number;
};
export const DAILY_LIMITS = { score: 200, picks: 10, outreach: 5 } as const;
export const defaultDaily = (owner: boolean): DailySettings => (owner ? { on: true, score: 200, picks: 5, outreach: 2 } : { on: true, score: 60, picks: 5, outreach: 1 });
export function cleanDaily(s: Partial<DailySettings> | null | undefined, base: DailySettings): DailySettings {
  const n = (v: unknown, max: number, d: number) => (Number.isFinite(Number(v)) && v !== null && v !== "" && v !== undefined ? Math.max(0, Math.min(max, Math.floor(Number(v)))) : d);
  const picks = n(s?.picks, DAILY_LIMITS.picks, base.picks);
  return { on: s?.on ?? base.on, score: n(s?.score, DAILY_LIMITS.score, base.score), picks, outreach: Math.min(picks, n(s?.outreach, DAILY_LIMITS.outreach, base.outreach)) };
}

/** One job's score, kept so it is never paid for twice. */
export type Scored = {
  url: string; company: string; title: string; location?: string; at: string;
  score: number; recommendation: "apply_immediately" | "apply" | "review_manually" | "skip"; label: string; fit: number;
  why: string; gaps: string[];
  /** How it can be reached, when it is not simply where they would work. */
  reach?: Reach;
  closes?: string;
};

export type NotPicked = Pick<Scored, "url" | "company" | "title" | "score" | "label"> & { because: string };

export const LEDGER_DAYS = 45;
const PER_COMPANY_A_DAY = 2;

/** Good enough to apply: the scorer says so. */
export const worthApplying = (s: Pick<Scored, "recommendation">) => s.recommendation === "apply" || s.recommendation === "apply_immediately";

export function pickBest(scored: Scored[], apps: Application[], n: number, now = new Date()): { picks: Scored[]; held: NotPicked[] } {
  const order = [...scored].filter(worthApplying).sort((a, b) => Number(a.reach === "elsewhere") - Number(b.reach === "elsewhere") || b.score - a.score || b.fit - a.fit || b.at.localeCompare(a.at));
  const picks: Scored[] = [], held: NotPicked[] = [];
  const hold = (s: Scored, because: string) => held.push({ url: s.url, company: s.company, title: s.title, score: s.score, label: s.label, because });
  const key = (c: string) => c.trim().toLowerCase();
  for (const s of order) {
    const limit = limitFor(s.company, apps, now);
    const today = picks.filter(p => key(p.company) === key(s.company)).length;
    // Listed but not yet sent also counts: sending both would break the limit.
    const waiting = apps.filter(a => key(a.company) === key(s.company) && a.dailyPick && (a.status === "sourced" || a.status === "reviewed")).length;
    if (limit.left - waiting - today <= 0) hold(s, limit.nextOn ? `${s.company} allows ${limit.max} applications in ${limit.days} days; the next opens on ${limit.nextOn}` : `enough ${s.company} applications are already waiting for you (${limit.stated ? "their" : "our"} limit is ${limit.max} in ${limit.days} days)`);
    else if (today >= PER_COMPANY_A_DAY) hold(s, `two ${s.company} jobs are already on today's list`);
    else if (picks.length >= n) hold(s, "the list is full; it can come up tomorrow");
    else picks.push(s);
  }
  return { picks, held };
}

export type DailyDraft = { kind: "outreach-hm" | "linkedin-dm" | "referral-dm"; to: { name: string; title?: string; linkedinUrl?: string; email?: string }; text: string; toCheck: string[] };
export type DailyPick = {
  date: string; rank: number; why: string; gaps: string[]; reach?: Reach; closes?: string;
  resume: "ready" | "failed"; resumeNote?: string;
  drafts: DailyDraft[]; outreachNote?: string;
};

export type DailyRun = {
  date: string; startedAt: string; finishedAt: string | null; stage: string; error?: string;
  read: number; matching: number; local: number; scored: number; alreadyScored: number; left: number; worth: number; picked: number;
  held: NotPicked[]; notes: string[];
  /** The nearest matches when too few are good enough to apply to: said to be a stretch, never drafted. */
  closest?: Scored[];
  /** Good titles in reach whose posting could not be read here, so they have no score: to open by hand. */
  unread?: { url: string; title: string; company: string; location?: string; reach?: Reach; kinds?: WorkKind[]; closes?: string }[];
};
