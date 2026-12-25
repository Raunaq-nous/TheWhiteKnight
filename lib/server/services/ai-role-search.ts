import "server-only";
// FIND ROLES. For the owner: AI deployment, strategy and transformation work
// (lib/ai-roles.ts). For everyone else: the roles in their own career plan
// (lib/career-plan.ts). Reads the public board of every enabled target company,
// keeps the postings whose title is AI deployment, strategy or
// transformation work (lib/ai-roles.ts, no model call), and marks which are
// in a place the profile is open to. Chosen ones are then scored with the
// app's scorer and saved to the pipeline as "sourced". Nothing is applied to
// or sent.

import { randomUUID } from "crypto";
import { AI_ROLE_FAMILY_LABEL, matchAiRole } from "../../ai-roles";
import { matchPlanJob, mayMatch, planKinds, STAGE_LABEL, type CareerPlan } from "../../career-plan";
import { reachOf, REACH_ORDER, yearsAsked, type Reach, type WorkKind } from "../../work-kinds";
import { bucketsFor, planFor, withStage } from "../personal";
import type { CompanyTarget } from "../../company-targets";
import { htmlToText } from "../../jd-fetch";
import type { Profile } from "../../profile";
import type { Application } from "../../store";
import type { ProviderSettings } from "../../ai-client";
import { applicationRepo, profileRepo, settingsRepo } from "../repositories";
import { getUserSingleton, setUserSingleton } from "../user-singletons";
import { ATS_COLLECTORS, GOOGLE_JOBS_COLLECTORS, hackerNewsCollector, REMOTE_BOARD_COLLECTORS, type JobCollector, type JobResult } from "./collectors";
import type { JobSource } from "../../job-sources";
import { dbSourceBudget } from "../source-budget";
import { isDuplicateJob } from "./automation-service";
import { countriesIn } from "../../answer-sheet";
import { extraBoards } from "../../early-boards";
import { formRef } from "../../apply-kit";
import { mayUse } from "../source-terms";
import { EARLY_LISTS, readEarlyList } from "./collectors/early-lists";
import { INSTITUTES, readAdvertPdf, readInstitute, type Institute } from "./collectors/institutes";
import type { CollectorInput, CollectorResult } from "./collectors/types";
import { scoreJob } from "./scoring-service";
import { annotateApplication } from "./track-service";
import { fetchJdText } from "./jd-fetch-service";

const KEY = "ai_role_search";
const CONCURRENCY = 6;
const MAX_KEPT = 250;
const JD_CHARS = 14_000;
export const MAX_SAVE = 10;

export type FoundRole = {
  url: string; title: string; company: string; location?: string; source: JobSource; publishedDate?: string;
  /** The kind of role it is, in words. */
  label: string; fit: number;
  /** True when the posting's location is one the profile is open to (or remote / not stated). */
  inPlace: boolean;
  /** How it can be reached from where the person is (someone with a career plan). */
  reach?: Reach;
  kinds?: WorkKind[];
  /** Asks for a little more than they have, or does not say. */
  stretch?: boolean;
  /** The last day to apply, when the source says. */
  closes?: string;
  needs?: "degree" | "postgrad" | "phd";
  /** The same title at the same company posted for this many other locations. */
  otherPostings?: number;
};
export type BoardReport = { company: string; board: string; postings: number; matched: number; error?: string };
export type AiRoleSearch = { ranAt: string; roles: FoundRole[]; boards: BoardReport[] };
type Saved = AiRoleSearch & { jd: Record<string, string> };

// One place, several names: postings and people use either.
const SAME_PLACE: string[][] = [["bangalore", "bengaluru"], ["gurgaon", "gurugram"], ["mumbai", "bombay"], ["delhi", "new delhi", "ncr"], ["chennai", "madras"], ["kolkata", "calcutta"], ["pune", "poona"],
  ["uae", "united arab emirates", "emirates"], ["uk", "united kingdom", "england", "great britain"], ["us", "usa", "united states"], ["ksa", "saudi arabia", "saudi"], ["new york", "nyc"], ["san francisco", "sf", "bay area"]];
const names = (place: string) => SAME_PLACE.find(g => g.includes(place)) ?? [place];

