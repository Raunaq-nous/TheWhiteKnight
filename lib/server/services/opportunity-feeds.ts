import "server-only";
// LIVE LISTS of opportunities, each free to read without an account. Read once
// a day for everybody (opportunities-service.ts). What comes back is data:
// text is trimmed and links must be https. One list failing never stops the rest.

import { createHash } from "crypto";
import { parse as parseYaml } from "yaml";
import type { Opportunity, OppField } from "../../opportunities";

export const RAW = "https://raw.githubusercontent.com";
const id = (from: string, key: string) => `${from}-${createHash("sha256").update(key).digest("hex").slice(0, 12)}`;
const text = (v: unknown, n = 160) => (typeof v === "string" ? v.replace(/<[^>]*>/g, " ").replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, n) : "");
const https = (v: unknown): string | null => { try { const u = new URL(String(v)); u.searchParams.delete("ref"); return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null; } catch { return null; } };
const day = (v: unknown): string | null => { const d = typeof v === "number" ? new Date(v) : new Date(`${String(v ?? "").trim()}${/\d{4}-\d\d-\d\d$/.test(String(v)) ? "T00:00:00Z" : /^\d{1,2} \w+ \d{4}$/.test(String(v)) ? " UTC" : ""}`); return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2020 || d.getUTCFullYear() > 2100 ? null : d.toISOString().slice(0, 10); };
const ahead = (d: string | null, now: Date, max = 240): d is string => !!d && d >= now.toISOString().slice(0, 10) && new Date(d).getTime() - now.getTime() < max * 86_400_000;

