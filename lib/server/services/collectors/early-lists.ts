import "server-only";
// OPEN LISTS FOR PEOPLE STARTING OUT: daily lists of internships and fresher
// jobs that their makers publish as plain files on GitHub. They are the main
// supply for students in India, whose employers mostly have no public board.
// Each is a small project that can stop, so one not updated for days is
// skipped and said so. Links to sites that forbid automated reading are dropped.

import { isRestrictedJobHost } from "../jd-fetch-service";
import type { CollectorResult, JobResult } from "./types";

const RAW = "https://raw.githubusercontent.com", DAY = 86_400_000;
const STALE_DAYS = 6, OLD_DAYS = 45;
const text = (v: unknown, n = 200) => (typeof v === "string" ? v.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, n) : "");
const list = (v: unknown): string => (Array.isArray(v) ? [...new Set(v.map(x => text(x, 80)).filter(Boolean))].join(", ") : text(v, 200));
const usable = (u: unknown): string | null => { try { const x = new URL(String(u)); return x.protocol === "https:" && !isRestrictedJobHost(x.href) ? x.href : null; } catch { return null; } };
const fresh = (d: unknown, now: Date, days = OLD_DAYS) => { const t = new Date(String(d ?? "")).getTime(); return Number.isNaN(t) || now.getTime() - t < days * DAY; };

function job(x: { title: unknown; company: unknown; location?: string; url: unknown; date?: unknown; hint?: string; remote?: boolean; via: string; note?: string }): JobResult[] {
  const url = usable(x.url), title = text(x.title), company = text(x.company, 100);
  if (!url || !title || !company) return [];
  const t = new Date(String(x.date ?? "")).getTime();
  return [{ title, company, location: x.location || undefined, url, source: "open-list", via: x.via, ...(Number.isNaN(t) ? {} : { publishedDate: new Date(t).toISOString() }), ...(x.hint ? { kindHint: x.hint } : {}), ...(x.remote ? { remote: true } : {}), ...(x.note ? { snippet: x.note } : {}) }];
}

export function parseTivrin(raw: string, now: Date): JobResult[] {
  const d = JSON.parse(raw) as { updated_at?: string; categories?: { id?: string; jobs?: Record<string, unknown>[] }[] };
  if (d.updated_at && !fresh(d.updated_at, now, STALE_DAYS)) throw new Error("not updated lately");
  return (d.categories ?? []).flatMap(c => (c.jobs ?? []).filter(j => fresh(j.posted_on, now)).flatMap(j => {
    const place = text(j.location, 120), remote = /remote|work from home/i.test(text(j.work_mode));
    return job({ title: j.title, company: j.employer, url: j.url, date: j.posted_on, remote, via: "Tivrin India fresher list", location: remote ? `Remote, India${place && !/remote/i.test(place) ? ` (${place})` : ""}` : place ? (/india/i.test(place) ? place : `${place}, India`) : "India",
      // Everything on this list is for freshers.
      hint: [text(j.job_type, 40), c.id === "internships" ? "internship" : "fresher"].join(" "), note: [text(j.experience, 40), text(j.pay, 60)].filter(Boolean).join(", ") });
  }));
}
export function parseInternScan(raw: string, now: Date): JobResult[] {
  const d = JSON.parse(raw) as { updated_at?: string; jobs?: Record<string, unknown>[] };
  if (d.updated_at && !fresh(d.updated_at, now, STALE_DAYS)) throw new Error("not updated lately");
  return (d.jobs ?? []).filter(j => fresh(j.last_seen, now, 7)).flatMap(j => job({ title: j.title, company: j.company, url: j.url, date: j.posted, location: list(j.locations), remote: j.country === "remote", hint: "internship", via: "InternScan" }));
}
export function parseFresherFlow(raw: string, now: Date): JobResult[] {
  const d = JSON.parse(raw) as { jobs?: Record<string, unknown>[] }, all = d.jobs ?? [];
  if (all.length && !all.some(j => fresh(j.addedAt ?? j.dateAdded, now, STALE_DAYS))) throw new Error("not updated lately");
  return all.filter(j => j.status === "PUBLISHED" && fresh(j.addedAt ?? j.dateAdded, now)).flatMap(j => { const remote = /remote/i.test(text(j.workMode)); return job({ title: j.title, company: j.company, url: j.applyLink, date: j.addedAt ?? j.dateAdded, remote, location: `${remote ? "Remote, " : ""}${list(j.locations) || "India"}`, hint: j.type === "INTERNSHIP" ? "internship" : "fresher", via: "FresherFlow" }); });
}
/** Markdown tables: company, position, location, a link picture, and "12d". Columns are found by their heading. */
export function parseSpeedyApply(raw: string, now: Date, hint: string): JobResult[] {
  const out: JobResult[] = []; let head: string[] = [];
  for (const line of raw.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map(c => c.trim());
    if (/^company$/i.test(cells[0] ?? "")) { head = cells.map(c => c.toLowerCase()); continue; }
    if (!head.length || /^:?-+/.test(cells[0] ?? "")) continue;
    const at = (n: string) => cells[head.indexOf(n)] ?? "", age = Number(at("age").match(/^(\d+)d/)?.[1] ?? NaN);
    if (age > OLD_DAYS) continue;
    out.push(...job({ title: at("position"), company: at("company"), url: at("posting").match(/href="([^"]+)"/)?.[1], location: text(at("location")), ...(Number.isNaN(age) ? {} : { date: new Date(now.getTime() - age * DAY).toISOString() }), hint, via: "speedyapply" }));
  }
  return out;
}

const SPEEDY = ["2027-SWE-College-Jobs", "2027-AI-College-Jobs"].flatMap(repo => [["INTERN_INTL.md", "internship"], ["NEW_GRAD_INTL.md", "new grad"]].map(([f, hint]) => ({ name: `speedyapply ${repo.split("-")[1]} ${hint}`, url: `${RAW}/speedyapply/${repo}/main/${f}`, parse: (raw: string, now: Date) => parseSpeedyApply(raw, now, hint) })));
export const EARLY_LISTS: { name: string; url: string; parse: (raw: string, now: Date) => JobResult[] }[] = [
  { name: "Tivrin India fresher list", url: `${RAW}/Tivrin/india-fresher-off-campus-jobs-2026/main/data/jobs.json`, parse: parseTivrin },
  { name: "InternScan", url: `${RAW}/vishnunandan555/internscan/main/docs/api/active.json`, parse: parseInternScan },
  { name: "FresherFlow", url: `${RAW}/FresherFlow/India-Jobs-Internships/main/data/jobs.json`, parse: parseFresherFlow },
  ...SPEEDY,
];

const kept = new Map<string, { at: number; r: Promise<CollectorResult> }>();
/** One list, read at most every six hours however many people ask. Never throws. */
export function readEarlyList(l: (typeof EARLY_LISTS)[number], now = new Date()): Promise<CollectorResult> {
  const had = kept.get(l.name);
  if (had && now.getTime() - had.at < 6 * 3600_000) return had.r;
  const r = (async (): Promise<CollectorResult> => {
    try {
      const res = await fetch(l.url, { cache: "no-store", headers: { "User-Agent": "CareerOS/1.0 (personal job search tool)" }, signal: AbortSignal.timeout(25_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { jobs: l.parse(await res.text(), now) };
    } catch (e) { return { jobs: [], error: (e as Error).message }; }
  })();
  kept.set(l.name, { at: now.getTime(), r });
  void r.then(x => { if (x.error) kept.delete(l.name); });
  return r;
}
