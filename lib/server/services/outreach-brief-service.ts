import "server-only";
// Builds the outreach brief for a job (lib/problem-research.ts): a wide web
// search through Exa plus the company's other open postings, candidates,
// a second search to confirm or kill them, then a judge that starts from
// "no". Nothing is sent to anyone.

import { z } from "zod";
import { chatJSON, type ProviderSettings } from "../../ai-client";
import { exaSearch } from "../../exa-client";
import { companyDomain, type CompanyTarget } from "../../company-targets";
import { namesMatch } from "../../profile-merge";
import { shortlistTools, type CatalogTool } from "../../portfolio-catalog";
import { toBriefTool, claimsPrompt, unknownFigures, unsupportedClaims, type BriefSource, type OutreachBrief } from "../../outreach-brief";
import { CandidatesSchema, JudgeSchema, candidatesPrompt, checkCandidate, decide, judgePrompt, researchLenses, type Candidates, type CheckedCandidate, type Judged } from "../../problem-research";
import { getCatalog } from "./portfolio-catalog-service";
import { screenDraft } from "../draft-confidentiality";
import { settingsRepo } from "../repositories";
import { getUserSingleton } from "../user-singletons";
import type { Application } from "../../store";

const PAGE_CHARS = 2_600;
const MAX_SOURCES = 22;
const NEVER = ["linkedin.com", "glassdoor.com", "indeed.com"];

/** The part of a page worth reading: around the company's name, else the start. */
function excerpt(text: string, company: string): string {
  const at = text.toLowerCase().indexOf(company.toLowerCase());
  const from = Math.max(0, at - 500);
  return text.slice(from, from + PAGE_CHARS);
}

type Search = typeof exaSearch;
type Found = { sources: BriefSource[]; notes: string[] };

async function searchAll(queries: { query: string; days: number; aboutCompany: boolean; domains?: string[] }[], company: string, exaKey: string, now: Date, seen: Set<string>, search: Search): Promise<Found> {
  const notes: string[] = [];
  const runs = await Promise.allSettled(queries.map(q => search(q.query, exaKey, {
    numResults: 5, type: "auto", startPublishedDate: new Date(now.getTime() - q.days * 86_400_000).toISOString().slice(0, 10),
    ...(q.domains ? { includeDomains: q.domains } : { excludeDomains: NEVER }), contents: { text: true },
  })));
  const failed = runs.filter(r => r.status === "rejected") as PromiseRejectedResult[];
  if (failed.length) notes.push(`${failed.length} of ${runs.length} web searches failed: ${(failed[0].reason as Error).message.slice(0, 120)}`);
  // Round-robin, so every search contributes before any gives a second page.
  const lists = runs.map((r, i) => (r.status === "fulfilled" ? r.value.filter(x => x.text && (!queries[i].aboutCompany || `${x.title} ${x.text}`.toLowerCase().includes(company.toLowerCase()))) : []));
  const sources: BriefSource[] = [];
  for (let k = 0; k < 5; k++) for (const l of lists) {
    const x = l[k];
    if (!x || seen.has(x.url)) continue;
    seen.add(x.url);
    sources.push({ title: x.title || x.url, url: x.url, date: x.publishedDate, text: excerpt(x.text!, company) });
  }
  return { sources, notes };
}

/** The company's other open postings from the last AI role search: what it is staffing for is evidence too. */
function otherPostings(userEmail: string, app: Application): BriefSource[] {
  const s = getUserSingleton<{ roles: { url: string; title: string; company: string }[]; jd: Record<string, string> }>(userEmail, "ai_role_search");
  return (s?.roles ?? []).filter(r => namesMatch(r.company, app.company) && r.url !== app.sourceUrl && s?.jd[r.url]).slice(0, 3)
    .map(r => ({ title: `${app.company} job description, ${r.title}`, url: r.url, text: s!.jd[r.url].slice(0, 2_000), isJd: true }));
}

function domainOf(userEmail: string, company: string): string | null {
  const t: CompanyTarget | undefined = settingsRepo.getCompanyTargets(userEmail).find(x => namesMatch(x.name, company));
  return t ? companyDomain(t) : null;
}

/** Something the person has to do first; not a fault. */
export class BriefNeeds extends Error {}