type Fetch = (url: string) => Promise<string>;
const get: Fetch = async url => {
  const r = await fetch(url, { cache: "no-store", headers: { "User-Agent": "CareerOS/1.0 (personal job search tool)" }, signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.text()).slice(0, 12_000_000);
};

/** Machine learning competitions on Kaggle and other sites, from mlcontests.com's public list. */
export function mlContests(raw: string, now: Date): Opportunity[] {
  return ((JSON.parse(raw) as { data?: Record<string, unknown>[] }).data ?? []).flatMap(c => {
    const end = day(c.deadline), join = day(c["registration-deadline"]) ?? end, url = https(c.url), name = text(c.name);
    if (!name || !url || !ahead(join, now)) return [];
    const tags = (Array.isArray(c.tags) ? c.tags : []).map(t => text(t, 30)).filter(Boolean), sport = tags.join(" ");
    return [{ id: id("mlcontests", url), name, org: text(c.sponsor, 80) || text(c.platform, 40), kind: "competition" as const, fields: ["ai-data" as OppField, ...(/financ|trading|crypto/i.test(`${sport} ${name}`) ? ["finance" as OppField] : [])], stages: ["student", "early", "mid", "senior"], where: "online", deadline: join, starts: day(c.launched),
      cost: "free", reward: text(c.prize, 60) || "See the page", url, who: "Open entry on most platforms; check the rules for country limits.", effort: "2 to 6 weeks part time", proof: "Your rank and a public notebook with your method", first_steps: ["Read the rules, the metric and the data page.", "Run a public starter notebook from start to end.", "Submit a simple baseline in the first two days.", "Keep a log of what each change did to the score."], from: "ML Contests" } satisfies Opportunity];
  });
}

const AREA: Record<string, { label: string; fields: OppField[] }> = { AI: { label: "artificial intelligence", fields: ["ai-data", "science"] }, SE: { label: "software engineering", fields: ["software", "science"] }, DS: { label: "computer systems", fields: ["software", "science"] }, SC: { label: "security", fields: ["security", "science"] }, DB: { label: "databases and data mining", fields: ["ai-data", "software", "science"] }, HI: { label: "human-computer interaction", fields: ["software", "science"] }, NW: { label: "networking", fields: ["software", "science"] }, CG: { label: "graphics and media", fields: ["ai-data", "science"] }, CT: { label: "theory", fields: ["science", "software"] }, MX: { label: "mixed fields", fields: ["science", "ai-data"] } };
/** Paper deadlines of the known computing conferences, from the CCF list. Only the well ranked ones. */
export function paperDeadlines(raw: string, now: Date): Opportunity[] {
  return ((parseYaml(raw, { maxAliasCount: 50 }) as Record<string, any>[]) ?? []).flatMap(c => {
    const area = AREA[String(c.sub)], rank = String(c.rank?.ccf ?? "N"), core = String(c.rank?.core ?? "");
    if (!area || (!/^[AB]$/.test(rank) && !/^A/.test(core))) return [];
    return (Array.isArray(c.confs) ? c.confs : []).flatMap((x: any) => {
      const next = (Array.isArray(x.timeline) ? x.timeline : []).map((t: any) => day(String(t.abstract_deadline ?? t.deadline ?? "").slice(0, 10))).filter((d: string | null): d is string => ahead(d, now, 200)).sort()[0], url = https(x.link), name = text(c.title, 40);
      if (!next || !url || !name) return [];
      return [{ id: id("papers", `${name}${x.year}`), name: `${name} ${x.year}: submit a paper`, org: text(c.description, 120), kind: "research" as const, fields: area.fields, stages: ["student", "early", "mid", "senior"], where: "global", deadline: next, cost: "free to submit; a fee if accepted", reward: "A peer-reviewed publication", url, who: `Anyone with new work in ${area.label}. Students usually write with a supervisor.`, effort: "2 to 6 months", proof: "A paper, or a preprint you can link to", first_steps: ["Read three papers from last year's programme.", "Look for workshops and student tracks: they are the easier way in.", "Write one page: the question, what is new, how you would test it.", "Ask a teacher or researcher to read that page."], from: "CCF deadlines" } satisfies Opportunity];
    });
  });
}

const TOPIC: Record<string, OppField[]> = { data: ["ai-data"], python: ["software", "ai-data"], javascript: ["software"], typescript: ["software"], java: ["software"], general: ["software"], devops: ["software"], security: ["security"], ux: ["design"], product: ["product"], leadership: ["business", "product"], opensource: ["software"], ios: ["software"], android: ["software"], "tech-comm": ["writing"], rust: ["software"], testing: ["software"], accessibility: ["design", "software"] };
/** Conferences asking for speakers, from confs.tech. */
export function callsForSpeakers(topic: string, raw: string, now: Date): Opportunity[] {
  return (JSON.parse(raw) as Record<string, unknown>[]).flatMap(c => {
    const end = day(c.cfpEndDate), url = https(c.cfpUrl), name = text(c.name);
    if (!name || !url || !ahead(end, now)) return [];
    const place = c.online ? "online" : text([c.city, c.country].filter(Boolean).join(", "), 60);
    return [{ id: id("confs", url), name: `Speak at ${name}`, org: place === "online" ? "Online conference" : `Conference in ${place}`, kind: "speaking" as const, fields: TOPIC[topic] ?? ["software"], stages: ["early", "mid", "senior"], where: place === "online" ? "online" : "global", deadline: end, cost: "free to apply; travel may be yours", reward: "A talk, usually with a free ticket", url, who: "Anyone with something specific to teach. Never pay to speak.", effort: "A few evenings to apply", proof: "A recorded talk with your name on it", first_steps: ["Pick one problem you solved that others still have.", "Write a title and a 100 word summary of what people will learn.", "Read last year's programme to see what was accepted.", "Ask one person in the field to read your summary."], from: "confs.tech" } satisfies Opportunity];
  });
}

/** Rounds coming up on Codeforces. */
export function codeforcesRounds(raw: string, now: Date): Opportunity[] {
  const d = JSON.parse(raw) as { status?: string; result?: { id: number; name: string; phase: string; durationSeconds: number; startTimeSeconds?: number }[] };
  return (d.status === "OK" ? d.result ?? [] : []).filter(c => c.phase === "BEFORE" && c.startTimeSeconds && c.startTimeSeconds * 1000 > now.getTime()).sort((a, b) => a.startTimeSeconds! - b.startTimeSeconds!).slice(0, 3).map(c => ({ id: id("codeforces", String(c.id)), name: text(c.name, 90), org: "Codeforces", kind: "practice" as const, fields: ["software"], stages: ["student", "early", "mid"], where: "online", deadline: day(c.startTimeSeconds! * 1000), starts: day(c.startTimeSeconds! * 1000), cost: "free", reward: "A rating employers recognise", url: "https://codeforces.com/contests", who: "Anyone with a free account.", effort: `${Math.round(c.durationSeconds / 3600)} hours`, proof: "Your rating and solved problems", first_steps: ["Make an account and solve two easy past problems.", "Register before the round starts.", "Solve in order of difficulty.", "Afterwards solve the one problem you just missed."], from: "Codeforces" }));
}
/** Security contests coming up, from CTFtime, with a link back to each event there. */
export function ctfEvents(raw: string, now: Date): Opportunity[] {
  return (JSON.parse(raw) as Record<string, any>[]).filter(e => !e.onsite && /open/i.test(String(e.restrictions ?? "Open"))).flatMap(e => {
    const start = day(e.start), url = https(e.ctftime_url), name = text(e.title, 90);
    return name && url && ahead(start, now, 60) ? [{ id: id("ctftime", String(e.id)), name, org: text(e.organizers?.[0]?.name, 60) || "CTFtime", kind: "competition" as const, fields: ["security", "software"] as OppField[], stages: ["student", "early", "mid"] as Opportunity["stages"], where: "online", deadline: start, starts: start, cost: "free", reward: text(e.prizes, 80) || "Practice and a team ranking", url, who: "Open entry, alone or in a team.", effort: "1 or 2 days", proof: "Your write-ups of the problems you solved", first_steps: ["Read the event page and register.", "Find one or two teammates, or enter alone.", "Start with the easiest problem in the area you know.", "Publish a write-up when the event ends."], from: "CTFtime" }] : [];
  }).slice(0, 8);
}

export async function readLiveOpportunities(now = new Date(), read: Fetch = get): Promise<{ items: Opportunity[]; failed: string[]; errors: string[] }> {
  const failed: string[] = [], errors: string[] = [], years = [now.getUTCFullYear(), now.getUTCFullYear() + 1], unix = Math.floor(now.getTime() / 1000);
  const jobs: [string, () => Promise<Opportunity[]>][] = [
    ["ML Contests", async () => mlContests(await read(`${RAW}/mlcontests/mlcontests.github.io/master/competitions.json`), now)],
    ["CCF deadlines", async () => paperDeadlines(await read(`${RAW}/ccfddl/ccfddl.github.io/master/conference/allconf.yml`), now)],
    // A topic with no file for the year is normal; only all of them missing is a failure.
    ["confs.tech", async () => { const got = await Promise.allSettled(years.flatMap(y => Object.keys(TOPIC).map(async t => callsForSpeakers(t, await read(`${RAW}/tech-conferences/conference-data/main/conferences/${y}/${t}.json`), now)))); if (got.every(g => g.status === "rejected")) throw new Error("no file could be read"); return got.flatMap(g => (g.status === "fulfilled" ? g.value : [])); }],
    ["Codeforces", async () => codeforcesRounds(await read("https://codeforces.com/api/contest.list?gym=false"), now)],
    ["CTFtime", async () => ctfEvents(await read(`https://ctftime.org/api/v1/events/?limit=60&start=${unix}&finish=${unix + 45 * 86_400}`), now)],
  ];
  const all = await Promise.all(jobs.map(async ([name, f]) => { try { return await f(); } catch (e) { failed.push(name); errors.push(`${name}: ${(e as Error).message.slice(0, 120)}`); return []; } }));
  const seen = new Set<string>();
  return { items: all.flat().filter(o => !seen.has(o.id) && !!seen.add(o.id)), failed, errors };
}
