// OPPORTUNITIES: competitions, open-source programmes, research, fellowships,
// freelance work and practice that build a person's profile, for every field
// and stage. A checked catalogue (data/opportunities.json) plus live lists.
// Which ones suit a person is worked out here by rules; the model only says
// why, and never adds one. Pure and client-safe.

import type { CareerPlan, CareerStage } from "./career-plan";
import type { RoleType } from "./profile";

export const OPP_KINDS = ["competition", "hackathon", "open-source", "research", "fellowship", "freelance", "practice", "speaking"] as const;
export type OppKind = (typeof OPP_KINDS)[number];
export const OPP_KIND_LABEL: Record<OppKind, string> = { competition: "Competition", hackathon: "Hackathon", "open-source": "Open source", research: "Research", fellowship: "Fellowship", freelance: "Freelance", practice: "Practice", speaking: "Speaking" };
export const OPP_FIELDS = ["software", "ai-data", "security", "design", "marketing", "business", "finance", "product", "engineering", "science", "writing", "law"] as const;
export type OppField = (typeof OPP_FIELDS)[number];
export type OppStage = "student" | "early" | "mid" | "senior";

export type Opportunity = {
  id: string; name: string; org: string; kind: OppKind; fields: OppField[]; stages: OppStage[];
  /** "online", "global", or a country. */
  where: string; months?: string; deadline: string | null; starts?: string | null;
  cost: string; reward: string; url: string; who: string; effort: string; proof: string; first_steps: string[];
  /** Where it came from: our own list, or a live one. */
  from: "catalogue" | string; checked?: string;
};

const FIELD_OF: Record<RoleType, OppField[]> = {
  engineering: ["software", "ai-data", "security"], "ai-tech": ["ai-data", "software", "science"], data: ["ai-data", "finance", "software"], design: ["design", "product"], creative: ["design", "marketing", "writing"],
  product: ["product", "business", "software"], marketing: ["marketing", "business", "writing"], sales: ["business", "marketing"], finance: ["finance", "business", "ai-data"], operations: ["business", "product"],
  research: ["science", "ai-data", "writing"], "strategy-consulting": ["business", "finance", "product"], other: ["business", "writing"],
};
const WORDS: [RegExp, OppField][] = [
  [/software|computer science|developer|programm|full.?stack|backend|frontend/i, "software"], [/\bai\b|machine learning|data|analytics|\bml\b/i, "ai-data"], [/security|cyber/i, "security"], [/design|ux|art direct|creative|brand/i, "design"],
  [/marketing|brand|growth|advertis/i, "marketing"], [/strateg|consult|business|operations|founder/i, "business"], [/financ|bank|invest|quant|account/i, "finance"], [/product/i, "product"], [/mechanical|civil|electrical|electronics|aerospace|robot|hardware|energy|capital project/i, "engineering"],
  [/biolog|chemi|physic|research|scien/i, "science"], [/writ|journal|editor|content|copy/i, "writing"], [/\blaw\b|legal|advocate/i, "law"],
];
/** A person's fields, the main one first. */
export function fieldsFor(p: { roleType?: RoleType; field: string; titles: string[] }): OppField[] {
  const hit = (t: string) => WORDS.filter(([re]) => re.test(t)).map(([, f]) => f);
  return [...new Set([...hit(p.field), ...(p.roleType ? FIELD_OF[p.roleType] : []), ...p.titles.flatMap(hit)])].slice(0, 5);
}
export const oppStage = (s: CareerStage): OppStage => (s === "lead" ? "senior" : s);

/** What helps most at each stage. */
const SUITS: Record<OppStage, Partial<Record<OppKind, number>>> = {
  student: { "open-source": 8, research: 6, hackathon: 5, competition: 5, fellowship: 3, freelance: -4, speaking: -14 },
  early: { "open-source": 6, competition: 5, hackathon: 3, freelance: 3, fellowship: 4, speaking: -4 },
  mid: { fellowship: 5, speaking: 4, freelance: 4, competition: 2, practice: -5 },
  senior: { fellowship: 7, speaking: 7, freelance: 3, competition: 0, hackathon: -8, practice: -12, "open-source": -4 },
};

export type Fit = { score: number; reasons: string[] };
const DAY = 86_400_000;
export const daysLeft = (o: Pick<Opportunity, "deadline">, now: Date): number | null => (o.deadline ? Math.floor((new Date(`${o.deadline.slice(0, 10)}T23:59:59Z`).getTime() - now.getTime()) / DAY) : null);

/** A yearly programme whose date has passed goes back to its usual season; its dated steps go with it. */
export function current(o: Opportunity, now: Date): Opportunity {
  const left = daysLeft(o, now);
  return left === null || left >= 0 || o.from !== "catalogue" ? o : { ...o, deadline: null, first_steps: o.first_steps.filter(s => !/\b20\d\d\b/.test(s)) };
}