/** In a place the profile is open to. "Remote" alone counts; "Remote - US" counts only for someone open to the US. */
export function isInPlace(location: string | undefined, profile: Pick<Profile, "location" | "locationsOpenTo">): boolean {
  const listed = `${profile.location ?? ""},${profile.locationsOpenTo ?? ""}`.toLowerCase().split(/[,/|;()]+/).map(x => x.trim()).filter(Boolean);
  // "Remote" in the profile is a way of working, not a place: it must not match "Remote - US".
  const open = listed.map(x => (/\b(anywhere|worldwide|global)\b/.test(x) ? x : x.replace(/\b(remote|hybrid|on-?site)\b/g, " ").replace(/^[\s-]+|[\s-]+$/g, ""))).filter(x => x.length > 2 || x === "uk" || x === "us");
  const loc = (location ?? "").toLowerCase();
  const bare = loc.replace(/\b(remote|hybrid|on-?site|friendly|only|anywhere|worldwide|global)\b/g, " ").replace(/[^a-z]+/g, " ").trim();
  if (!bare || !listed.length || open.some(o => /^(remote )?(anywhere|worldwide|global)$|open to relocat/.test(o))) return true;
  return open.flatMap(names).some(o => new RegExp(`(^|[^a-z])${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(loc));
}

// Several people use one server. A board read for one is used for the next within twenty minutes (its postings are public
// and the same for all; what matches is worked out per person), and searches take turns, so the app stays quick for others.
const FRESH_MS = 20 * 60_000, boardsRead = new Map<JobCollector, Map<string, { at: number; r: Promise<CollectorResult> }>>();
let tidy: ReturnType<typeof setTimeout> | null = null;
function shared(c: JobCollector, input: CollectorInput): Promise<CollectorResult> {
  const mine = boardsRead.get(c) ?? new Map(), key = JSON.stringify(input), had = mine.get(key);
  if (had && Date.now() - had.at < FRESH_MS) return had.r;
  const r = c.collect(input);
  mine.set(key, { at: Date.now(), r }); boardsRead.set(c, mine);
  void r.then(x => { if (x.error) mine.delete(key); }, () => mine.delete(key));
  // Nothing is held for longer than it is useful.
  if (tidy) clearTimeout(tidy);
  tidy = setTimeout(() => boardsRead.clear(), FRESH_MS); tidy.unref?.();
  return r;
}
let turn: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(f: () => Promise<T>): Promise<T> { const r = turn.then(f, f); turn = r.then(() => {}, () => {}); return r; }

const isAiCompany = (c: CompanyTarget) => c.sector === "ai-emerging";

/** What to ask a remote board: the work itself, and for someone starting out the words those jobs use. */
export function remoteQueries(plan: CareerPlan): string[] {
  const base = [...new Set(plan.paths.map(p => (p.titles[0] ?? "").replace(/\b(intern(ship)?|trainee|graduate|junior|associate)\b/gi, " ").replace(/\s+/g, " ").trim()).filter(Boolean))];
  return plan.stage === "student" || plan.stage === "early" ? [...base.slice(0, 2), ...(plan.stage === "student" ? ["intern"] : []), "junior"] : base.slice(0, 2);
}

export async function findAiRoles(
  input: { targets: CompanyTarget[]; profile: Profile; now?: Date; plan?: CareerPlan | null },
  collectors: Partial<Record<string, JobCollector>> = ATS_COLLECTORS,
  hn: JobCollector | null = hackerNewsCollector,
  remote: JobCollector[] = REMOTE_BOARD_COLLECTORS,
  google: { source: "serpapi" | "jsearch"; envKey: string; collector: JobCollector }[] = GOOGLE_JOBS_COLLECTORS,
  lists: typeof EARLY_LISTS = EARLY_LISTS,
  institutes: Institute[] = INSTITUTES,
): Promise<{ search: AiRoleSearch; jobs: Map<string, JobResult> }> {
  const now = input.now ?? new Date();
  const boards: BoardReport[] = [];
  const plan = input.plan ?? null;
  type Hit = { label: string; fit: number; kinds?: WorkKind[]; stretch?: boolean };
  const match = (job: JobResult, aiCompany: boolean): Hit | null => {
    if (plan) { if (!mayMatch(job.title, job.kindHint, plan)) return null; const text = job.descriptionHtml ? htmlToText(job.descriptionHtml).slice(0, 12_000) : job.snippet ?? ""; return matchPlanJob({ title: job.title, text, hint: job.kindHint, years: yearsAsked(text), needs: job.needs }, plan); }
    const m = matchAiRole(job.title, { aiCompany });
    return m && { label: AI_ROLE_FAMILY_LABEL[m.family], fit: m.fit };
  };
  const where: Pick<Profile, "location" | "locationsOpenTo"> = plan ? { location: "", locationsOpenTo: [...plan.places, ...(plan.remote ? ["Remote"] : [])].join(", ") } : input.profile;
  const found = new Map<string, { job: JobResult } & Hit>();
  const take = (jobs: JobResult[], company: string | undefined, aiCompany: boolean): number => {
    let n = 0;
    for (const job of jobs) {
      const m = match(job, aiCompany);
      if (!m || !job.url || found.has(job.url)) continue;
      found.set(job.url, { job: { ...job, company: job.company ?? company }, ...m });
      n++;
    }
    return n;
  };

  const queue: (() => Promise<void>)[] = input.targets.filter(c => c.enabled && collectors[c.ats]).flatMap(c => {
    const tenant = c.atsTenant ?? (c.ats === "smartrecruiters" ? c.id : undefined);
    // Workday needs a real Workday address; a marketing careers page is not a board.
    const careersUrl = c.ats === "workday" && /myworkdayjobs\.com/.test(c.careersUrl) ? c.careersUrl : undefined;
    if (!tenant && !careersUrl) return [];
    return [async () => {
      const r = await shared(collectors[c.ats]!, { tenant, careersUrl, companyName: c.name, query: plan ? plan.paths[0]?.titles[0]?.replace(/\s+intern$/i, "") ?? "" : "AI" });
      boards.push({ company: c.name, board: `${c.ats}${tenant ? `:${tenant}` : ""}`, postings: r.jobs.length, matched: take(r.jobs, c.name, isAiCompany(c)), ...(r.error ? { error: r.error } : {}) });
    }];
  });
  if (hn) queue.push(async () => {
    const r = await shared(hn, {});
    // The thread is mostly startups, but not all AI: the title must say so itself.
    boards.push({ company: "Hacker News: Who is hiring", board: "hackernews", postings: r.jobs.length, matched: take(r.jobs, undefined, false), ...(r.error ? { error: r.error } : {}) });
  });
  const young = plan?.stage === "student" || plan?.stage === "early";
  if (plan && young) for (const l of lists) queue.push(async () => {
    const r = await readEarlyList(l, now);
    boards.push({ company: l.name, board: "open-list", postings: r.jobs.length, matched: take(r.jobs, undefined, false), ...(r.error ? { error: r.error } : {}) });
  });
  if (plan && planKinds(plan).includes("research") && plan.places.flatMap(countriesIn).includes("India")) for (const i of institutes) queue.push(async () => {
    const r = await readInstitute(i, now);
    boards.push({ company: i.name, board: "institute", postings: r.jobs.length, matched: take(r.jobs, undefined, false), ...(r.error ? { error: r.error } : {}) });
  });
  // Remote boards are searched by title, so they help every field; the owner's search never used them.
  if (plan?.remote) for (const b of remote.filter(x => x !== hn)) queue.push(async () => {
    const seenHere: JobResult[] = [];
    let error: string | undefined;
    // One that can filter by kind and country is asked for exactly that; the others by words.
    const home = plan.places.flatMap(countriesIn)[0], asks: CollectorInput[] = b.name === "himalayas" ? [...(young ? [{ kinds: ["Intern", "Part Time"], country: home }] : []), ...remoteQueries(plan).slice(0, 2).map(query => ({ query, country: home }))] : remoteQueries(plan).map(query => ({ query }));
    for (const ask of asks) { const r = await shared(b, ask); seenHere.push(...r.jobs); error ??= r.error; }
    boards.push({ company: b.name, board: b.name, postings: seenHere.length, matched: take(seenHere, undefined, false), ...(error && !seenHere.length ? { error } : {}) });
  });
  // Google Jobs by the person's own titles and places (first configured key only, within its monthly budget): the
  // way to roles whose employers have no board of their own to read.
  const g = plan ? google.find(x => process.env[x.envKey]) : undefined;
  if (plan && g) queue.push(async () => {
    const budget = dbSourceBudget();
    const seenHere: JobResult[] = [];
    let error: string | undefined;
    for (const query of [...new Set(plan.paths.flatMap(p => p.titles.slice(0, 2)))].slice(0, 4)) {
      if (budget.remaining(g.source) <= 0) { error = "this month's search budget is used up"; break; }
      budget.consume(g.source, 1);
      const r = await g.collector.collect({ apiKey: process.env[g.envKey], query, location: plan.places[0], maxPages: 1, numResults: 20 });
      seenHere.push(...r.jobs); error ??= r.error;
    }
    boards.push({ company: "Google Jobs", board: g.source, postings: seenHere.length, matched: take(seenHere, undefined, false), ...(error && !seenHere.length ? { error } : {}) });
  });
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => { for (let f = queue.shift(); f; f = queue.shift()) { await f(); await new Promise(r => setImmediate(r)); } }));

  // For a plan, a remote job counts when it is open to the person's country, whatever office it is listed under.
  const reach = new Map([...found.values()].map(f => [f.job.url, plan ? reachOf({ location: f.job.location, remote: f.job.remote, places: plan.places, wantsRemote: plan.remote, here: isInPlace(f.job.location, { location: "", locationsOpenTo: plan.places.join(", ") }) && !!f.job.location }) : undefined] as const));
  const inPlace = new Set([...found.values()].filter(f => { const r = reach.get(f.job.url); return r ? r === "here" || r === "remote" : isInPlace(f.job.location, where); }).map(f => f.job.url));
  const far = (url: string) => { const r = reach.get(url); return r ? REACH_ORDER.indexOf(r) : 0; };
  const age = (d?: string) => (d ? now.getTime() - new Date(d).getTime() : Number.MAX_SAFE_INTEGER) || Number.MAX_SAFE_INTEGER;
  const sorted = [...found.values()].sort((a, b) =>
    Number(inPlace.has(b.job.url)) - Number(inPlace.has(a.job.url)) || far(a.job.url) - far(b.job.url) || b.fit - a.fit || age(a.job.publishedDate) - age(b.job.publishedDate));
  // The same title at the same company is one role: the best-placed posting stands for all.
  const roleKey = (j: JobResult) => `${j.company ?? ""}|${j.title}`.toLowerCase().replace(/[^a-z0-9|]+/g, " ").trim();
  const postings = new Map<string, number>();
  const distinct = sorted.filter(f => { const k = roleKey(f.job); const n = postings.get(k) ?? 0; postings.set(k, n + 1); return n === 0; });
  // One company with many near-identical openings must not fill the list: past six, its others follow everyone else's.
  const seen = new Map<string, number>();
  const rank = new Map(distinct.map(f => { const n = (seen.get(f.job.company ?? "") ?? 0) + 1; seen.set(f.job.company ?? "", n); return [f.job.url, n > 6 ? 1 : 0] as const; }));
  const kept = distinct
    .sort((a, b) => Number(inPlace.has(b.job.url)) - Number(inPlace.has(a.job.url)) || far(a.job.url) - far(b.job.url) || rank.get(a.job.url)! - rank.get(b.job.url)!)
    .slice(0, MAX_KEPT);
  return {
    search: {
      ranAt: now.toISOString(),
      roles: kept.map(({ job, label, fit, kinds, stretch }) => ({ url: job.url, title: job.title, company: job.company ?? "Unknown", location: job.location, source: job.source, publishedDate: job.publishedDate, label, fit, inPlace: inPlace.has(job.url), ...(reach.get(job.url) ? { reach: reach.get(job.url)! } : {}), ...(kinds?.length ? { kinds } : {}), ...(stretch ? { stretch } : {}), ...(job.closes ? { closes: job.closes } : {}), ...(job.needs ? { needs: job.needs } : {}), ...(postings.get(roleKey(job))! > 1 ? { otherPostings: postings.get(roleKey(job))! - 1 } : {}) })),
      boards: boards.sort((a, b) => b.matched - a.matched || a.company.localeCompare(b.company)),
    },
    jobs: new Map(kept.map(f => [f.job.url, f.job])),
  };
}

/** Runs the search for a person and remembers the result (with each posting's text) for saving. */
export const runAiRoleSearch = (userEmail: string): Promise<AiRoleSearch> => oneAtATime(() => searchFor(userEmail));
async function searchFor(userEmail: string): Promise<AiRoleSearch> {
  const profile = profileRepo.get(userEmail);
  if (!profile) throw new Error("Add your profile first");
  const plan = planFor(userEmail, profile), own = settingsRepo.getCompanyTargets(userEmail);
  const more = plan ? extraBoards(own, { young: plan.stage === "student" || plan.stage === "early", india: plan.places.flatMap(countriesIn).includes("India") }) : [];
  // Some sources do not allow use in a paid product (source-terms.ts).
  const ok = (source: string) => mayUse(source, userEmail);
  const { search, jobs } = await findAiRoles({ targets: [...own, ...more].filter(t => ok(t.ats)), profile, plan }, ATS_COLLECTORS, ok("hackernews") ? hackerNewsCollector : null, REMOTE_BOARD_COLLECTORS.filter(b => ok(b.name)), GOOGLE_JOBS_COLLECTORS, EARLY_LISTS.filter(l => ok(l.name)));
  const jd = Object.fromEntries([...jobs].map(([url, j]) => [url, j.descriptionHtml ? htmlToText(j.descriptionHtml).slice(0, JD_CHARS) : ""]));
  setUserSingleton(userEmail, KEY, { ...search, jd } satisfies Saved);
  return search;
}

export type AiRoleSearchView = Omit<AiRoleSearch, "roles"> & { roles: (FoundRole & { inPipeline: boolean })[] };

export function withPipeline(userEmail: string, s: AiRoleSearch): AiRoleSearchView {
  const apps = applicationRepo.list(userEmail);
  return { ranAt: s.ranAt, boards: s.boards, roles: s.roles.map(r => ({ ...r, inPipeline: isDuplicateJob(apps, r) })) };
}

export function lastAiRoleSearch(userEmail: string): AiRoleSearchView | null {
  const s = getUserSingleton<Saved>(userEmail, KEY);
  return s ? withPipeline(userEmail, s) : null;
}

export type SaveResult = { url: string; company: string; title: string; saved: boolean; score?: number; recommendation?: string; reason?: string };

type Ready = { search: Saved; profile: Profile; plan: CareerPlan | null };
/** The last search with everything scoring needs, or an error that says what is missing. */
export function searchForScoring(userEmail: string): Ready {
  const search = getUserSingleton<Saved>(userEmail, KEY);
  const raw = profileRepo.get(userEmail);
  if (!search || !raw) throw new Error("Run the search first");
  const profile = withStage(userEmail, raw);
  return { search, profile, plan: planFor(userEmail, profile) };
}

export type ScoreOutput = Awaited<ReturnType<typeof scoreJob>>;

/** The posting's text: from the search, else its own public page. Empty when neither has enough to judge. */
/** The address of a posting's own public data, for hiring systems that have one, and where the text is in it. */
export function postingData(url: string): { url: string; text: (d: any) => string } | null {
  let u: URL; try { u = new URL(url); } catch { return null; }
  const parts = u.pathname.split("/").filter(Boolean), host = u.hostname.toLowerCase(), ref = formRef(url);
  if (ref?.system === "greenhouse") return { url: `https://boards-api.greenhouse.io/v1/boards/${ref.board}/jobs/${ref.job}`, text: d => d?.content };
  if (host === "jobs.lever.co" && /^[0-9a-f-]{36}$/i.test(parts[1] ?? "")) return { url: `https://api.lever.co/v0/postings/${parts[0]}/${parts[1]}?mode=json`, text: d => [d?.description, ...(Array.isArray(d?.lists) ? d.lists.map((l: any) => `${l?.text ?? ""}\n${l?.content ?? ""}`) : []), d?.additional].filter(Boolean).join("\n") };
  if (host === "jobs.smartrecruiters.com" && /^\d+/.test(parts[1] ?? "")) return { url: `https://api.smartrecruiters.com/v1/companies/${parts[0]}/postings/${parts[1].match(/^\d+/)![0]}`, text: d => Object.values(d?.jobAd?.sections ?? {}).map((x: any) => `${x?.title ?? ""}\n${x?.text ?? ""}`).join("\n") };
  const tenant = host.match(/^([a-z0-9_-]+)\.wd\d+\.myworkdayjobs\.com$/)?.[1], at = parts.indexOf("job");
  if (tenant && at > 0 && parts.length > at + 1) return { url: `https://${host}/wday/cxs/${tenant}/${parts[at - 1]}/${parts.slice(at).filter(x => x !== "apply").join("/")}`, text: d => d?.jobPostingInfo?.jobDescription };
  return null;
}
async function publicPosting(url: string): Promise<string> {
  const p = postingData(url);
  if (!p) return "";
  const r = await fetch(p.url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  return r.ok ? htmlToText(p.text(await r.json()) ?? "").slice(0, JD_CHARS) : "";
}

export async function roleText(r: Ready, role: FoundRole): Promise<string> {
  const jd = r.search.jd[role.url] ?? "";
  if (role.source === "institute" && !/iitk\.ac\.in|erp\.iitkgp/.test(role.url)) {
    // The list names the post; what it asks for is in the advert.
    const advert = await readAdvertPdf(role.url).catch(() => "");
    if (advert) return `${jd}\n\n${advert}`.slice(0, JD_CHARS);
    if (!/IISER/.test(role.company) && jd.length < 500) return "";
  }
  if (jd.length >= 200) return jd;
  // A list gives only a link. The large hiring systems publish the text of each posting; a list's own page is not read.
  const t = await publicPosting(role.url).catch(() => "");
  if (t.length >= 200) return t;
  if (/(^|\.)tivrin\.com$/.test(new URL(role.url).hostname)) return "";
  const fetched = await fetchJdText(role.url, { mode: "automated" }).catch(() => null);
  return fetched?.ok && fetched.text.trim().length >= 200 ? fetched.text : "";
}

export function scoreRole(userEmail: string, r: Ready, role: FoundRole, jdText: string, providerSettings?: ProviderSettings): Promise<ScoreOutput> {
  const buckets = bucketsFor(userEmail, r.profile).map(b => ({ id: b.id, name: b.name, description: b.description }));
  return scoreJob({
    jdText, company: role.company, role: role.title, location: role.location ?? "", seniority: r.plan ? STAGE_LABEL[r.plan.stage] : "senior",
    sector: r.plan?.field ?? "AI", remote: /remote/i.test(role.location ?? ""), buckets, profile: r.profile, providerSettings,
  });
}

/** Saves a role to the pipeline as "sourced" with its score. */
export async function saveRole(userEmail: string, r: Ready, role: FoundRole, jdRaw: string, score: ScoreOutput | null, notes: string, providerSettings?: ProviderSettings): Promise<Application> {
  const at = new Date().toISOString();
  const app: Application = {
    id: randomUUID(),
    slug: `${role.company.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${role.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    company: role.company, role: role.title, location: role.location ?? "", remote: /remote/i.test(role.location ?? ""), status: "sourced",
    score: score?.totalScore ?? 0, bucket: score?.bucket ?? "unscored", bucketName: score?.bucketName ?? "Unscored (AI scoring failed)",
    sector: r.plan?.field ?? "AI", seniority: r.plan ? r.plan.stage : "senior", sourceUrl: role.url, source: role.source, capturedAt: at.slice(0, 10), jdRaw, jdParsed: score?.parsed ?? null,
    ...(score ? { afScore: { archetype: score.archetype, scores: score.scores, global: score.global, recommendation: score.recommendation, legitimacy: score.legitimacy } } : {}),
    nextAction: score ? "Find the hiring manager and referrals before applying" : "AI scoring failed: score it again from the application page",
    contacts: [], interviews: [], reminders: [], resumeVersions: [], notes, emailEvents: [], createdAt: at, updatedAt: at,
  };
  // Career tracks are the owner's; a planned job is judged by the plan.
  if (!r.plan) try { Object.assign(app, await annotateApplication(app, providerSettings, { useModel: false })); } catch { /* the track label is optional */ }
  applicationRepo.save(userEmail, app);
  return app;
}

/** Scores the chosen roles one by one and saves them. Only roles from the last search can be saved (a URL from the browser is a key, never fetched blindly). */
export async function saveAiRoles(userEmail: string, urls: string[], providerSettings?: ProviderSettings): Promise<SaveResult[]> {
  const r = searchForScoring(userEmail);
  const out: SaveResult[] = [];
  for (const url of [...new Set(urls)].slice(0, MAX_SAVE)) {
    const role = r.search.roles.find(x => x.url === url);
    if (!role) { out.push({ url, company: "", title: "", saved: false, reason: "not in the last search" }); continue; }
    const base = { url, company: role.company, title: role.title };
    if (isDuplicateJob(applicationRepo.list(userEmail), role)) { out.push({ ...base, saved: false, reason: "already in your pipeline" }); continue; }
    const jd = await roleText(r, role);
    if (!jd) { out.push({ ...base, saved: false, reason: "no job description could be read; open the posting and paste it" }); continue; }
    let score: ScoreOutput | null = null, why = "";
    try { score = await scoreRole(userEmail, r, role, jd, providerSettings); } catch (e) { why = (e as Error).message; }
    await saveRole(userEmail, r, role, jd, score, "Found on the company's own board by the role search.", providerSettings);
    out.push({ ...base, saved: true, ...(score ? { score: score.totalScore, recommendation: score.recommendationLabel } : { reason: `saved without a score: ${why}` }) });
  }
  return out;
}
