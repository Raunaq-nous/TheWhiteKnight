// THE PORTFOLIO CATALOGUE: every tool on the portfolio site and on the
// SpurLabs site, with its problem, what it does, and the links a message can
// carry (page, narrated walkthrough, film, working demo, code). Built from
// the two repositories' own data files (lib/server/services/
// portfolio-catalog-service.ts fetches them); nothing is executed and no
// field is invented: a missing file or field only leaves that field out and
// is reported in `problems`. Pure and client-safe.

import { parseConstArray, parseConstObject, type ParsedLiteral } from "./portfolio-parser";
import { findTerms } from "./confidentiality-rules";

export const PORTFOLIO_SITE = "https://raunaq-nous.github.io/raunaq-portfolio";
export const SPURLABS_SITE = "https://spurlabsai.com";

export type CatalogTool = {
  /** "portfolio:needle" or "spurlabs:risk-analysis". */
  id: string;
  site: "portfolio" | "spurlabs" | "website" | "github" | "pdf";
  /** The person's own site, for the message to link besides the piece itself. */
  home?: string;
  slug: string;
  name: string;
  line: string;
  problem?: string;
  what: string[];
  ai: string[];
  tags: string[];
  group?: string;
  /** How finished it is, in the site's own words. */
  status?: string;
  builtAt?: string;
  roles?: string[];
  links: {
    page: string;
    /** The page opened at the narrated walkthrough. */
    walkthrough?: string;
    walkthroughVideo?: string;
    film?: string;
    /** The tool itself, to try in the browser. */
    demo?: string;
    live?: string;
    code?: string;
  };
  videoSeconds?: number;
  /** What the narrated video says, from its captions. */
  transcript?: string;
  /** False when the name or link holds a term that must not reach a recipient; it is then never offered for a message. */
  shareable: boolean;
  blockedBy?: string;
};

export type PortfolioCatalog = {
  tools: CatalogTool[];
  readAt: string;
  problems: string[];
};

export type CatalogFiles = {
  /** Path in the repository -> its text (null when it could not be read). */
  portfolio: Record<string, string | null>;
  spurlabs: Record<string, string | null>;
};

export const PORTFOLIO_FILES = {
  builds: "src/data/builds.ts", projects: "src/data/projects.ts", tools: "src/data/tools.ts",
  studios: "src/data/studios.ts", walkthroughs: "src/data/walkthroughs.json",
} as const;
export const SPURLABS_REGISTRY = "data/registry.json";
export const tourPath = (slug: string) => `public/media/projects/${slug}/tour.json`;
export const spurCaptionPath = (id: string) => `films/${id}.vtt`;

type Rec = Record<string, ParsedLiteral>;
const s = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map(x => x.trim()) : []);
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
function json(text: string | null | undefined, name: string, problems: string[]): any {
  if (!text) return null;
  try { return JSON.parse(text); } catch { problems.push(`${name} is not valid JSON`); return null; }
}

/** Slug of each build id, from projects.ts. */
export function slugsFrom(files: CatalogFiles["portfolio"]): Record<string, string> {
  const meta = parseConstObject(files[PORTFOLIO_FILES.projects] ?? "", "meta") ?? {};
  return Object.fromEntries(Object.entries(meta).map(([id, m]) => [id, s(rec(m).slug) ?? id]));
}

/** Tool ids in the SpurLabs registry. */
export function spurToolIds(registry: string | null | undefined): string[] {
  const r = json(registry, SPURLABS_REGISTRY, []);
  return Array.isArray(r?.tools) ? r.tools.map((t: any) => s(t?.id)).filter(Boolean) : [];
}

/** The spoken text and length of a WebVTT caption file. */
export function readCaptions(vtt: string): { text: string; seconds: number } {
  const lines = vtt.split(/\r?\n/);
  let seconds = 0;
  const text: string[] = [];
  for (const l of lines) {
    const t = l.match(/-->\s*(?:(\d+):)?(\d+):(\d+)(?:\.\d+)?/);
    if (t) seconds = Number(t[1] ?? 0) * 3600 + Number(t[2]) * 60 + Number(t[3]);
    else if (l.trim() && !/^WEBVTT/.test(l) && !/^\d+$/.test(l.trim())) text.push(l.trim());
  }
  return { text: text.join(" "), seconds };
}

