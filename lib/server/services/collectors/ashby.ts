import "server-only";
import { boardError, fetchWithRetry } from "./http";
import type { CollectorInput, CollectorResult, JobCollector } from "./types";

// The posting API names it `location` (plus `secondaryLocations`); older
// payloads used `locationName`. Every location is kept, so a role open in
// several cities is found for each of them.
function ashbyLocation(j: any): string | undefined {
  const all = [j.location ?? j.locationName, ...(Array.isArray(j.secondaryLocations) ? j.secondaryLocations.map((s: any) => s?.location) : [])];
  const names = [...new Set(all.filter((x): x is string => typeof x === "string" && !!x.trim()))];
  return names.length ? names.join("; ") : undefined;
}

// Public Ashby job-board API. No key required.
async function fetchAshby(tenant: string, companyName: string): Promise<CollectorResult> {
  try {
    const res = await fetchWithRetry(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(tenant)}`, { cache: "no-store" }, { timeoutMs: 45_000 });
    if (!res.ok) return { jobs: [], error: boardError("Ashby", tenant, res.status) };
    const data = await res.json();
    return {
      jobs: (data.jobs ?? []).filter((j: any) => j.isListed !== false).map((j: any) => ({
        title: j.title,
        company: companyName,
        location: ashbyLocation(j),
        url: j.jobUrl ?? `https://jobs.ashbyhq.com/${tenant}/${j.id}`,
        source: "ashby" as const,
        publishedDate: j.publishedAt,
        descriptionHtml: j.descriptionHtml ?? j.description,
        ...(typeof j.applyUrl === "string" ? { applyUrl: j.applyUrl } : {}),
        ...(j.workplaceType || typeof j.isRemote === "boolean" ? { remote: j.workplaceType ? j.workplaceType === "Remote" : j.isRemote } : {}),
        ...(typeof j.employmentType === "string" ? { kindHint: j.employmentType.replace(/([a-z])([A-Z])/g, "$1 $2") } : {}),
      })),
    };
  } catch (e: any) {
    return { jobs: [], error: e?.message ?? "Ashby fetch failed" };
  }
}

export const ashbyCollector: JobCollector = {
  name: "ashby",
  async collect(input: CollectorInput): Promise<CollectorResult> {
    if (!input.tenant) return { jobs: [] };
    return fetchAshby(input.tenant, input.companyName ?? input.tenant);
  },
};
