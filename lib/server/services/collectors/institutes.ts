import "server-only";
// RESEARCH POSTS AT INDIAN INSTITUTES, from each institute's own public list
// (the same one its openings page shows). Checked on 2026-12-25, robots rules
// included. Only facts about the post are kept: never phone numbers or other
// contact details of staff. Closed posts are dropped by date, because the
// "open" labels on these pages go stale.
// Left as links (lib/job-sites.ts): IIT Patna (robots rules), Gandhinagar and
// Dhanbad (they refuse automated visits), Ropar (its list does not load),
// Bombay and Roorkee (no public list), DRDO (its terms forbid copying).

import type { CollectorResult, JobResult } from "./types";

const DAY = 86_400_000, UA = { "User-Agent": "CareerOS/1.0 (personal job search tool)" };
const text = (v: unknown, n = 300) => (typeof v === "string" ? v.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim().slice(0, n) : "");
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The dates these pages use, as YYYY-MM-DD: 2026-12-31, 31-12-2026, 31.12.2026, 31/12/2026, 01-Jan-2027, 06 January, 2027. Day first, as in India. */
export function indianDate(v: unknown): string | null {
  const s = text(v, 60); let d: number, m: number, y: number, x: RegExpMatchArray | null;
  if ((x = s.match(/\b(20\d\d)-(\d\d)-(\d\d)/))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/\b(\d{1,2})[-./](\d{1,2})[-./](20\d\d)\b/))) [d, m, y] = [+x[1], +x[2], +x[3]];
  else if ((x = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?[-\s]+([a-z]{3})[a-z]*[-,\s]+(20\d\d)\b/i))) [d, m, y] = [+x[1], MONTHS.indexOf(x[2].toLowerCase()) + 1, +x[3]];
  else if ((x = s.match(/\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/i)) && MONTHS.includes(x[1].toLowerCase())) [d, m, y] = [+x[2], MONTHS.indexOf(x[1].toLowerCase()) + 1, +x[3]];
  else return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}

/** What a post at an Indian institute asks for, by the national names: a JRF needs a finished degree, an SRF a postgraduate one with experience, an RA or project scientist usually a PhD. */
export function needsOf(title: string): JobResult["needs"] {
  if (/\b(intern(ship)?s?|student|trainee|summer|apprentice)\b/i.test(title)) return undefined;
  if (/post-?\s?doc|\bPDF\b|research associate|\bR\.?A\.?[- ]?(I|II|III|1|2|3)\b|scientist|principal|project manager/i.test(title)) return "phd";
  if (/senior|\bSRF\b/i.test(title)) return "postgrad";
  return "degree";
}
const RESEARCH = /research|\b[JS]RF\b|fellow|scientist|post-?\s?doc|project[- ](position|assistant|associate|engineer|staff|intern|trainee|technical)|intern|investigator|field (assistant|worker)|\blab/i;

