import "server-only";
// Builds the outreach brief for a job: recent articles about the company
// (Exa, when a key is set) plus the job description, read by the model, then
// checked by code (lib/outreach-brief.ts). Nothing is sent to anyone.

import { chatJSON, type ProviderSettings } from "../../ai-client";
import { exaSearch } from "../../exa-client";
import { shortlistTools } from "../../portfolio-catalog";
import { BriefModelSchema, briefPrompt, toBriefTool, verifyAngles, type BriefModelOutput, type BriefSource, type OutreachBrief } from "../../outreach-brief";
import { getCatalog } from "./portfolio-catalog-service";
import { screenDraft } from "../draft-confidentiality";
import type { Application } from "../../store";

const MONTHS_BACK = 9;
const NEWS_CHARS = 1_800;

export async function companySources(app: Application, exaKey: string | null, now: Date, search: typeof exaSearch = exaSearch): Promise<{ sources: BriefSource[]; notes: string[] }> {
  const jd: BriefSource | null = app.jdRaw?.trim() ? { title: `${app.company} job description, ${app.role}`, url: app.sourceUrl ?? "", text: app.jdRaw.slice(0, 6_000) } : null;
  const notes: string[] = [];
  const news: BriefSource[] = [];
  if (!exaKey) notes.push("No Exa key is set, so only the job description was read. Add one in Settings for recent company news.");
  else {
    const startPublishedDate = new Date(now.getTime() - MONTHS_BACK * 30 * 86_400_000).toISOString().slice(0, 10);
    const queries = [
      `${app.company} customers struggling to deploy or adopt, challenges, delays, criticism`,
      `${app.company} strategy expansion ${app.location?.split(/[,;]/)[0] ?? ""} enterprise customers interview`,
    ];
    const runs = await Promise.allSettled(queries.map(q => search(q, exaKey, { numResults: 4, type: "auto", startPublishedDate, excludeDomains: ["linkedin.com", "glassdoor.com", "indeed.com"], contents: { text: true } })));
    const seen = new Set<string>();
    for (const r of runs) {
      if (r.status === "rejected") { notes.push(`Company news search failed: ${(r.reason as Error).message.slice(0, 120)}`); continue; }
      for (const x of r.value) {
        // The article must really be about the company.
        if (!x.text || seen.has(x.url) || !`${x.title} ${x.text}`.toLowerCase().includes(app.company.toLowerCase())) continue;
        seen.add(x.url);
        const at = Math.max(0, x.text.toLowerCase().indexOf(app.company.toLowerCase()) - 300);
        news.push({ title: x.title, url: x.url, date: x.publishedDate, text: x.text.slice(at, at + NEWS_CHARS) });
      }
    }
  }
  return { sources: [...news.slice(0, 6), ...(jd ? [jd] : [])], notes };
}

export async function makeOutreachBrief(userEmail: string, app: Application, exaKey: string | null, providerSettings?: ProviderSettings, opts: { ownProblem?: string; now?: Date } = {}): Promise<OutreachBrief> {
  const now = opts.now ?? new Date();
  const catalog = await getCatalog(userEmail);
  const tools = catalog.tools.filter(t => t.shareable);
  if (!tools.length) throw new Error(`The portfolio could not be read. ${catalog.problems[0] ?? ""}`.trim());

  if (opts.ownProblem?.trim()) {
    const own = opts.ownProblem.trim();
    const tool = shortlistTools(tools, own, 1)[0].tool;
    return { angles: [{ problem: own, whyItMatters: "Your own reading of the company.", quote: own, source: { title: "your own note", url: "" }, tool: toBriefTool(tool), bridge: tool.problem ?? tool.line, adapt: `Your call: say what would change for ${app.company}.` }], chosen: 0, madeAt: now.toISOString(), dropped: 0, notes: [] };
  }

  const { sources, notes } = await companySources(app, exaKey, now);
  if (!sources.length) throw new Error("There is nothing to read about this company: paste the job description first.");
  const shortlist = shortlistTools(tools, sources.map(s => s.text).join("\n"), 14).map(m => m.tool);
  const out = await chatJSON<BriefModelOutput>([{ role: "user", content: briefPrompt(app, sources, shortlist) }], { temperature: 0.3, maxTokens: 2500 }, providerSettings, BriefModelSchema);
  const brief = verifyAngles(out, sources, shortlist, now);
  // The same confidentiality substitution every draft gets.
  const clean = (t: string) => screenDraft(t).text;
  const angles = brief.angles.map(a => ({ ...a, problem: clean(a.problem), whyItMatters: clean(a.whyItMatters), bridge: clean(a.bridge), adapt: clean(a.adapt) }));
  if (brief.dropped) notes.push(`${brief.dropped} suggested problem${brief.dropped === 1 ? " was" : "s were"} dropped: the quote was not in its source.`);
  if (!angles.length) notes.push("No problem could be backed by a real quote. Write the problem yourself below, or add an Exa key for company news.");
  return { ...brief, angles, notes };
}
