// HOW OFTEN A COMPANY LETS ONE PERSON APPLY. Only limits a company states
// itself, each with where it says so (checked 2026-12-24). For everyone else
// a limit of our own keeps one company from filling the list: many similar
// applications to one employer read as spam. Pure and client-safe.

import { namesMatch } from "./profile-merge";
import type { Application } from "./store";

export type CompanyLimit = { company: string; max: number; days: number; says: string; source: string };
export const STATED_LIMITS: CompanyLimit[] = [
  { company: "OpenAI", max: 5, days: 180, says: "no more than 5 applications in any 180 days", source: "https://jobs.ashbyhq.com/openai/73875295-889e-4373-b20f-654e85c66ba4/application" },
  { company: "Cohere", max: 5, days: 90, says: "not apply more than 5 times in any 90 day span", source: "https://jobs.ashbyhq.com/cohere/c0cab8c2-7215-449b-92c8-44b48c313514/application" },
  { company: "Google", max: 3, days: 30, says: "up to three jobs within a rolling 30 day window", source: "https://support.google.com/googlecareers/answer/6095391" },
];
export const OUR_LIMIT = { max: 3, days: 30 };

// "rejected" alone is not here: a job can be archived without ever being applied to.
const SENT = new Set(["applied", "interview", "offer"]);

/** When it was applied to: the stamped date, else (older records) its last change. Null when it has not been. */
export function appliedOn(a: Pick<Application, "status" | "appliedAt" | "updatedAt">): string | null {
  return a.appliedAt ?? (SENT.has(a.status) ? a.updatedAt : null);
}

export type LimitState = { used: number; max: number; days: number; left: number; stated: CompanyLimit | null; /** When the next one opens, if none is left. */ nextOn: string | null };

export function limitFor(company: string, apps: Pick<Application, "company" | "status" | "appliedAt" | "updatedAt">[], now = new Date()): LimitState {
  const stated = STATED_LIMITS.find(l => namesMatch(l.company, company)) ?? null;
  const { max, days } = stated ?? OUR_LIMIT;
  const since = now.getTime() - days * 86_400_000;
  const dates = apps.filter(a => namesMatch(a.company, company)).map(appliedOn).filter((d): d is string => !!d && new Date(d).getTime() > since).sort();
  const left = Math.max(0, max - dates.length);
  return { used: dates.length, max, days, left, stated, nextOn: left ? null : new Date(new Date(dates[dates.length - max]).getTime() + days * 86_400_000).toISOString().slice(0, 10) };
}