type Post = { title: string; project?: string; dept?: string; at: string; city: string; url: string; posted?: string | null; closes: string | null; body?: string };
function post(p: Post, now: Date): JobResult[] {
  const today = now.toISOString().slice(0, 10), title = text(p.title, 140);
  if (!title || !RESEARCH.test(title) || !p.closes || p.closes < today || !/^https:\/\//.test(p.url)) return [];
  const needs = needsOf(title), about = [text(p.project, 220), text(p.dept, 90)].filter(Boolean).join(", ");
  return [{
    title: about ? `${title}: ${about}` : title, company: p.at, location: `${p.city}, India`, url: p.url, source: "institute", via: p.at, closes: p.closes, kindHint: "research role", ...(needs ? { needs } : {}),
    ...(p.posted ? { publishedDate: `${p.posted}T00:00:00.000Z` } : {}),
    descriptionHtml: [`${title} at ${p.at}.`, p.project && `Project: ${text(p.project, 500)}.`, p.dept && `Department: ${text(p.dept, 120)}.`, p.body, `Last date to apply: ${p.closes}.`].filter(Boolean).join("\n"),
  }];
}
const rows = (html: string) => (html.match(/<tr[\s>][\s\S]*?<\/tr>/gi) ?? []).map(r => ({ cells: (r.match(/<t[dh][\s>][\s\S]*?<\/t[dh]>/gi) ?? []).map(c => text(c, 600)), href: r.match(/href="([^"]+)"/i)?.[1] }));
const list = (v: unknown): Record<string, any>[] => (Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []);
const link = (base: string, href: unknown): string => { try { const u = new URL(String(href), base); return u.origin === new URL(base).origin ? u.href : ""; } catch { return ""; } };

export function parseDelhi(raw: string, now: Date): JobResult[] {
  return list(JSON.parse(raw)).flatMap(x => post({ title: "Project position", project: x.ProjectTitle, dept: x.DeptCentre, at: "IIT Delhi", city: "New Delhi", url: x.FilePath ? link("https://ird.iitd.ac.in/api/", x.FilePath) : "", posted: indianDate(x.created_at), closes: indianDate(x.LastDate), body: `The advert (a PDF) names the posts and pay. Advert ${text(x.AdvtNo, 40)}. ${/^y/i.test(text(x.WalkIn)) ? "This is a walk-in interview: go in person on the last date." : ""}` }, now))
    // The list does not name the post, only the project; what it needs is in the PDF.
    .map(j => ({ ...j, needs: "degree" as const }));
}
export function parseGuwahati(raw: string, now: Date): JobResult[] {
  return list(JSON.parse(raw)).filter(x => x.advertisementPath).flatMap(x => post({ title: x.designation, project: x.projectTitle, dept: x.deptIdProjectHODExceptOther, at: "IIT Guwahati", city: "Guwahati", url: link("https://iitg.ac.in/rndproj/recruitment/api/v1/api/", x.advertisementPath), posted: indianDate(x.advertisementUploadDate), closes: indianDate(x.applicationDeadline), body: `${/^y/i.test(text(x.walkInInterview)) ? `Walk-in interview on ${indianDate(x.dateOfInterviewContractual) ?? "the date in the advert"}.` : ""} Funded by ${text(x.fundingAgency, 120) || "a sponsor"}.` }, now));
}
export function parseKharagpur(raw: string, now: Date): JobResult[] {
  return list(JSON.parse(raw)).flatMap(x => post({ title: x.designation, project: x.project_title, dept: x.dept, at: "IIT Kharagpur", city: "Kharagpur", url: `https://erp.iitkgp.ac.in/SricWeb/tempJobExternalDetails.htm?ref_no=${encodeURIComponent(text(x.ref_no, 60))}${x.desg_code ? `#${encodeURIComponent(text(x.desg_code, 30))}` : ""}`, posted: indianDate(x.ref_date), closes: indianDate(x.last_date) ?? indianDate(x.adv_last_date),
    body: [`Pay: ${text(x.consolidated_amount, 120)}. For: ${text(x.tenure, 120)}.`, `Required: ${text(x.essential_qualification, 2500)}`, `Wanted: ${text(x.desiarable_criteria, 2500)}`, x.age_limit && `Age limit: ${text(x.age_limit, 20)}.`].filter(Boolean).join("\n") }, now));
}
export function parseMadras(raw: string, now: Date): JobResult[] {
  return list((JSON.parse(raw) as { data?: { data?: unknown } }).data && ((JSON.parse(raw) as any).data.data ?? (JSON.parse(raw) as any).data)).flatMap(x => post({ title: text(x.positions) || text(x.announce_title), dept: x.DepartmentName, at: "IIT Madras", city: "Chennai", url: link("https://icandsr.iitm.ac.in/", x.announce_file_url), posted: indianDate(x.announce_startdate), closes: indianDate(x.announce_enddate), body: `Qualifications accepted: ${text(x.qualification_text, 400)}. ${Number(x.exp_required) > 0 ? `${Number(x.exp_required)} years of experience required.` : "No experience required."}` }, now));
}
export function parseKanpur(html: string, now: Date): JobResult[] {
  return rows(html).filter(r => r.cells.length >= 5 && r.href).flatMap(({ cells: [title, dept, , posted, closes], href }) => post({ title, dept, at: "IIT Kanpur", city: "Kanpur", url: link("https://www.iitk.ac.in/", href), posted: indianDate(posted), closes: indianDate(closes) }, now));
}
export function parseHyderabad(html: string, now: Date): JobResult[] {
  return rows(html).filter(r => r.cells.length === 3 && r.href).flatMap(({ cells: [posted, title, closes], href }) => {
    // "Applications are invited for the position of Junior Research Fellow in the project ..."
    const short = title.replace(/^.*?\b(?:for|of) (?:the |a |an |various )?(?:(?:posts?|positions?) of )?/i, "") || title;
    return post({ title: RESEARCH.test(short) ? short : title, at: "IIT Hyderabad", city: "Hyderabad", url: link("https://iith.ac.in/careers/", href), posted: indianDate(posted), closes: indianDate(closes) }, now);
  });
}
export function parseIiserTvm(html: string, now: Date): JobResult[] {
  return rows(html).filter(r => r.cells.length === 4 && r.href).flatMap(({ cells: [title, , posted, closes], href }) => (/shortlist|result|selected|corrigendum/i.test(title) ? [] : post({ title: title.replace(/^recruitment (for|to) the posts? of (a |an |the )?/i, ""), at: "IISER Thiruvananthapuram", city: "Thiruvananthapuram", url: link("https://www.iisertvm.ac.in/", href), posted: indianDate(posted), closes: indianDate(closes) }, now)));
}

export function parseIisc(html: string, now: Date): JobResult[] {
  return rows(html).filter(r => r.cells.length === 5 && r.href && !/closed/i.test(r.cells[4])).flatMap(({ cells: [title, dept, , closes], href }) => post({ title, dept, at: "IISc Bangalore", city: "Bangalore", url: link("https://www.iisc.ac.in/", href), closes: indianDate(closes) }, now));
}
export function parseIiserKolkata(html: string, now: Date): JobResult[] {
  return rows(html).filter(r => r.cells.length === 5 && r.href).flatMap(({ cells: [title, , dept, closes], href }) => post({ title: title.replace(/^(walk-?\s?in[- ]interview|advertisement|applications?)\s+(for|of)\s+(the\s+)?((position|post)s?\s+of\s+)?/i, "").replace(/\s+in (the )?Dept\..*$/i, ""), dept, at: "IISER Kolkata", city: "Kolkata", url: link("https://www.iiserkol.ac.in/", href), closes: indianDate(closes), body: /walk/i.test(closes) ? "Walk-in interview on that date: go in person." : "" }, now));
}
export function parseIiserPune(html: string, now: Date): JobResult[] {
  // Each advert is a block that starts with its number; the title is in Hindi and English.
  const plain = html.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
  return plain.split(/class="reference-id"/).slice(1).flatMap(b => {
    if (/applications-closed/.test(b)) return [];
    const m = b.match(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/), title = text(m?.[2]).replace(/^["\s]*[^/]*\/\s*(?=[A-Za-z])/, "").replace(/"/g, "").trim();
    return post({ title, at: "IISER Pune", city: "Pune", url: link("https://www.iiserpune.ac.in/", m?.[1]), posted: indianDate(b.match(/Published Date<\/strong>([^<]+)/)?.[1]), closes: indianDate(b.match(/Last Date<\/strong>([^<]+)/)?.[1]) }, now);
  });
}
export function parseNitTrichy(html: string, now: Date): JobResult[] {
  return html.split(/data-due-date="/).slice(1).flatMap(b => {
    const m = b.match(/<h3[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/), t = text(m?.[2]);
    return post({ title: t.replace(/^.*?\bposts? of (a |an |the )?/i, "").replace(/,\s*[A-Z][a-z]+ \d{1,2}, 20\d\d$/, "").replace(/\s+in the Department of .*$/i, ""), dept: t.match(/Department of ([^,]+)/i)?.[1], at: "NIT Trichy", city: "Tiruchirappalli", url: link("https://www.nitt.edu/home/other/jobs/", m?.[1]), closes: indianDate(b.slice(0, 40)) }, now);
  });
}
/** Its list has only titles: the date is on each advert's page (Institute.dates). */
export function parseIiserMohali(html: string, now: Date): JobResult[] {
  return rows(html).filter(r => r.href && /project-openings\//.test(r.href)).slice(0, 15).flatMap(r => post({ title: r.cells[0].replace(/^(walk-?\s?in interview|application|advertisement)s? for (the |a )?((position|post)s? of )?/i, ""), at: "IISER Mohali", city: "Mohali", url: link("https://web.iisermohali.ac.in/", r.href), closes: "2999-12-31" }, now));
}

/** The words of an advert that is a PDF. Empty when it is a scan or cannot be read. */
export async function readAdvertPdf(url: string): Promise<string> {
  const res = await fetch(url, { cache: "no-store", headers: UA, signal: AbortSignal.timeout(30_000) });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || buf.length > 15_000_000 || buf.subarray(0, 5).toString("latin1") !== "%PDF-") return "";
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { text: words = "" } = (await require("pdf-parse")(buf, { max: 6 })) as { text?: string };
  const t = words.replace(/[ \t]+/g, " ").trim();
  // A bad scan gives letters without words.
  return (t.match(/\b(the|and|for|of|in|to)\b/gi)?.length ?? 0) >= 12 ? t.slice(0, 12_000) : "";
}

export type Institute = { name: string; url: string; body?: string; parse: (raw: string, now: Date) => JobResult[]; /** Its list says little, so each open advert's own page is read too. */ pages?: boolean; /** The last date is only on that page; a post without one is left out. */ dates?: boolean };
export const INSTITUTES: Institute[] = [
  { name: "IIT Delhi", url: "https://ird.iitd.ac.in/api/project-positions", parse: parseDelhi },
  { name: "IIT Madras", url: "https://icandsr.iitm.ac.in/careers_api/getPublicAnnounceList", body: '{"page":1,"limit":100}', parse: parseMadras },
  { name: "IIT Kanpur", url: "https://www.iitk.ac.in/dord/scientific-and-research-staff", parse: parseKanpur, pages: true },
  { name: "IIT Kharagpur", url: "https://erp.iitkgp.ac.in/SricWeb/viewTemporaryJobDetails.htm", parse: parseKharagpur },
  { name: "IIT Hyderabad", url: "https://iith.ac.in/careers/", parse: parseHyderabad },
  { name: "IIT Guwahati", url: "https://iitg.ac.in/rndproj/recruitment/api/v1/api/jobs/recruitment-data-both", parse: parseGuwahati },
  { name: "IISc Bangalore", url: "https://www.iisc.ac.in/careers/contract-project-staff/", parse: parseIisc },
  { name: "IISER Pune", url: "https://www.iiserpune.ac.in/opportunities/openings", parse: parseIiserPune, pages: true },
  { name: "IISER Mohali", url: "https://web.iisermohali.ac.in/tenders/tenderinvite/index.php/iiserm-project-openings", parse: parseIiserMohali, pages: true, dates: true },
  { name: "IISER Kolkata", url: "https://www.iiserkol.ac.in/web/advertisements", parse: parseIiserKolkata },
  { name: "NIT Trichy", url: "https://www.nitt.edu/home/other/jobs/", parse: parseNitTrichy },
  { name: "IISER Thiruvananthapuram", url: "https://www.iisertvm.ac.in/openings", parse: parseIiserTvm },
];

const kept = new Map<string, { at: number; r: Promise<CollectorResult> }>();
/** One institute, read at most twice a day however many people ask. Never throws. */
export function readInstitute(i: Institute, now = new Date()): Promise<CollectorResult> {
  const had = kept.get(i.name);
  if (had && now.getTime() - had.at < DAY / 2) return had.r;
  const get = async (url: string, body?: string) => {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000), headers: { ...UA, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { method: "POST", body } : {}) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.text()).slice(0, 6_000_000);
  };
  const r = (async (): Promise<CollectorResult> => {
    try {
      const jobs = i.parse(await get(i.url, i.body), now);
      if (i.pages) for (const j of jobs.slice(0, 25)) { const page = await get(j.url).catch(() => ""); if (page.length > 400) j.descriptionHtml = `${j.descriptionHtml}\n${page.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").slice(0, 20_000)}`; }
      if (!i.dates) return { jobs };
      const today = now.toISOString().slice(0, 10);
      return { jobs: jobs.flatMap(j => {
        const words = text(j.descriptionHtml, 20_000), said = words.match(/(?:last date|deadline|closing date|on or before|latest by|interview (?:on|date)|by)\b[^.]{0,90}?((?:\d{1,2}(?:st|nd|rd|th)?[-./\s]+(?:\d{1,2}|[A-Za-z]{3,9})[-.,/\s]+20\d\d)|(?:[A-Za-z]{3,9}\s+\d{1,2},?\s+20\d\d))/i)?.[1], closes = indianDate(said);
        return closes && closes >= today ? [{ ...j, closes, descriptionHtml: j.descriptionHtml!.replace("Last date to apply: 2999-12-31.", `Last date to apply: ${closes}.`) }] : [];
      }) };
    } catch (e) { return { jobs: [], error: (e as Error).message.slice(0, 160) }; }
  })();
  kept.set(i.name, { at: now.getTime(), r });
  void r.then(x => { if (x.error) kept.delete(i.name); });
  return r;
}
