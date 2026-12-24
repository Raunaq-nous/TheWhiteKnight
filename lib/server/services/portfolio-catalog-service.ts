import "server-only";
// Reads the portfolio and SpurLabs repositories (both public) and keeps the
// catalogue (lib/portfolio-catalog.ts) fresh: re-read when older than
// CATALOG_MAX_AGE_MS or on demand. If a read fails, the last good copy stays
// in use and says so. A token is only needed if a repository is ever made
// private: PORTFOLIO_GITHUB_TOKEN, or the one saved in Settings, server-side.

import { PORTFOLIO_REPO, SPURLABS_REPO } from "../../portfolio-config";
import {
  buildCatalog, slugsFrom, spurToolIds, PORTFOLIO_FILES, SPURLABS_REGISTRY, tourPath, spurCaptionPath,
  type CatalogFiles, type CatalogTool, type PortfolioCatalog,
} from "../../portfolio-catalog";
import { getUserSingleton, setUserSingleton } from "../user-singletons";
import { settingsRepo } from "../repositories";
import { isAdminAccount } from "../usage";
import { readSources } from "./portfolio-sources-service";
import { hasSources, type PortfolioSources } from "../../portfolio-sources";
import type { ProviderSettings } from "../../ai-client";

export const CATALOG_MAX_AGE_MS = 6 * 3600_000;
// Reading a personal site costs an AI call, so it is re-read daily.
export const PERSONAL_MAX_AGE_MS = 24 * 3600_000;
const KEY = "portfolio_catalog";
const CONCURRENCY = 8;

type Repo = { owner: string; repo: string; branch: string };

export function portfolioToken(userEmail: string | null | undefined, env: Record<string, string | undefined> = process.env): string | null {
  const saved = userEmail ? settingsRepo.getIntegrationSettings(userEmail).portfolioGithubToken?.trim() : "";
  return saved || env.PORTFOLIO_GITHUB_TOKEN?.trim() || null;
}