function withShareable(t: Omit<CatalogTool, "shareable" | "blockedBy">): CatalogTool {
  // Slugs join words with hyphens, so the link is checked as words too.
  const found = findTerms([t.name, t.slug.replace(/-/g, " "), t.line, ...Object.values(t.links).map(l => l.replace(/[-/]/g, " "))].join("\n"));
  return { ...t, shareable: found.length === 0, ...(found.length ? { blockedBy: found[0].label } : {}) };
}

export function buildCatalog(files: CatalogFiles, now: Date): PortfolioCatalog {
  const problems: string[] = [];
  const P = files.portfolio;
  for (const [k, path] of Object.entries(PORTFOLIO_FILES)) if (!P[path]) problems.push(`portfolio ${k} (${path}) could not be read`);

  const builds = parseConstArray(P[PORTFOLIO_FILES.builds] ?? "", "builds");
  if (P[PORTFOLIO_FILES.builds] && !builds.length) problems.push("portfolio builds.ts holds no `builds` list this app can read");
  const slugs = slugsFrom(P);
  const lines = parseConstObject(P[PORTFOLIO_FILES.tools] ?? "", "toolLine") ?? {};
  const statusLine = parseConstObject(P[PORTFOLIO_FILES.tools] ?? "", "statusLine") ?? {};
  const groups = parseConstArray(P[PORTFOLIO_FILES.tools] ?? "", "groups");
  const studios = parseConstObject(P[PORTFOLIO_FILES.studios] ?? "", "studios") ?? {};
  const walks = json(P[PORTFOLIO_FILES.walkthroughs], "walkthroughs.json", problems) ?? {};

  const tools: CatalogTool[] = [];
  for (const b of builds) {
    const id = s(b.id);
    const slug = id ? slugs[id] ?? id : undefined;
    if (!slug) continue;
    const studio = rec(studios[slug]);
    const tour = json(P[tourPath(slug)], `${slug}/tour.json`, problems);
    const walk = walks[slug];
    const page = `${PORTFOLIO_SITE}/work/${slug}/`;
    const media = `${PORTFOLIO_SITE}/media/projects/${slug}`;
    const scenes: any[] = Array.isArray(walk?.scenes) ? walk.scenes : [];
    const origin = s(b.origin);
    const live = s(b.live) ?? s(tour?.live);
    const code = s(b.github) ?? (s(tour?.repo) ? `https://github.com/${tour.repo}` : undefined);
    tools.push(withShareable({
      id: `portfolio:${slug}`, site: "portfolio", slug, home: `${PORTFOLIO_SITE}/`,
      name: s(studio.name) ?? s(b.name) ?? slug,
      line: s(studio.line) ?? s(lines[slug]) ?? s(b.punchline) ?? "",
      problem: s(tour?.problem),
      what: [...new Set([s(lines[slug]), s(b.punchline), ...list(tour?.features)].filter((x): x is string => !!x))],
      ai: list(tour?.ai),
      tags: list(b.tags),
      group: s(groups.find(g => list(g.slugs).includes(slug))?.label),
      status: s(statusLine[s(b.status) ?? ""]) ?? s(b.status),
      ...(origin && origin !== "independent" ? { builtAt: "an employer engagement" } : {}),
      links: {
        page,
        ...(walk ? { walkthrough: `${page}#walkthrough`, walkthroughVideo: `${media}/demo-tour.mp4` } : {}),
        ...(studio.name ? { film: `${media}/film.mp4`, demo: `${PORTFOLIO_SITE}/tools/${slug}/index.html` } : {}),
        ...(live ? { live } : {}), ...(code ? { code } : {}),
      },
      ...(typeof walk?.length === "number" ? { videoSeconds: walk.length } : {}),
      ...(scenes.length ? { transcript: scenes.map(x => s(x?.text)).filter(Boolean).join(" ") } : {}),
    }));
  }

  const registry = json(files.spurlabs[SPURLABS_REGISTRY], "SpurLabs registry.json", problems);
  if (!files.spurlabs[SPURLABS_REGISTRY]) problems.push("SpurLabs data/registry.json could not be read");
  const layers: any[] = Array.isArray(registry?.layers) ? registry.layers : [];
  for (const t of Array.isArray(registry?.tools) ? registry.tools : []) {
    const id = s(t?.id), name = s(t?.name);
    if (!id || !name) continue;
    const vtt = files.spurlabs[spurCaptionPath(id)];
    const cap = vtt ? readCaptions(vtt) : null;
    const film = cap ? `${SPURLABS_SITE}/films/${id}.mp4` : undefined;
    tools.push(withShareable({
      id: `spurlabs:${id}`, site: "spurlabs", slug: id, name, home: `${PORTFOLIO_SITE}/`,
      line: s(t.line) ?? s(t.does) ?? "",
      problem: s(t.problem),
      what: [s(t.value), ...(Array.isArray(t.features) ? t.features.map((f: unknown) => (Array.isArray(f) ? f.filter(x => typeof x === "string").join(": ") : s(f))) : [])].filter((x): x is string => !!x),
      ai: list(t.how), tags: list(t.roles), roles: list(t.roles),
      group: s(layers.find(l => l?.id === t.layer)?.name), status: s(t.status),
      links: { page: `${SPURLABS_SITE}/#tool/${id}`, ...(film ? { film } : {}) },
      ...(cap ? { videoSeconds: cap.seconds, transcript: cap.text } : {}),
    }));
  }
  return { tools, readAt: now.toISOString(), problems };
}

