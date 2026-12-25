// WHEN A SAVED JOB IS TOO OLD TO KEEP. 31 days after its last date to apply,
// or, when the posting names no date, 31 days after it was saved. Only jobs
// nothing was done about: one that was applied to, that led to an interview,
// or about which someone was written to is part of the person's history.
import type { Application } from "./store";

export const KEEP_DAYS = 31;
const DAY = 86_400_000, MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const D = String.raw`(\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?[ -](?:[A-Za-z]{3,9})[ -,]+20\d\d|[A-Za-z]{3,9} \d{1,2}(?:st|nd|rd|th)?,? 20\d\d|\d{1,2}\.\d{1,2}\.20\d\d)`;
const SAID = new RegExp(String.raw`(?:last date(?: to apply| for (?:receipt of )?applications?)?|(?:application )?deadline(?: to apply)?|apply (?:by|before)|applications? (?:close|due)s?(?: on)?|closing date|closes on)\b[^\n.]{0,40}?${D}`, "i");

function toIso(s: string): string | null {
  let x: RegExpMatchArray | null, y = 0, m = 0, d = 0;
  if ((x = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) [d, m, y] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/^(\d{1,2})\D+?([A-Za-z]{3})[a-z]*\W+(\d{4})$/i)) || (x = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*\W+(\d{4})$/i))) [d, m, y] = [+x[1], MONTHS.indexOf(x[2].toLowerCase()) + 1, +x[3]];
  else if ((x = s.match(/^([A-Za-z]{3})[a-z]* (\d{1,2})\D+(\d{4})$/i))) [m, d, y] = [MONTHS.indexOf(x[1].toLowerCase()) + 1, +x[2], +x[3]];
  const t = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && m <= 12 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
/** The last day to apply, when the posting itself says one. */
export function deadlineOf(a: Pick<Application, "dailyPick" | "jdRaw">): string | null {
  if (a.dailyPick?.closes && /^\d{4}-\d{2}-\d{2}/.test(a.dailyPick.closes)) return a.dailyPick.closes.slice(0, 10);
  const m = (a.jdRaw ?? "").slice(0, 30_000).match(SAID);
  return m ? toIso(m[1].trim()) : null;
}
type Job = Pick<Application, "status" | "capturedAt" | "createdAt" | "dailyPick" | "jdRaw" | "outreach" | "appliedAt" | "interviews" | "keep">;
/** Why it can go, in words, or null to keep it. */
export function tooOld(a: Job, now = new Date()): string | null {
  if (a.keep || (a.status !== "sourced" && a.status !== "reviewed") || a.appliedAt || a.outreach?.length || a.interviews?.length) return null;
  const last = deadlineOf(a), cut = now.getTime() - KEEP_DAYS * DAY;
  if (last) return new Date(`${last}T23:59:59Z`).getTime() < cut ? `The last date to apply was ${last}` : null;
  const saved = [a.capturedAt, a.createdAt].map(x => new Date(x ?? "").getTime()).find(Number.isFinite);
  return saved != null && saved < cut ? `Saved on ${new Date(saved).toISOString().slice(0, 10)}, with no date given` : null;
}