/** How well one suits a person; null when it does not. */
export function fitOf(o: Opportunity, x: { fields: OppField[]; stage: OppStage; countries: string[]; words: string[]; /** Has published or worked in research. */ researcher?: boolean }, now: Date): Fit | null {
  const left = daysLeft(o, now);
  if (left !== null && left < 0) return null;
  if (!o.stages.includes(x.stage)) return null;
  const at = x.fields.findIndex(f => o.fields.includes(f));
  if (at < 0) return null;
  const open = /online|global|worldwide|anywhere/i.test(o.where) || x.countries.some(c => o.where.toLowerCase().includes(c.toLowerCase()));
  // A fellowship or prize abroad can still take people from here; one held only in another country's classrooms rarely does.
  if (!open && !(o.from === "catalogue" && ["fellowship", "research", "competition", "speaking"].includes(o.kind) && !/^india$/i.test(o.where))) return null;
  const reasons: string[] = [], text = `${o.name} ${o.proof} ${o.first_steps.join(" ")} ${o.who}`.toLowerCase();
  let score = 60 - at * 9 + (o.fields.length <= 2 ? 6 : 0);
  if (at === 0) reasons.push("Your field");
  if (!open) { score -= 14; reasons.push(`In ${o.where}`); }
  const same = x.words.filter(w => w.length > 2 && new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(text)).slice(0, 3);
  if (same.length) { score += 5 * same.length; reasons.push(`Uses your ${same.join(", ")}`); }
  if (/^free/i.test(o.cost)) score += 5; else reasons.push(`Costs money: ${o.cost}`);
  // Enough time to do it well: a paper is months of work, most entries at least a few days.
  const paper = o.from === "CCF deadlines";
  if (left !== null && paper && left < (x.researcher ? 21 : 50)) return null;
  if (paper && !x.researcher) score -= 16;
  score += SUITS[x.stage][o.kind] ?? 0;
  if (o.from === "catalogue") score += 6; // chosen and looked at by a person
  if (o.checked === "unverified" && !inWindow(o.months ?? "", now)) { score -= 3; reasons.push("Check it is running this year"); }
  if (left !== null) { score += left <= 4 ? -14 : left <= 10 ? 2 : left <= 75 ? 12 : 5; reasons.push(left === 0 ? "Closes today" : `${left} day${left === 1 ? "" : "s"} left`); }
  else if (o.months) { if (always(o.months)) { score += 4; reasons.push("Open any time"); } else if (inWindow(o.months, now)) { score += 9; reasons.push(`Usually open now (${o.months})`); } else reasons.push(/^(varies|not |three|several|twice|usually)/i.test(o.months) ? o.months : `Usually ${o.months}`); }
  return { score, reasons };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const always = (months: string) => /year[- ]?round|rolling|any ?time|always|weekly|monthly|ongoing|all year/i.test(months);
/** "Jan-Apr", "Nov-Feb", "year round": is it that time of year? */
export function inWindow(months: string, now: Date): boolean {
  if (always(months)) return true;
  const m = [...months.toLowerCase().matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/g)].map(x => MONTHS.indexOf(x[1])), at = now.getUTCMonth();
  if (!m.length) return false;
  if (m.length === 1) return at === m[0];
  const [a, b] = [m[0], m[m.length - 1]];
  return a <= b ? at >= a && at <= b : at >= a || at <= b;
}

/** The best for this person, mixed: each further one of the same kind, or from the same live list, has to be that much better. */
export function choose(all: Opportunity[], x: Parameters<typeof fitOf>[1], now: Date, n = 24): (Opportunity & { fit: Fit })[] {
  const left = all.map(o => current(o, now)).flatMap(o => { const f = fitOf(o, x, now); return f ? [{ ...o, fit: f }] : []; });
  const out: typeof left = [], count = new Map<string, number>(), c = (k: string) => count.get(k) ?? 0;
  const worth = (o: (typeof left)[number]) => o.fit.score - 7 * c(o.kind) - (o.from === "catalogue" ? 0 : 6 * c(o.from));
  while (out.length < n && left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (worth(left[i]) > worth(left[best]) || (worth(left[i]) === worth(left[best]) && (left[i].deadline ?? "9") < (left[best].deadline ?? "9"))) best = i;
    const [o] = left.splice(best, 1);
    out.push(o); for (const k of [o.kind, o.from]) count.set(k, c(k) + 1);
  }
  return out;
}

export type OppState = "saved" | "doing" | "done" | "hidden";
export type Starter = { idea: string; whyYou: string; steps: { text: string; done: boolean }[]; draft: { title: string; text: string } | null; toCheck: string[]; madeAt: string };
export type Mine = { state: OppState; at: string; starter?: Starter; opp: Opportunity; remindedAt?: string; result?: string };
export const planWords = (p: Pick<CareerPlan, "paths">) => p.paths.flatMap(x => x.keywords);
