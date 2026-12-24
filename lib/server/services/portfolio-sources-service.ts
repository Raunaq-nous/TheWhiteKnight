import "server-only";
// Reads a person's own portfolio sources into catalogue entries. Their site
// is fetched like any visitor would (public pages only, lib/server/
// public-fetch.ts); GitHub through its public API with no token.

import { chatJSON, type ProviderSettings } from "../../ai-client";
import { htmlToText } from "../../jd-fetch";
import type { CatalogTool } from "../../portfolio-catalog";
import { closedSite, githubUser, pickRepos, repoToTool, siteLinks, websiteUrl, WorkSchema, workPrompt, workToTools, type GithubRepo, type PortfolioSources, type SitePage, type WorkFound } from "../../portfolio-sources";
import { readPublicText } from "../public-fetch";

const MAX_PAGES = 14;
const PAGE_CHARS = 4_500;
type Read = { tools: CatalogTool[]; problems: string[] };

const titleOf = (html: string) => htmlToText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(0, 120);

export async function readSite(url: string): Promise<{ pages: SitePage[]; problems: string[] }> {
  const closed = closedSite(url);
  if (closed) return { pages: [], problems: [`${closed} does not let software read its pages. ${closed === "LinkedIn" ? "On your LinkedIn profile choose More, then Save to PDF, and upload that." : "Upload a PDF of your work, or give your own website."}`] };
  const pages: SitePage[] = [], problems: string[] = [];
  const add = async (u: string): Promise<string | null> => {
    const r = await readPublicText(u, { headers: { Accept: "text/html", "User-Agent": "CareerOS/1.0 (reads its user's own portfolio)" } });
    if (!r.ok || !/html/.test(r.type || "html")) throw new Error(`answered ${r.status}`);
    const text = htmlToText(r.text).slice(0, PAGE_CHARS);
    if (text.length > 80) pages.push({ url: u, title: titleOf(r.text), text });
    return r.text;
  };
  let home: string | null;
  try { home = await add(url); } catch (e) { return { pages, problems: [`Your website could not be read: ${(e as Error).message}.`] }; }
  const queue = siteLinks(home ?? "", url);
  const more = new Set(queue);
  let failed = 0;
  // Two rounds: links from the home page, then links those pages add (a "Work" page listing the projects).
  for (let round = 0; round < 2 && pages.length < MAX_PAGES; round++) {
    const batch = queue.splice(0, Math.min(queue.length, MAX_PAGES - pages.length));
    const htmls = await Promise.all(batch.map(u => add(u).catch(() => { failed++; return null; })));
    batch.forEach((u, i) => { for (const l of siteLinks(htmls[i] ?? "", u)) if (!more.has(l) && l !== url) { more.add(l); queue.push(l); } });
    if (!queue.length) break;
  }
  if (failed) problems.push(`${failed} page${failed === 1 ? "" : "s"} of your website could not be read.`);
  if (!pages.length) problems.push("Your website has almost no text that software can read (it may draw everything as pictures). Upload a PDF, or tell us about each project.");
  return { pages: pages.slice(0, MAX_PAGES), problems };
}

async function workFrom(pages: SitePage[], kind: "website" | "pdf", home: string | undefined, providerSettings?: ProviderSettings): Promise<Read> {
  if (!pages.length) return { tools: [], problems: [] };
  const out = await chatJSON<WorkFound>([{ role: "user", content: workPrompt(pages, kind) }], { temperature: 0.1, maxTokens: 6_000, task: "profile_extraction" }, providerSettings, WorkSchema as never);
  const { tools, dropped } = workToTools(out, pages, kind, home);
  return { tools, problems: dropped ? [`${dropped} item${dropped === 1 ? " was" : "s were"} left out because ${dropped === 1 ? "its" : "their"} text could not be found in your ${kind === "pdf" ? "PDF" : "website"}.`] : [] };
}

export async function readGithub(user: string, home: string | undefined, f: typeof fetch = fetch): Promise<Read> {
  const get = (path: string, accept: string) => f(`https://api.github.com${path}`, { headers: { Accept: accept, "User-Agent": "CareerOS" }, signal: AbortSignal.timeout(20_000) });
  const res = await get(`/users/${user}/repos?per_page=100&sort=pushed`, "application/vnd.github+json");
  if (res.status === 404) return { tools: [], problems: [`There is no GitHub user called ${user}.`] };
  if (!res.ok) return { tools: [], problems: [`GitHub answered ${res.status}${res.status === 403 || res.status === 429 ? ": it limits how often it can be read; try again in an hour" : ""}.`] };
  const repos = pickRepos(await res.json() as GithubRepo[], user);
  if (!repos.length) return { tools: [], problems: [`${user} has no public projects of their own on GitHub.`] };
  const tools = await Promise.all(repos.map(async r => {
    const readme = await get(`/repos/${user}/${r.name}/readme`, "application/vnd.github.raw").then(x => (x.ok ? x.text() : null), () => null);
    return repoToTool(r, readme?.slice(0, 20_000) ?? null, home);
  }));
  return { tools, problems: [] };
}

/** Everything a person's sources show. One failing source never hides the others. */
export async function readSources(s: PortfolioSources, providerSettings?: ProviderSettings): Promise<Read> {
  const site = websiteUrl(s.website), user = githubUser(s.github);
  const home = site && !closedSite(site) ? site : user ? `https://github.com/${user}` : undefined;
  const parts = await Promise.all([
    site ? (async (): Promise<Read> => { const r = await readSite(site); const w = await workFrom(r.pages, "website", home, providerSettings); return { tools: w.tools, problems: [...r.problems, ...w.problems] }; })().catch(e => ({ tools: [], problems: [`Your website: ${(e as Error).message}`] })) : null,
    user ? readGithub(user, home).catch(e => ({ tools: [], problems: [`GitHub: ${(e as Error).message}`] })) : s.github?.trim() ? { tools: [], problems: ["That does not look like a GitHub user name."] } : null,
    s.pdfText ? workFrom([{ url: "", title: s.pdfName ?? "Portfolio", text: s.pdfText.slice(0, 40_000) }], "pdf", home, providerSettings).catch(e => ({ tools: [], problems: [`Your portfolio PDF: ${(e as Error).message}`] })) : null,
  ]);
  const read = parts.filter((p): p is Read => !!p);
  // The same piece on the website and on GitHub is one: the website's telling wins, GitHub's links are kept.
  const byName = new Map<string, CatalogTool>();
  for (const t of read.flatMap(p => p.tools)) {
    const k = t.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    const had = byName.get(k);
    byName.set(k, had ? { ...had, links: { ...t.links, ...had.links, page: had.links.page || t.links.page }, tags: [...new Set([...had.tags, ...t.tags])].slice(0, 8), what: had.what.length ? had.what : t.what } : t);
  }
  return { tools: [...byName.values()], problems: read.flatMap(p => p.problems) };
}
