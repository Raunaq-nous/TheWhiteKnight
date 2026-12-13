import "server-only";
import type { CollectorInput, CollectorResult, JobCollector, JobResult } from "./types";

// Public Workday "cxs" job-search API used by every *.myworkdayjobs.com
// careers site. No key required. 20 postings per page; we paginate by
// offset until the board's reported total (capped by maxPages).

export type WorkdayBoard = { tenant: string; wd: string; site: string; host: string };

const PAGE_SIZE = 20;
const DEFAULT_MAX_PAGES = 50;
const LOCALE_RE = /^[a-z]{2}(-[A-Za-z]{2,4})?$/;

// Parses "tenant/wd5/site" or a careers URL like
// https://acme.wd5.myworkdayjobs.com/en-US/External.
export function parseWorkdayBoard(input: { tenant?: string; careersUrl?: string }): WorkdayBoard | null {
  const fromUrl = (raw: string): WorkdayBoard | null => {
    try {
      const u = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
      const m = u.hostname.toLowerCase().match(/^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/);
      if (!m) return null;
      const segs = u.pathname.split("/").filter(Boolean);
      let i = 0;
      if (segs[i] === "wday" && segs[i + 1] === "cxs") i += 3; // /wday/cxs/{tenant}/{site}
      else if (segs[i] && LOCALE_RE.test(segs[i])) i += 1;
      const site = segs[i];
      if (!site) return null;
      return { tenant: m[1], wd: m[2], site, host: u.hostname.toLowerCase() };
    } catch {
      return null;
    }
  };
  if (input.careersUrl) {
    const b = fromUrl(input.careersUrl);
    if (b) return b;
  }
  if (input.tenant) {
    const parts = input.tenant.split("/").map((s) => s.trim()).filter(Boolean);
    if (parts.length === 3 && /^wd\d+$/i.test(parts[1])) {
      const [tenant, wd, site] = parts;
      return { tenant: tenant.toLowerCase(), wd: wd.toLowerCase(), site, host: `${tenant.toLowerCase()}.${wd.toLowerCase()}.myworkdayjobs.com` };
    }
    const b = fromUrl(input.tenant);
    if (b) return b;
  }
  return null;
}

// Polite inter-page delay; zero under test. Overridable for callers/tests.
export const workdayOptions = { pageDelayMs: process.env.NODE_ENV === "test" ? 0 : 400 };

const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

function mapPosting(p: any, board: WorkdayBoard, company: string): JobResult | null {
  if (!p || typeof p.title !== "string" || typeof p.externalPath !== "string") return null;
  const path = p.externalPath.startsWith("/") ? p.externalPath : `/${p.externalPath}`;
  const url = `https://${board.host}/${board.site}${path}`;
  const bullet = Array.isArray(p.bulletFields) ? p.bulletFields[0] : undefined;
  const job: JobResult = {
    title: p.title,
    company,
    url,
    source: "workday",
    externalId: typeof bullet === "string" && bullet ? bullet : p.externalPath,
    applyUrl: `${url}/apply`,
  };
  if (typeof p.locationsText === "string" && p.locationsText) job.location = p.locationsText;
  if (typeof p.postedOn === "string" && p.postedOn) job.publishedDate = p.postedOn;
  if (job.location && /remote/i.test(job.location)) job.remote = true;
  return job;
}

// Workday's search box takes a few plain words. A long phrase with commas,
// quotes or boolean words (our scan query joins every target title) is
// rejected with 422, so it is reduced to at most MAX_SEARCH_WORDS plain words.
export const MAX_SEARCH_WORDS = 4;
const SEARCH_STOPWORDS = new Set(["or", "and", "not", "the", "of", "for", "to", "in", "at", "an"]);
export function workdaySearchText(query: string | undefined): string {
  const words = (query ?? "").replace(/[^\p{L}\p{N}\s+#.-]/gu, " ").split(/\s+/).filter(w => w.length > 1 && !SEARCH_STOPWORDS.has(w.toLowerCase()));
  return [...new Set(words.map(w => w.toLowerCase()))].slice(0, MAX_SEARCH_WORDS).join(" ").slice(0, 60);
}

type WorkdayReply = { ok: true; data: any } | { ok: false; status: number; detail: string };

/** The exact request a scan sends for one page (also printed by npm run probe:sources). */
export function workdayRequest(board: WorkdayBoard, offset: number, searchText: string): { url: string; init: RequestInit & { headers: Record<string, string>; body: string } } {
  const origin = `https://${board.host}`;
  return {
    url: `https://${board.host}/wday/cxs/${board.tenant}/${board.site}/jobs`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        // The careers site's own page makes this request, so Workday sees the same context.
        Origin: origin,
        Referer: `${origin}/${board.site}`,
        "Accept-Language": "en-US",
        "User-Agent": "Mozilla/5.0 (compatible; CareerOS job search)",
      },
      body: JSON.stringify({ appliedFacets: {}, limit: PAGE_SIZE, offset, searchText }),
      cache: "no-store",
    },
  };
}