export async function makeOutreachBrief(userEmail: string, app: Application, exaKey: string | null, providerSettings?: ProviderSettings, opts: { ownProblem?: string; now?: Date; search?: Search; /** Called once, when it is sure that searching starts. */ beforeSearch?: () => void } = {}): Promise<OutreachBrief> {
  const now = opts.now ?? new Date();
  const search = opts.search ?? exaSearch;
  const catalog = await getCatalog(userEmail, { providerSettings });
  const tools = catalog.tools.filter(t => t.shareable);
  if (!catalog.tools.length && !catalog.problems.some(p => /could not|answered/i.test(p))) throw new BriefNeeds("Connect your work first: add your website, GitHub or a PDF on the Your work page. Messages are built on it.");
  if (!tools.length) throw new Error(`The portfolio could not be read. ${catalog.problems[0] ?? ""}`.trim());

  if (opts.ownProblem?.trim()) {
    const own = opts.ownProblem.trim();
    const tool = shortlistTools(tools, own, 1)[0].tool;
    return { angles: [{ problem: own, whyItMatters: "Your own reading of the company.", quote: own, source: { title: "your own note", url: "" }, tool: toBriefTool(tool), bridge: tool.problem ?? tool.line, adapt: `Your call: say what would change for ${app.company}.` }], chosen: 0, madeAt: now.toISOString(), dropped: 0, notes: ["Written by you: it was not researched or judged."] };
  }
  if (!exaKey) throw new BriefNeeds("Finding a problem on the web needs an Exa key (Settings, Integrations). Without one, use Solve their problem first on this page, or write the problem yourself.");

  opts.beforeSearch?.();
  const seen = new Set<string>();
  const jd: BriefSource[] = app.jdRaw?.trim() ? [{ title: `${app.company} job description, ${app.role}`, url: app.sourceUrl ?? "", text: app.jdRaw.slice(0, 4_000), isJd: true }] : [];
  const first = await searchAll(researchLenses(app, domainOf(userEmail, app.company)), app.company, exaKey, now, seen, search);
  const notes = [...first.notes];
  let sources = [...first.sources.slice(0, MAX_SOURCES), ...jd, ...otherPostings(userEmail, app)];
  if (!first.sources.length) throw new Error(`The web search found no recent pages about ${app.company}. ${notes[0] ?? ""}`.trim());

  const ask = async (round: 1 | 2, shortlist: CatalogTool[]) => chatJSON<Candidates>([{ role: "user", content: candidatesPrompt(app, sources, shortlist, round) }], { temperature: 0.4, maxTokens: 6_000 }, providerSettings, CandidatesSchema);
  let shortlist = shortlistTools(tools, sources.map(s => s.text).join("\n"), 16).map(m => m.tool);
  let out = await ask(1, shortlist);
  const lookUp = out.lookUp.map(q => q.trim()).filter(Boolean).slice(0, 5);
  let searches = 8;
  if (lookUp.length) {
    searches += lookUp.length;
    const more = await searchAll(lookUp.map(query => ({ query, days: 700, aboutCompany: false })), app.company, exaKey, now, seen, search);
    notes.push(...more.notes);
    if (more.sources.length) {
      // What the first round leaned on stays; the confirming pages join it.
      const used = new Set(out.candidates.flatMap(c => c.evidence.map(e => e.source - 1)));
      const kept = sources.filter((s, i) => used.has(i) || s.isJd);
      const rest = sources.filter((s, i) => !used.has(i) && !s.isJd);
      sources = [...kept, ...more.sources.slice(0, 12), ...rest].slice(0, MAX_SOURCES + 4);
      shortlist = shortlistTools(tools, [...out.candidates.map(c => `${c.problem} ${c.step}`), ...sources.map(s => s.text)].join("\n"), 16).map(m => m.tool);
      out = await ask(2, shortlist);
    }
  }
  const checked = out.candidates.map(c => checkCandidate(c, sources, shortlist)).filter((c): c is CheckedCandidate => !!c);
  const judged = checked.length
    ? await chatJSON<Judged>([{ role: "user", content: judgePrompt(app, checked.map(c => ({ candidate: c.candidate, tool: c.tool, quotes: c.evidence.map(e => e.quote) }))) }], { temperature: 0, maxTokens: 3_000, task: "evaluator" }, providerSettings, JudgeSchema)
    : null;
  const brief = decide(checked, judged, now);
  // The same confidentiality substitution every draft gets.
  const clean = (t: string) => screenDraft(t).text;
  notes.unshift(`${searches} web searches, ${seen.size} pages, ${out.candidates.length} problems considered, ${brief.angles.length} good enough to send.`);
  return { ...brief, angles: brief.angles.map(a => ({ ...a, problem: clean(a.problem), whyItMatters: clean(a.whyItMatters), bridge: clean(a.bridge), adapt: clean(a.adapt), ...(a.opening ? { opening: clean(a.opening) } : {}) })), dropped: out.candidates.length - checked.length, notes };
}

const ClaimsSchema = z.object({ claims: z.array(z.object({ claim: z.string(), support: z.string(), problem: z.string() })) });

/** What a message says that the facts do not: figures by code, claims by a second reader whose quotes are checked by code. */
export async function checkClaims(text: string, facts: string, providerSettings?: ProviderSettings): Promise<string[]> {
  const numbers = unknownFigures(text, facts).map(n => `The figure ${n} is not in your profile, the tool or the research`);
  try {
    const out = await chatJSON<z.infer<typeof ClaimsSchema>>([{ role: "user", content: claimsPrompt(text, facts) }], { temperature: 0, maxTokens: 2_500, task: "evaluator" }, providerSettings, ClaimsSchema);
    return [...numbers, ...unsupportedClaims(out, facts)];
  } catch (e) {
    return [...numbers, "The check of its claims could not run: read it against your profile yourself"];
  }
}
