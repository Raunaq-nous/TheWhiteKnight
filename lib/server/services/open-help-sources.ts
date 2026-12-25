import "server-only";
// WHERE PROJECTS AND THEIR PEOPLE COME FROM. Five public sources, each read
// within its rules (checked 2026-12-25): OpenAlex (papers whose summary links
// to open code or data), the Research Software Directory (contact persons),
// JOSS (published research software), GitHub search, and Open Source Design's
// job feed. Only general words leave this server: never a name, an employer or
// a line of anyone's profile. Email addresses are not read or kept here.
// The Digital Public Goods registry is not used: its robots rules forbid it.

import { parse as parseYaml } from "yaml";
import { isGithub, repoOf, type Need, type Project } from "../../open-help";

const UA = "CareerOS/1.0 (personal career tool)", DAY = 86_400_000;
export type Read = (url: string) => Promise<string>;
export const readUrl: Read = async url => {
  const gh = url.startsWith("https://api.github.com/"), token = process.env.GITHUB_TOKEN;
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(25_000), headers: { "User-Agent": UA, Accept: gh ? "application/vnd.github+json" : "*/*", ...(gh && token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!r.ok) throw new Error(`${new URL(url).hostname}: HTTP ${r.status}`);
  return (await r.text()).slice(0, 4_000_000);
};

const clean = (v: unknown, n = 300) => (typeof v === "string" ? v.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&lt;[^&]*&gt;/g, " ").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, n) : "");
const list = (v: unknown): Record<string, any>[] => (Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []);
const iso = (v: unknown) => { const d = new Date(typeof v === "number" ? v : String(v ?? "")); return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10); };
const orcid = (v: unknown) => String(v ?? "").match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/)?.[0];
const words = (q: string) => q.replace(/["()\[\]:<>]/g, " ").replace(/\b(AND|OR|NOT)\b/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
const idOf = (u: string) => { let h = 5381; for (const c of u.toLowerCase()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return `p${h.toString(36)}`; };
const link = (t: string) => t.match(/(?:https?:\/\/)?((?:github\.com|gitlab\.com|codeberg\.org|huggingface\.co|osf\.io|zenodo\.org)\/[\w./-]+)/i)?.[1].replace(/[.\/]+$/, "");

/** Papers of the last year and a half whose summary links to their code or data, and who leads the work. */
export function fromOpenAlex(raw: string): Project[] {
  return list((JSON.parse(raw) as { results?: unknown }).results).flatMap(w => {
    const at = Object.entries((w.abstract_inverted_index ?? {}) as Record<string, number[]>).flatMap(([k, ps]) => (Array.isArray(ps) ? ps.map(p => [p, k] as const) : [])).sort((a, b) => a[0] - b[0]), text = at.map(x => x[1]).join(" ");
    const url = link(text), authors = list(w.authorships), title = clean(w.title, 180);
    // A plan for a review, or a survey, is open to read but not to join.
    if (!url || !title || /\b(protocol|scoping review|systematic review|meta-analysis|survey of|a review)\b/i.test(title)) return [];
    // By custom the last author leads the group; the corresponding one answers letters.
    const lead = authors.find(a => a.is_corresponding && a.institutions?.length) ?? [...authors].reverse().find(a => a.institutions?.length);
    if (!lead) return [];
    const i = lead.institutions[0], last = lead === authors[authors.length - 1] && authors.length > 1, repo = repoOf(url) ?? undefined, full = repo ? `https://${repo}` : `https://${url}`;
    return [{ id: idOf(full), name: title, about: clean(text, 700), url: full, ...(repo ? { repo } : {}), foundIn: "OpenAlex", sourceUrl: typeof w.doi === "string" ? w.doi : String(w.id ?? full), topics: [clean(w.primary_topic?.display_name, 80)].filter(Boolean), needs: [], date: iso(w.publication_date),
      person: { name: clean(lead.author?.display_name, 80), at: clean(i.display_name, 120), ...(i.country_code ? { country: String(i.country_code) } : {}), ...(orcid(lead.author?.orcid) ? { orcid: orcid(lead.author.orcid) } : {}), role: lead.is_corresponding ? "The author to write to about this paper" : last ? "Last author, who usually leads the group" : "An author of the paper" } } satisfies Project];
  });
}

/** Published research software with its authors. */
export function fromJoss(raw: string): Project[] {
  return list(JSON.parse(raw)).flatMap(p => {
    const repo = repoOf(p.software_repository) ?? undefined, a = list(p.authors), first = a[0], title = clean(p.title, 180);
    if (!title || !/^https:\/\//.test(String(p.software_repository ?? "")) || !first) return [];
    const url = repo ? `https://${repo}` : String(p.software_repository);
    return [{ id: idOf(url), name: title, about: `${title}. Published research software${p.languages ? ` in ${clean(p.languages, 80)}` : ""}${p.tags ? `, about ${clean(p.tags, 160)}` : ""}.`, url, ...(repo ? { repo } : {}), foundIn: "Journal of Open Source Software", sourceUrl: `https://doi.org/${clean(p.doi, 60)}`, topics: clean(p.tags, 200).split(/,\s*/).filter(Boolean), needs: [], date: iso(p.published_at),
      person: { name: clean([first.given_name, first.last_name].filter(Boolean).join(" "), 80), ...(first.affiliation ? { at: clean(first.affiliation, 160) } : {}), ...(orcid(first.orcid) ? { orcid: orcid(first.orcid) } : {}), role: "First author of the software" } } satisfies Project];
  });
}

const RSD = "https://research-software-directory.org/api/v1";
/** Research software with the person its own page names as the contact. Addresses are not asked for. */
export async function fromDirectory(term: string, read: Read): Promise<Project[]> {
  const found = list(JSON.parse(await read(`${RSD}/rpc/software_search?${new URLSearchParams({ search: words(term), limit: "12", is_published: "eq.true", select: "id,slug" })}`)));
  if (!found.length) return [];
  const full = list(JSON.parse(await read(`${RSD}/software?${new URLSearchParams({ id: `in.(${found.map(f => String(f.id).replace(/[^\w-]/g, "")).join(",")})`, select: "slug,brand_name,short_statement,updated_at,contributor(given_names,family_names,affiliation,orcid,is_contact_person,role),repository_url_for_software(repository_url(url,archived)),keyword_for_software(keyword(value))" })}`)));
  return full.flatMap(s => {
    const r = list(s.repository_url_for_software)[0]?.repository_url, people = list(s.contributor), c = people.find(x => x.is_contact_person) ?? null, repo = repoOf(r?.url) ?? undefined, page = `https://research-software-directory.org/software/${encodeURIComponent(String(s.slug))}`, about = clean(s.short_statement, 500);
    if (!s.brand_name || !about) return [];
    const url = repo ? `https://${repo}` : page;
    return [{ id: idOf(url), name: clean(s.brand_name, 120), about, url, ...(repo ? { repo } : {}), foundIn: "Research Software Directory", sourceUrl: page, topics: list(s.keyword_for_software).map(k => clean(k.keyword?.value, 60)).filter(Boolean), needs: [], ...(r?.archived ? { archived: true } : {}), date: iso(s.updated_at),
      ...(c ? { person: { name: clean(`${c.given_names ?? ""} ${c.family_names ?? ""}`, 80), ...(c.affiliation ? { at: clean(c.affiliation, 160) } : {}), ...(orcid(c.orcid) ? { orcid: orcid(c.orcid) } : {}), role: "Contact person for the software" } } : {}) } satisfies Project];
  });
}

const gh = (kind: "repositories" | "issues", q: string, n: number) => `https://api.github.com/search/${kind}?${new URLSearchParams({ q, per_page: String(n) })}`;
type Facts = { repo: string; name: string; about: string; stars: number; pushedAt: string | null; archived: boolean; license: string | null; topics: string[]; homepage: string; owner: string; org: boolean };
export function repoFacts(raw: string): Facts[] {
  return list((JSON.parse(raw) as { items?: unknown }).items).map(i => ({ repo: `github.com/${i.full_name}`, name: clean(i.name, 100), about: clean(i.description, 400), stars: Number(i.stargazers_count) || 0, pushedAt: i.pushed_at ?? null, archived: !!i.archived, license: i.license ? String(i.license.spdx_id ?? "other") : "", topics: (Array.isArray(i.topics) ? i.topics : []).map((t: unknown) => clean(t, 40)).slice(0, 12), homepage: clean(i.homepage, 200), owner: clean(i.owner?.login, 60), org: i.owner?.type === "Organization" }));
}
const fromFacts = (f: Facts): Project => ({ id: idOf(`https://${f.repo}`), name: f.name, about: f.about, url: `https://${f.repo}`, repo: f.repo, foundIn: "GitHub", sourceUrl: `https://${f.repo}`, topics: f.topics, license: f.license, stars: f.stars, pushedAt: f.pushedAt, archived: f.archived, needs: [] });
/** Living projects on a subject that mark work for newcomers. */
export async function fromTopic(topic: string, now: Date, read: Read): Promise<Project[]> {
  const t = topic.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  if (!t) return [];
  return repoFacts(await read(gh("repositories", `topic:${t} good-first-issues:>0 pushed:>${iso(now.getTime() - 60 * DAY)} stars:10..6000 archived:false`, 20))).filter(f => f.about && f.license).map(fromFacts);
}

/** Open projects asking for a designer. */
export function fromDesignJobs(raw: string, now: Date): Project[] {
  return (raw.match(/<item>[\s\S]*?<\/item>/g) ?? []).flatMap(x => {
    const tag = (n: string) => clean((x.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`))?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, ""), 900), date = iso(tag("pubDate")), url = tag("link"), body = (x.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/)?.[1] ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">"), status = body.match(/Status:<\/strong>\s*([a-z -]+)/i)?.[1]?.trim() ?? "", pay = body.match(/Compensation:<\/strong>\s*([a-z -]+)/i)?.[1]?.trim() ?? "";
    if (!url.startsWith("https://opensourcedesign.net/") || !date || now.getTime() - new Date(date).getTime() > 150 * DAY || (status && !/search|open/i.test(status))) return [];
    const about = tag("description"), org = tag("dc:creator") || "An open project";
    return [{ id: idOf(url), name: org, about: about.slice(0, 600), url, foundIn: "Open Source Design", sourceUrl: url, topics: ["design"], date, needs: [{ id: `${idOf(url)}n`, text: `${tag("title")}${pay ? ` (${pay})` : ""}`, url, date }] } satisfies Project];
  });
}

const batches = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
/** GitHub's own facts on the projects found elsewhere, several to a request. */
export async function addFacts(all: Project[], ask: (f: () => Promise<string>) => Promise<string>, read: Read): Promise<Project[]> {
  const need = all.filter(p => isGithub(p.repo) && p.stars === undefined), facts = new Map<string, Facts>();
  for (const b of batches(need, 10)) for (const f of repoFacts(await ask(() => read(gh("repositories", `${b.map(p => `repo:${p.repo!.slice(11)}`).join(" ")} fork:true`, 20))).catch(() => '{"items":[]}'))) facts.set(f.repo.toLowerCase(), f);
  return all.map(p => { const f = p.repo ? facts.get(p.repo.toLowerCase()) : undefined; return f ? { ...p, stars: f.stars, pushedAt: f.pushedAt, archived: f.archived, license: f.license, topics: [...new Set([...p.topics, ...f.topics])].slice(0, 12), about: p.about.length < 60 && f.about ? f.about : p.about } : p; });
}

const TEAM = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
/** What each project asks for, and how many outside people had work accepted in six months. Counted, never listed. */
export async function addSignals(all: Project[], now: Date, ask: (f: () => Promise<string>) => Promise<string>, read: Read): Promise<Project[]> {
  const gh1 = all.filter(p => isGithub(p.repo)), needs = new Map<string, Need[]>(), out = new Map<string, Set<string> | null>();
  const key = (i: Record<string, any>) => `github.com/${String(i.repository_url ?? "").split("/repos/")[1] ?? ""}`.toLowerCase();
  for (const b of batches(gh1, 6)) {
    const repos = b.map(p => `repo:${p.repo!.slice(11)}`).join(" ");
    const wanted = await ask(() => read(gh("issues", `${repos} is:issue is:open label:"help wanted","good first issue" updated:>${iso(now.getTime() - 300 * DAY)}`, 60))).then(r => list(JSON.parse(r).items)).catch(() => []);
    for (const i of wanted) { const k = key(i), had = needs.get(k) ?? []; if (had.length < 5) needs.set(k, [...had, { id: `i${i.id}`, text: clean(i.title, 160), url: String(i.html_url), date: iso(i.updated_at) }]); }
    const merged = await ask(() => read(gh("issues", `${repos} is:pr is:merged merged:>${iso(now.getTime() - 182 * DAY)}`, 100))).then(r => JSON.parse(r) as { total_count?: number; items?: unknown }).catch(() => null);
    for (const p of b) out.set(p.repo!.toLowerCase(), merged ? new Set() : null);
    for (const i of list(merged?.items)) if (!TEAM.has(i.author_association) && i.user?.type !== "Bot" && !/bot\b|\[bot\]/i.test(i.user?.login ?? "")) out.get(key(i))?.add(String(i.user?.login));
    // One busy project can fill the page of a hundred and hide the others: then "none" is not known.
    if ((merged?.total_count ?? 0) > 100) for (const p of b) { const k = p.repo!.toLowerCase(); if (!out.get(k)?.size) out.set(k, null); }
  }
  return all.map(p => { const k = p.repo?.toLowerCase(); return k && isGithub(p.repo) ? { ...p, needs: [...p.needs, ...(needs.get(k) ?? [])], outsiders: out.has(k) ? out.get(k)?.size ?? null : null } : p; });
}

/** Who the project itself says made it, and what its guide for newcomers says. */
export async function addPeople(all: Project[], read: Read): Promise<Project[]> {
  return Promise.all(all.map(async p => {
    if (!isGithub(p.repo)) return p;
    const raw = `https://raw.githubusercontent.com/${p.repo.slice(11)}/HEAD`, next = { ...p };
    const [cff, guide] = await Promise.all([p.person?.at ? null : read(`${raw}/CITATION.cff`).catch(() => null), read(`${raw}/CONTRIBUTING.md`).catch(() => read(`${raw}/.github/CONTRIBUTING.md`).catch(() => null))]);
    if (cff) try {
      const a = list((parseYaml(cff.slice(0, 40_000), { maxAliasCount: 20 }) as { authors?: unknown } | null)?.authors).find(x => x["family-names"]);
      if (a) next.person = { name: clean(`${a["given-names"] ?? ""} ${a["family-names"]}`, 80), ...(a.affiliation ? { at: clean(a.affiliation, 160) } : {}), ...(orcid(a.orcid) ? { orcid: orcid(a.orcid) } : {}), role: "First author named by the project" };
    } catch { /* a broken file names nobody */ }
    if (guide) { const about = guide.match(/[^.\n]*\b(AI[- ](generated|assisted|written)|LLMs?|ChatGPT|Copilot|generative AI)\b[^.\n]*/i)?.[0] ?? ""; next.guide = { url: `https://${p.repo}/blob/HEAD/CONTRIBUTING.md`, ...(about ? { ai: /\b(not (accept|allow|permit)|do(es)? not|don't|won't|ban|prohibit|forbid|reject|refuse|closed?)\b/i.test(about) ? "refuses" as const : "asks" as const } : {}) }; }
    return next;
  }));
}

/** GitHub allows 10 searches a minute without a key and 30 with one. */
export function paced(now = () => Date.now(), wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))) {
  const gap = process.env.GITHUB_TOKEN ? 2_100 : 6_300; let next = 0;
  return async (f: () => Promise<string>): Promise<string> => { const at = Math.max(now(), next); next = at + gap; if (at > now()) await wait(at - now()); return f(); };
}

export type Queries = { fields: string[]; topics: string[]; design: boolean };
export async function gather(q: Queries, now: Date, ask: ReturnType<typeof paced>, read: Read = readUrl): Promise<{ projects: Project[]; errors: string[] }> {
  const errors: string[] = [], from = iso(now.getTime() - 540 * DAY);
  const attempt = async (name: string, f: () => Promise<Project[]>) => { try { return await f(); } catch (e) { errors.push(`${name}: ${(e as Error).message.slice(0, 120)}`); return []; } };
  const key = process.env.OPENALEX_API_KEY;
  const got = await Promise.all([
    ...q.fields.slice(0, 5).map(t => attempt("OpenAlex", async () => fromOpenAlex(await read(`https://api.openalex.org/works?${new URLSearchParams({ filter: `title_and_abstract.search:("github" OR "gitlab" OR "osf.io") AND (${words(t)}),from_publication_date:${from},type:article|preprint`, "per-page": "50", sort: "relevance_score:desc", select: "id,doi,title,publication_date,abstract_inverted_index,authorships,primary_topic", ...(key ? { api_key: key } : {}) })}`)))),
    ...q.fields.slice(0, 5).map(t => attempt("Research Software Directory", () => fromDirectory(t, read))),
    ...q.fields.slice(0, 4).map(t => attempt("Journal of Open Source Software", async () => fromJoss(await read(`https://joss.theoj.org/papers/search.json?${new URLSearchParams({ q: words(t) })}`)))),
    ...(q.design ? [attempt("Open Source Design", async () => fromDesignJobs(await read("https://opensourcedesign.net/jobs/feed.xml"), now))] : []),
    (async () => { const out: Project[] = []; for (const t of q.topics.slice(0, 6)) out.push(...await attempt("GitHub", async () => { let r: Project[] = []; await ask(async () => { r = await fromTopic(t, now, read); return ""; }); return r; })); return out; })(),
  ]);
  return { projects: got.flat(), errors: [...new Set(errors)] };
}