async function postWorkday(board: WorkdayBoard, _endpoint: string, offset: number, searchText: string): Promise<WorkdayReply> {
  const { url, init } = workdayRequest(board, offset, searchText);
  const res = await fetch(url, init);
  if (res.ok) return { ok: true, data: await res.json() };
  // Keep a short piece of the reply: a 422 names the field it dislikes.
  const detail = typeof res.text === "function" ? (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160) : "";
  return { ok: false, status: res.status ?? 0, detail };
}

async function fetchWorkday(board: WorkdayBoard, input: CollectorInput, company: string): Promise<CollectorResult> {
  const endpoint = `https://${board.host}/wday/cxs/${board.tenant}/${board.site}/jobs`;
  const maxPages = Math.max(1, input.maxPages ?? DEFAULT_MAX_PAGES);
  const jobs: JobResult[] = [];
  const seen = new Set<string>();
  let total = 0;
  let offset = 0;
  let searchText = workdaySearchText(input.query);
  try {
    for (let page = 0; page < maxPages; page++) {
      if (page > 0) await sleep(workdayOptions.pageDelayMs);
      let reply = await postWorkday(board, endpoint, offset, searchText);
      // 422 on the first request: the search text is the usual cause. Ask for
      // the whole board instead (the scan filters by keyword afterwards).
      if (!reply.ok && reply.status === 422 && page === 0 && searchText) {
        searchText = "";
        reply = await postWorkday(board, endpoint, offset, searchText);
      }
      if (!reply.ok) {
        // A 422 past the first page means the board has no more pages to give
        // (Workday refuses an offset beyond what it will serve): that is the
        // end of the results, not a failure.
        if (reply.status === 422 && page > 0) break;
        const error = `Workday HTTP ${reply.status || "error"}${reply.detail ? `: ${reply.detail}` : ""}`;
        return page === 0 ? { jobs: [], error } : { jobs, error };
      }
      const data: any = reply.data;
      if (!data || typeof data !== "object" || !Array.isArray(data.jobPostings)) {
        const error = "Workday: malformed response";
        return page === 0 ? { jobs: [], error } : { jobs, error };
      }
      // Some tenants only report total on offset 0: keep the first non-zero.
      if (!total && typeof data.total === "number" && data.total > 0) total = data.total;
      for (const p of data.jobPostings) {
        const j = mapPosting(p, board, company);
        if (j && !seen.has(j.url)) { seen.add(j.url); jobs.push(j); }
      }
      offset += PAGE_SIZE;
      if (data.jobPostings.length === 0 || offset >= total) break;
    }
    return { jobs };
  } catch (e: any) {
    return { jobs: jobs.length ? jobs : [], error: e?.message ?? "Workday fetch failed" };
  }
}

export const workdayCollector: JobCollector = {
  name: "workday",
  async collect(input: CollectorInput): Promise<CollectorResult> {
    try {
      if (!input.tenant && !input.careersUrl) return { jobs: [] };
      const board = parseWorkdayBoard(input);
      if (!board) {
        if (!input.tenant) return { jobs: [] };
        return { jobs: [], error: "Workday: could not derive tenant/wdN/site from tenant or careersUrl" };
      }
      return await fetchWorkday(board, input, input.companyName ?? board.tenant);
    } catch (e: any) {
      return { jobs: [], error: e?.message ?? "Workday collector failed" };
    }
  },
};

export type WorkdayVerification = { ok: boolean; board: WorkdayBoard | null; careersUrl: string | null; moved: boolean; reason: string };

/**
 * Verifies a Workday tenant by loading its PUBLIC careers page
 * (https://{tenant}.wd{N}.myworkdayjobs.com/{site}). A redirect to another
 * myworkdayjobs host (e.g. wd1 -> wd12) is adopted as the tenant's current
 * host and site. Fails when the page does not load or leaves Workday.
 */
export async function verifyWorkdayBoard(input: { tenant?: string; careersUrl?: string }, fetchImpl: typeof fetch = fetch, timeoutMs = 15_000): Promise<WorkdayVerification> {
  const board = parseWorkdayBoard(input);
  if (!board) return { ok: false, board: null, careersUrl: null, moved: false, reason: "not a Workday careers URL (expected https://{tenant}.wd{N}.myworkdayjobs.com/{site})" };
  const url = `https://${board.host}/${board.site}`;
  try {
    const res = await fetchImpl(url, { method: "GET", redirect: "follow", headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; CareerOS job search)" }, signal: AbortSignal.timeout(timeoutMs) });
    const finalUrl = res.url || url;
    if (!res.ok) return { ok: false, board, careersUrl: url, moved: false, reason: `the public careers page answered HTTP ${res.status}` };
    const landed = parseWorkdayBoard({ careersUrl: finalUrl });
    if (!landed) return { ok: false, board, careersUrl: url, moved: false, reason: `the careers page redirected away from Workday (${new URL(finalUrl).hostname})` };
    const moved = landed.host !== board.host || landed.site !== board.site;
    return { ok: true, board: landed, careersUrl: `https://${landed.host}/${landed.site}`, moved, reason: moved ? `moved to ${landed.host}/${landed.site}` : "verified" };
  } catch (e) {
    return { ok: false, board, careersUrl: url, moved: false, reason: `the public careers page did not load (${(e as Error).message})` };
  }
}
