import "server-only";
// THE DAILY RUN, for every person with a profile. Each one's boards are read
// for the roles they are going for (no AI cost) and new ones are announced;
// then their own automation runs if they switched it on. One person's
// failure never stops the next.

import { listUsers } from "../auth";
import { notificationRepo, profileRepo } from "../repositories";
import { savedPlan } from "../personal";
import { isOwner, runAs } from "../usage";
import { lastAiRoleSearch, runAiRoleSearch, withPipeline } from "./ai-role-search";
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
  if (fresh.length) notificationRepo.add(email, {
    type: "automation_run", title: `${fresh.length} new role${fresh.length === 1 ? "" : "s"} for you today`,
    body: `${fresh.slice(0, 3).map(r => `${r.company}: ${r.title}`).join("; ")}${fresh.length > 3 ? `; and ${fresh.length - 3} more` : ""}. Open Batch to choose which to score.`,
  });
  return { ran: true, fresh: fresh.length };
}

export type DailyResult = { email: string; roles: { ran: boolean; fresh: number } | null; run: AutomationRunLog | null; error?: string };

export async function runDaily(now = new Date(), deps = { roles: dailyRoles, automation: runAutomation }): Promise<DailyResult[]> {
  const out: DailyResult[] = [];
  for (const email of listUsers()) {
    const r: DailyResult = { email, roles: null, run: null };
    await runAs(email, async () => {
      try { r.roles = await deps.roles(email, now); } catch (e) { r.error = `roles: ${(e as Error).message}`; }
      try { r.run = await deps.automation(email, now, { scheduled: true }); } catch (e) { r.error = [r.error, `automation: ${(e as Error).message}`].filter(Boolean).join("; "); }
    });
    if (r.error) console.error(`[CareerOS] daily run for ${isOwner(email) ? "the owner" : "an invited person"} had a problem: ${r.error}`);
    out.push(r);
  }
  return out;
}
