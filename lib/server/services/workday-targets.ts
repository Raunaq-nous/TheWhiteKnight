import "server-only";
// Workday tenants are verified BEFORE a target is saved: its public careers
// page is loaded (collectors/workday.ts verifyWorkdayBoard). A tenant that
// moved (e.g. wd1 -> wd12) is saved at its current host and site; one that
// fails verification is saved but PAUSED (source health), with the reason,
// so scans skip it until it is fixed or resumed.
import type { CompanyTarget } from "../../company-targets";
import { verifyWorkdayBoard } from "./collectors/workday";
import { dbSourceHealth, type SourceHealthStore } from "../source-health";

export type WorkdayTargetReport = { id: string; name: string; status: "verified" | "moved" | "paused"; detail: string };

export async function verifyWorkdayTargets(
  targets: CompanyTarget[],
  previous: CompanyTarget[] = [],
  deps: { fetchImpl?: typeof fetch; health?: SourceHealthStore } = {},
): Promise<{ targets: CompanyTarget[]; reports: WorkdayTargetReport[] }> {
  const health = deps.health ?? dbSourceHealth();
  const reports: WorkdayTargetReport[] = [];
  const out: CompanyTarget[] = [];
  for (const t of targets) {
    const before = previous.find(p => p.id === t.id);
    const changed = !before || before.careersUrl !== t.careersUrl || before.atsTenant !== t.atsTenant || before.ats !== t.ats;
    if (t.ats !== "workday" || !changed) { out.push(t); continue; }
    const key = `workday:${t.id}`;
    const label = `workday (${t.name})`;
    const v = await verifyWorkdayBoard({ tenant: t.atsTenant, careersUrl: t.careersUrl }, deps.fetchImpl);
    if (!v.ok || !v.board) {
      health.pause(key, label, `failed verification: ${v.reason}`);
      reports.push({ id: t.id, name: t.name, status: "paused", detail: v.reason });
      out.push(t);
      continue;
    }
    health.resume(key);
    const updated = v.moved ? { ...t, careersUrl: v.careersUrl!, atsTenant: `${v.board.tenant}/${v.board.wd}/${v.board.site}` } : t;
    reports.push({ id: t.id, name: t.name, status: v.moved ? "moved" : "verified", detail: v.reason });
    out.push(updated);
  }
  return { targets: out, reports };
}
