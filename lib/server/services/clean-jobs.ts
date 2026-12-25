import "server-only";
// Takes jobs that are too old (lib/job-age.ts) off a person's lists. They are
// moved, not destroyed: each can be brought back for 90 days.
import { getDb } from "../db";
import { applicationRepo, approvalRepo, notificationRepo } from "../repositories";
import { tooOld } from "../../job-age";
import type { Application } from "../../store";

export const RESTORE_DAYS = 90;
export type RemovedJob = { id: string; company: string; role: string; why: string; removedAt: string };

export function oldJobs(email: string, now = new Date()): { app: Application; why: string }[] {
  return applicationRepo.list(email).flatMap(app => { const why = tooOld(app, now); return why ? [{ app, why }] : []; });
}
export function cleanJobs(email: string, now = new Date()): number {
  const db = getDb();
  return db.transaction(() => {
    db.prepare("DELETE FROM removed_jobs WHERE user_email = ? AND removed_at < ?").run(email, new Date(now.getTime() - RESTORE_DAYS * 86_400_000).toISOString());
    const old = oldJobs(email, now);
    if (!old.length) return 0;
    for (const { app, why } of old) {
      db.prepare("INSERT OR REPLACE INTO removed_jobs (user_email, id, why, removed_at, data) VALUES (?, ?, ?, ?, ?)").run(email, app.id, why, now.toISOString(), JSON.stringify(app));
      applicationRepo.delete(email, app.id);
    }
    // Nothing that waited for a removed job may still go out, or ask for attention.
    const ids = new Set(old.map(o => o.app.id)), slugs = new Set(old.map(o => o.app.slug));
    for (const a of approvalRepo.list(email, "pending")) if (a.action.applicationId && ids.has(a.action.applicationId)) approvalRepo.resolve(email, a.id, "reject");
    for (const n of notificationRepo.list(email)) if (n.applicationSlug && slugs.has(n.applicationSlug) && !n.dismissed) notificationRepo.dismiss(email, n.id);
    return old.length;
  })();
}
export function removedJobs(email: string): RemovedJob[] {
  return (getDb().prepare("SELECT id, why, removed_at, data FROM removed_jobs WHERE user_email = ? ORDER BY removed_at DESC, id").all(email) as { id: string; why: string; removed_at: string; data: string }[])
    .map(r => { const a = JSON.parse(r.data) as Application; return { id: r.id, company: a.company, role: a.role, why: r.why, removedAt: r.removed_at }; });
}
/** The records themselves: the daily list must not choose one again. */
export const removedRecords = (email: string): Application[] => (getDb().prepare("SELECT data FROM removed_jobs WHERE user_email = ?").all(email) as { data: string }[]).map(r => JSON.parse(r.data) as Application);
/** Back on the list, and kept from now on. */
export function restoreJob(email: string, id: string): boolean {
  const db = getDb(), r = db.prepare("SELECT data FROM removed_jobs WHERE user_email = ? AND id = ?").get(email, id) as { data: string } | undefined;
  if (!r) return false;
  db.transaction(() => { applicationRepo.save(email, { ...(JSON.parse(r.data) as Application), keep: true }); db.prepare("DELETE FROM removed_jobs WHERE user_email = ? AND id = ?").run(email, id); })();
  return true;
}
