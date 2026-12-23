import "server-only";
import { fetchWithRetry } from "./http";
import { htmlToText } from "../../../jd-fetch";
import type { CollectorResult, JobCollector, JobResult } from "./types";

// Hacker News "Ask HN: Who is hiring?" (the monthly thread by the account
// whoishiring), through the public Algolia API. Keyless: two calls per scan.
// A posting's first line reads "Company | Role | Location | ...", in any
// order after the company; a comment without that shape is skipped.
const API = "https://hn.algolia.com/api/v1";
const ROLE = /\b(engineer|developer|manager|lead|head|director|strateg\w+|architect|consultant|designer|scientist|analyst|founder|founding|product|operations|sales|marketing|success|deployed|officer|associate|partner|roles?|positions?)\b/i;
const NOT_ROLE = /^(https?:|www\.|full[- ]?time|part[- ]?time|contract|remote|onsite|on-site|hybrid|visa|\$|€|£)/i;

export function parseHiringComment(html: string, id: number | string, createdAt?: string): JobResult[] {
  const text = htmlToText(html);
  const parts = (text.split("\n").map(l => l.trim()).find(Boolean) ?? "").split("|").map(p => p.trim()).filter(Boolean);
  if (parts.length < 3) return [];
  const company = parts[0].replace(/\s*\(.*?\)\s*/g, " ").replace(/https?:\S+/g, "").trim();
  if (!company || company.length > 60) return [];
  const rest = parts.slice(1);
  const role = rest.find(p => ROLE.test(p) && !NOT_ROLE.test(p) && p.length <= 160);
  if (!role) return [];
  const location = rest.find(p => p !== role && (/\b(remote|hybrid|on-?site)\b/i.test(p) || /[A-Z][a-z]+(,| \/|$)/.test(p)) && !/^(https?:|full|part|\$)/i.test(p));
  return [{
    title: role, company, ...(location ? { location: location.slice(0, 120) } : {}),
    url: `https://news.ycombinator.com/item?id=${id}`, source: "hackernews", publishedDate: createdAt,
    snippet: text.slice(0, 240), descriptionHtml: html, externalId: String(id), via: "Hacker News",
    ...(/\bremote\b/i.test(parts.join(" ")) ? { remote: true } : {}),
  }];
}

export const hackerNewsCollector: JobCollector = {
  name: "hackernews",
  async collect(): Promise<CollectorResult> {
    try {
      const get = async (path: string) => {
        const res = await fetchWithRetry(`${API}${path}`, { cache: "no-store" }, { timeoutMs: 30_000 });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      };
      const list = await get("/search_by_date?tags=story,author_whoishiring&hitsPerPage=10");
      const story = (list?.hits ?? []).find((h: any) => /who is hiring/i.test(h?.title ?? ""));
      if (!story?.objectID) return { jobs: [], error: "Hacker News: no hiring thread found" };
      const thread = await get(`/items/${story.objectID}`);
      return { jobs: (thread?.children ?? []).flatMap((c: any) => (typeof c?.text === "string" ? parseHiringComment(c.text, c.id, c.created_at) : [])) };
    } catch (e: any) {
      return { jobs: [], error: `Hacker News fetch failed: ${e?.message ?? "unknown error"}` };
    }
  },
};
