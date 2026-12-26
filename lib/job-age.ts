// WHEN A SAVED JOB IS TOO OLD TO KEEP. 31 days after its last date to apply,
// or, when the posting names no date, 31 days after it was saved. Only jobs
// nothing was done about: one that was applied to, that led to an interview,
// or about which someone was written to is part of the person's history.
import type { Application } from "./store";

export const KEEP_DAYS = 31;
const DAY = 86_400_000, MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WORD = /last date|dead ?line|apply (?:by|before)|applications? (?:must be (?:received|submitted) by|(?:are |is )?(?:close|due|accepted (?:until|till))s?)|clos(?:ing date|es on|es:)|extended (?:to|till|until|from)/gi;
const M = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;
const DATES = new RegExp(String.raw`(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[./-](\d{1,2})[./-](20\d\d)|(\d{1,2})(?:st|nd|rd|th)?[\s,.-]*(?:of\s+)?(${M})[\s,.-]*(20\d\d)|(${M})\s*(\d{1,2})(?:st|nd|rd|th)?[\s,]*(20\d\d)`, "gi");
const iso = (y: number, m: number, d: number): string | null => { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
const month = (w: string) => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;
/** The dates written near a word about closing. 05/06/2027 may be either order: the later one is taken, so a job is never dropped too soon. */
function near(text: string): { said: boolean; dates: string[] } {
  const dates: string[] = []; let said = false;
  for (const w of text.matchAll(WORD)) {
    said = true;
    for (const x of text.slice(w.index, w.index + 160).matchAll(DATES)) {
      const n = (i: number) => Number(x[i]);
      const all = x[1] ? [iso(n(1), n(2), n(3))] : x[4] ? [iso(n(6), n(5), n(4)), iso(n(6), n(4), n(5))] : x[7] ? [iso(n(9), month(x[8]), n(7))] : [iso(n(12), month(x[10]), n(11))];
      const ok = all.filter((d): d is string => !!d).sort().at(-1); if (ok) dates.push(ok);
    }
  }
  return { said, dates };
}
/** The last day to apply, when the posting itself says one: the latest of those it names, as dates get extended. */
export function deadlineOf(a: Pick<Application, "dailyPick" | "jdRaw">): string | null {
  const known = a.dailyPick?.closes && /^\d{4}-\d{2}-\d{2}/.test(a.dailyPick.closes) ? [a.dailyPick.closes.slice(0, 10)] : [];
  return [...known, ...near((a.jdRaw ?? "").slice(0, 40_000)).dates].sort().at(-1) ?? null;
}
type Job = Pick<Application, "status" | "capturedAt" | "createdAt" | "dailyPick" | "jdRaw" | "outreach" | "appliedAt" | "interviews" | "keep" | "emailEvents">;
/** Why it can go, in words, or null to keep it. */
export function tooOld(a: Job, now = new Date()): string | null {
  if (a.keep || (a.status !== "sourced" && a.status !== "reviewed") || a.appliedAt || a.outreach?.length || a.interviews?.length || a.emailEvents?.length) return null;
  const last = deadlineOf(a), cut = now.getTime() - KEEP_DAYS * DAY;
  if (last) return new Date(`${last}T23:59:59Z`).getTime() < cut ? `The last date to apply was ${last}` : null;
  // It speaks of a last date in a way that cannot be read here: better to keep it.
  if (/last date|dead ?line/i.test(a.jdRaw ?? "") && near((a.jdRaw ?? "").slice(0, 40_000)).said && /(?:last date|dead ?line)[^\n]{0,60}\d/i.test(a.jdRaw ?? "")) return null;
  const saved = [a.capturedAt, a.createdAt].map(x => new Date(x ?? "").getTime()).find(Number.isFinite);
  return saved != null && saved < cut ? `Saved on ${new Date(saved).toISOString().slice(0, 10)}, with no date given` : null;
}
