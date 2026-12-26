import "server-only";
// THE DAILY RUN, for every person with a profile. Each one's boards are read
// for the roles they are going for, the new ones are scored and the best few
// drafted (daily-list-service.ts); then their own automation, if switched on,
// adds what job alerts and other sources bring. One person's
// failure never stops the next.

import { cleanJobs } from "./clean-jobs";
import { makeBackup } from "../backup";
import { isDeleted, listUsers } from "../auth";
import { notificationRepo, profileRepo } from "../repositories";
import { savedPlan } from "../personal";
import { isOwner, runAs } from "../usage";
import { lastAiRoleSearch, runAiRoleSearch, withPipeline } from "./ai-role-search";
import { refreshHelp } from "./open-help-service";
import { remindDeadlines } from "./opportunities-service";
import { getDailySettings, listsAtOnce, runDailyList } from "./daily-list-service";
import type { DailyRun } from "../../daily-list";
import { runAutomation } from "./automation-service";
import type { AutomationRunLog } from "../../automation-settings";

const MIN_GAP_MS = 20 * 3600_000;

/** Reads the boards for one person, at most once in 20 hours, and says what is new. */
export async function dailyRoles(email: string, now = new Date(), search: typeof runAiRoleSearch = runAiRoleSearch): Promise<{ ran: boolean; fresh: number }> {
  if (!profileRepo.get(email) || (!isOwner(email) && !savedPlan(email)?.confirmed)) return { ran: false, fresh: 0 };
  const before = lastAiRoleSearch(email);
  if (before && now.getTime() - new Date(before.ranAt).getTime() < MIN_GAP_MS) return { ran: false, fresh: 0 };
  const after = withPipeline(email, await search(email));
  const known = new Set((before?.roles ?? []).map(r => r.url));
  const fresh = after.roles.filter(r => r.inPlace && !r.inPipeline && !known.has(r.url));
  // With the daily list on, its own message says what is worth opening.
  if (fresh.length && !getDailySettings(email).on) notificationRepo.add(email, {
    type: "automation_run", title: `${fresh.length} new role${fresh.length === 1 ? "" : "s"} for you today`,
    body: `${fresh.slice(0, 3).map(r => `${r.company}: ${r.title}`).join("; ")}${fresh.length > 3 ? `; and ${fresh.length - 3} more` : ""}. Open Batch to choose which to score.`,
  });
  return { ran: true, fresh: fresh.length };
}

export type DailyResult = { email: string; roles: { ran: boolean; fresh: number } | null; list: DailyRun | null; run: AutomationRunLog | null; error?: string };

export async function runDaily(now = new Date(), deps = { roles: dailyRoles, list: runDailyList as (email: string, opts: { now?: Date }) => Promise<DailyRun | null>, automation: runAutomation }): Promise<DailyResult[]> {
  const out: DailyResult[] = [];
  if (!process.env.VITEST) await makeBackup(now).catch(e => console.error("[CareerOS] no backup was made today:", (e as Error).message));
  // A few people at a time: one after another, a night would not be long enough for a crowd.
  const people = listUsers(), queue = people.map((email, i) => ({ email, i }));
  await Promise.all(Array.from({ length: listsAtOnce() }, async () => { for (let next = queue.shift(); next; next = queue.shift()) {
    const { email, i } = next;
    if (isDeleted(email)) continue;
    const r: DailyResult = { email, roles: null, list: null, run: null };
    await runAs(email, async () => {
      try { cleanJobs(email, now); } catch (e) { console.error("[CareerOS] old jobs were not taken off:", (e as Error).message); }
      try { r.roles = await deps.roles(email, now); } catch (e) { r.error = `roles: ${(e as Error).message}`; }
      try { remindDeadlines(email, now); } catch { /* a reminder must not stop the day */ }
      try { r.list = await deps.list(email, { now }); if (r.list?.error) r.error = [r.error, `list: ${r.list.error}`].filter(Boolean).join("; "); } catch (e) { r.error = [r.error, `list: ${(e as Error).message}`].filter(Boolean).join("; "); }
      try { await refreshHelp(email, now); } catch { /* the weekly look for projects must not stop the day */ }
      try { r.run = await deps.automation(email, now, { scheduled: true }); } catch (e) { r.error = [r.error, `automation: ${(e as Error).message}`].filter(Boolean).join("; "); }
    });
    if (r.error) console.error(`[CareerOS] daily run for ${isOwner(email) ? "the owner" : "an invited person"} had a problem: ${r.error}`);
    out[i] = r;
  } }));
  return out.filter(Boolean);
}