/** One file's text, or null when it does not exist. Tries without a token first; throws on a network or server failure. */
export async function readRepoFile(r: Repo, path: string, token: string | null): Promise<string | null> {
  const url = `https://raw.githubusercontent.com/${r.owner}/${r.repo}/${r.branch}/${path.split("/").map(encodeURIComponent).join("/")}`;
  const get = (headers: Record<string, string>) => fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  let res = await get({});
  // GitHub throttles bursts: wait and try again, twice.
  for (let i = 1; i <= 2 && (res.status === 429 || res.status >= 500); i++) {
    await new Promise(done => setTimeout(done, process.env.VITEST ? 0 : i * 2_000));
    res = await get({});
  }
  if (!res.ok && token && (res.status === 404 || res.status === 401 || res.status === 403)) res = await get({ Authorization: `Bearer ${token}` });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${r.repo}/${path}`);
  return res.text();
}

async function readAll(r: Repo, paths: string[], token: string | null, failures: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const queue = [...paths];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let p = queue.shift(); p !== undefined; p = queue.shift()) {
      try { out[p] = await readRepoFile(r, p, token); }
      catch (e) { out[p] = null; failures.push(`${r.repo}/${p}: ${(e as Error).message}`); }
    }
  }));
  return out;
}

export async function fetchCatalog(token: string | null, now = new Date()): Promise<PortfolioCatalog> {
  const failures: string[] = [];
  const [portfolio, spurlabs] = await Promise.all([
    readAll(PORTFOLIO_REPO, Object.values(PORTFOLIO_FILES), token, failures),
    readAll(SPURLABS_REPO, [SPURLABS_REGISTRY], token, failures),
  ]);
  const files: CatalogFiles = { portfolio, spurlabs };
  const [tours, captions] = await Promise.all([
    readAll(PORTFOLIO_REPO, [...new Set(Object.values(slugsFrom(portfolio)))].map(tourPath), token, failures),
    readAll(SPURLABS_REPO, spurToolIds(spurlabs[SPURLABS_REGISTRY]).map(spurCaptionPath), token, failures),
  ]);
  Object.assign(portfolio, tours);
  Object.assign(spurlabs, captions);
  const catalog = buildCatalog(files, now);
  const tools = await keepOpenLinks(catalog.tools);
  return { ...catalog, tools, problems: [...catalog.problems, ...failures] };
}

// This app's own repository and demo: never sent to an employer.
const OWN_APP = /\/TheWhiteKnight\b/i;

/** Live and code links come from the sites' data and can be private or gone: only ones that open are kept. */
export async function keepOpenLinks(tools: CatalogTool[]): Promise<CatalogTool[]> {
  const urls = [...new Set(tools.flatMap(t => [t.links.live, t.links.code]).filter((u): u is string => !!u && !OWN_APP.test(u)))];
  const open = new Set<string>();
  const queue = [...urls];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let u = queue.shift(); u; u = queue.shift()) {
      try { if ((await fetch(u, { method: "HEAD", signal: AbortSignal.timeout(15_000) })).ok) open.add(u); } catch { /* not confirmed: not offered */ }
    }
  }));
  return tools.map(t => {
    const links = { ...t.links };
    if (links.live && !open.has(links.live)) delete links.live;
    if (links.code && !open.has(links.code)) delete links.code;
    return { ...t, links };
  });
}

const SOURCES_KEY = "portfolio_sources";
/** Where this person's work is read from. Only the owner starts with the two built-in sites. */
export function getSources(userEmail: string): PortfolioSources {
  return getUserSingleton<PortfolioSources>(userEmail, SOURCES_KEY) ?? (isAdminAccount(userEmail) ? { builtIn: true } : {});
}
export function saveSources(userEmail: string, s: PortfolioSources): void {
  // Nobody else can point themselves at the owner's sites.
  setUserSingleton(userEmail, SOURCES_KEY, { ...s, builtIn: isAdminAccount(userEmail) && s.builtIn === true });
}

async function readFor(userEmail: string, now: Date, providerSettings?: ProviderSettings): Promise<PortfolioCatalog> {
  const s = getSources(userEmail);
  const [own, mine] = await Promise.all([
    s.builtIn ? fetchCatalog(portfolioToken(userEmail), now) : null,
    s.website || s.github || s.pdfText ? readSources(s, providerSettings) : null,
  ]);
  return { tools: [...(own?.tools ?? []), ...(mine?.tools ?? [])], readAt: now.toISOString(), problems: [...(own?.problems ?? []), ...(mine?.problems ?? [])] };
}

export type CatalogState = PortfolioCatalog & { stale?: boolean; changes?: { added: string[]; removed: string[] } };

/** The saved catalogue, re-read when old, missing or asked for. */
export async function getCatalog(userEmail: string, opts: { refresh?: boolean; now?: Date; providerSettings?: ProviderSettings } = {}): Promise<CatalogState> {
  const now = opts.now ?? new Date();
  const sources = getSources(userEmail);
  if (!hasSources(sources)) return { tools: [], readAt: now.toISOString(), problems: ["No portfolio is connected yet. Add your website, GitHub or a PDF of your work on the Portfolio page."] };
  const saved = getUserSingleton<PortfolioCatalog>(userEmail, KEY);
  if (saved && !opts.refresh && now.getTime() - new Date(saved.readAt).getTime() < (sources.builtIn ? CATALOG_MAX_AGE_MS : PERSONAL_MAX_AGE_MS)) return saved;
  let fresh: PortfolioCatalog | null = null;
  let why = "";
  try { fresh = await readFor(userEmail, now, opts.providerSettings); } catch (e) { why = (e as Error).message; }
  // A site that could not be read at all never wipes its tools from the saved copy.
  const lost = (site: string) => !!saved?.tools.some(t => t.site === site) && !fresh?.tools.some(t => t.site === site);
  if (!fresh || !fresh.tools.length || (sources.builtIn && (lost("portfolio") || lost("spurlabs")))) {
    const problems = [...(fresh?.problems ?? []), ...(why ? [why] : [])];
    if (saved) return { ...saved, stale: true, problems: [`Could not re-read the sites; using the copy from ${saved.readAt.slice(0, 16).replace("T", " ")}.`, ...problems] };
    return fresh ?? { tools: [], readAt: now.toISOString(), problems };
  }
  // A file that failed to load this time (not one that is gone) keeps what was known before.
  if (saved && fresh.problems.length) {
    const old = new Map(saved.tools.map(t => [t.id, t]));
    fresh = { ...fresh, tools: fresh.tools.map(t => {
      const o = old.get(t.id);
      return o && ((o.links.film && !t.links.film) || (o.links.walkthrough && !t.links.walkthrough) || (o.problem && !t.problem)) && fresh!.problems.some(p => p.includes(`/${t.slug}`)) ? o : t;
    }) };
  }
  setUserSingleton(userEmail, KEY, fresh);
  const names = (c: PortfolioCatalog | null) => new Map((c?.tools ?? []).map(t => [t.id, t.name]));
  const before = names(saved), after = names(fresh);
  return {
    ...fresh,
    ...(saved ? { changes: { added: [...after].filter(([id]) => !before.has(id)).map(([, n]) => n), removed: [...before].filter(([id]) => !after.has(id)).map(([, n]) => n) } } : {}),
  };
}