/** The one link worth sending: the narrated walkthrough, else the film, else the page. Empty for work that only exists in a PDF. */
export function bestVideoLink(t: Pick<CatalogTool, "links">): string {
  return t.links.walkthrough ?? t.links.film ?? t.links.page;
}

/** Every link of a tool that a message may carry. */
export function toolLinks(t: Pick<CatalogTool, "links">): string[] {
  return Object.values(t.links).filter((x): x is string => !!x);
}

const STOP = new Set("the and for with that this from into your their our are was has have will can not but its it's you who what when where how why all any more than one two they them which about over under each every work working team teams role help using used use new need needs across able well".split(" "));
const stem = (w: string) => w.replace(/(ing|ers|er|ies|es|ed|ment|ments|ions|ion|s|e|y)$/, "");
export function matchWords(text: string): Set<string> {
  return new Set(text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(stem).filter(w => w.length > 2));
}

/** The tools closest to a text (a job or a company problem), best first; only shareable ones. Rare words count for more. */
export function shortlistTools(tools: CatalogTool[], text: string, n = 8): { tool: CatalogTool; score: number }[] {
  const want = matchWords(text);
  const docs = tools.filter(t => t.shareable).map(tool => ({
    tool,
    head: matchWords([tool.name, tool.line, tool.problem ?? "", ...tool.tags].join(" ")),
    body: matchWords([...tool.what, ...tool.ai, tool.transcript ?? ""].join(" ")),
  }));
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set([...d.head, ...d.body])) df.set(w, (df.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log(1 + docs.length / (df.get(w) ?? 1));
  return docs.map(d => {
    let score = 0;
    for (const w of want) score += d.head.has(w) ? 2 * weight(w) : d.body.has(w) ? weight(w) : 0;
    // A video to show is worth a little; everyday-life tools rank after work tools.
    if (d.tool.links.walkthrough || d.tool.links.film) score *= 1.1;
    if (d.tool.group === "Everyday life") score *= 0.6;
    return { tool: d.tool, score: Math.round(score * 10) / 10 };
  }).sort((a, b) => b.score - a.score || a.tool.id.localeCompare(b.tool.id)).slice(0, n);
}
