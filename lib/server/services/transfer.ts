import "server-only";
// What a downloaded copy of an account holds beyond the main records, and
// putting it back. Only the names listed here are ever read back in: a file
// cannot bring allowances, sign-ins, plans or a mailbox with it.
import { getDb } from "../db";
import { getUserSingleton, setUserSingleton } from "../user-singletons";

export const CARRIED = ["career_plan", "aim", "known", "portfolio_sources", "portfolio_catalog", "daily_settings", "daily_scores", "daily_worth", "answer_sheet", "saved_answers", "my_opportunities", "open_help", "open_help_mine", "playbook", "playbook_proposals", "mail_from", "mail_log", "jd_fingerprints"] as const;

export function moreOf(email: string): { kept: Record<string, unknown>; removedJobs: unknown[]; feedback: unknown[]; approvals: unknown[] } {
  const db = getDb(), kept: Record<string, unknown> = {};
  for (const k of CARRIED) { const v = getUserSingleton(email, k); if (v != null) kept[k] = v; }
  return {
    kept,
    removedJobs: db.prepare("SELECT id, why, removed_at AS removedAt, data FROM removed_jobs WHERE user_email = ?").all(email).map(r => { const x = r as { data: string }; return { ...x, data: JSON.parse(x.data) }; }),
    // For the person to read; these are a history and are not put back.
    feedback: db.prepare("SELECT at, kind, data FROM feedback_events WHERE user_email = ? ORDER BY id").all(email),
    approvals: db.prepare("SELECT id, action, status, created_at FROM approvals WHERE user_email = ? ORDER BY created_at").all(email),
  };
}
export function putBack(email: string, more: unknown, replace: boolean): void {
  const m = (more ?? {}) as { kept?: Record<string, unknown>; removedJobs?: { id?: unknown; why?: unknown; removedAt?: unknown; data?: unknown }[] };
  for (const k of CARRIED) if (m.kept?.[k] != null && (replace || getUserSingleton(email, k) == null)) setUserSingleton(email, k, m.kept[k]);
  for (const r of Array.isArray(m.removedJobs) ? m.removedJobs : []) if (typeof r.id === "string" && r.data && typeof r.data === "object") getDb().prepare("INSERT OR IGNORE INTO removed_jobs (user_email, id, why, removed_at, data) VALUES (?, ?, ?, ?, ?)").run(email, r.id, String(r.why ?? ""), typeof r.removedAt === "string" ? r.removedAt : new Date().toISOString(), JSON.stringify(r.data));
}
/** What is wrong with a file before anything is touched, or null. */
export function importProblem(data: Record<string, unknown>): string | null {
  const list = (k: string) => data[k] === undefined || data[k] === null || Array.isArray(data[k]);
  if (!["applications", "profile", "contacts", "growth", "careerPlan", "companyTargets"].some(k => data[k] != null)) return "This file is not a copy of an account from this app. Nothing was changed.";
  if (!list("applications") || !list("contacts") || !list("notifications") || !list("automationRuns")) return "This file is damaged. Nothing was changed.";
  const bad = ((data.applications ?? []) as { id?: unknown; slug?: unknown; company?: unknown }[]).findIndex(a => !a || typeof a.id !== "string" || typeof a.slug !== "string" || typeof a.company !== "string");
  if (bad >= 0) return `Job ${bad + 1} in this file is damaged. Nothing was changed.`;
  return ((data.contacts ?? []) as { name?: unknown }[]).some(c => !c || typeof c.name !== "string") ? "A contact in this file is damaged. Nothing was changed." : null;
}
