// THE ANSWER SHEET AND WHAT IT MAY ANSWER. Application forms ask the same facts
// again and again; the person types them once. This file decides, by rules and
// without AI, who answers each question on a form:
//   sheet    a fact the person typed on their answer sheet
//   profile  a link, or "have you worked here before", from their own profile
//   saved    their own earlier answer to the very same question
//   essay    AI may write a draft from their profile, for them to check
//   you      the person answers it
// Anything legal, or about who the person is, is always "you": it is never
// guessed, never drafted and never remembered. Pure and client-safe.

import { namesMatch } from "./profile-merge";
import type { Profile } from "./profile";

export type YesNo = "yes" | "no" | "";
export type AnswerSheet = {
  firstName: string; lastName: string; preferredName: string; email: string; phone: string; location: string; country: string;
  linkedin: string; website: string; github: string; employer: string; title: string;
  /** Countries where they can work without a company sponsoring a visa. */
  workCountries: string[];
  startDate: string; notice: string; salary: string; relocate: YesNo; office: YesNo; heard: string;
};
export const SHEET_FIELDS: { key: Exclude<keyof AnswerSheet, "workCountries" | "relocate" | "office">; label: string; hint?: string }[] = [
  { key: "firstName", label: "First name" }, { key: "lastName", label: "Last name" }, { key: "preferredName", label: "Name you go by" },
  { key: "email", label: "Email" }, { key: "phone", label: "Phone", hint: "With the country code, for example +91 98..." },
  { key: "location", label: "Where you live now", hint: "City, country" }, { key: "country", label: "Country you live in" },
  { key: "linkedin", label: "LinkedIn link" }, { key: "website", label: "Website or portfolio" }, { key: "github", label: "GitHub link" },
  { key: "employer", label: "Current or last employer" }, { key: "title", label: "Current or last job title" },
  { key: "startDate", label: "Earliest start", hint: "For example: 60 days after an offer" }, { key: "notice", label: "Notice period", hint: "For example: 60 days" },
  { key: "salary", label: "Pay you expect", hint: "As you would write it on a form" }, { key: "heard", label: "How you heard about jobs", hint: "For example: Company careers page" },
];

const link = (s?: string) => (s?.trim() ? (/^https?:\/\//.test(s.trim()) ? s.trim() : `https://${s.trim()}`) : "");
/** A first draft from the profile. Nothing about work permission, pay or dates is filled in: only the person knows. */
export function sheetFromProfile(p: Profile | null): AnswerSheet {
  const parts = (p?.name ?? "").trim().split(/\s+/).filter(Boolean);
  const now = p?.experience?.find(e => e.current) ?? p?.experience?.[0];
  const where = countriesIn(p?.location ?? "");
  return {
    firstName: parts[0] ?? "", lastName: parts.slice(1).join(" "), preferredName: parts[0] ?? "", email: p?.email ?? "", phone: p?.phone ?? "", location: p?.location ?? "", country: where.length === 1 ? where[0] : "",
    linkedin: link(p?.linkedin), website: link(p?.portfolio), github: link(p?.github), employer: now?.company ?? "", title: now?.role ?? "",
    workCountries: [], startDate: "", notice: "", salary: "", relocate: "", office: "", heard: "",
  };
}
export function cleanSheet(s: Partial<AnswerSheet>, base: AnswerSheet): AnswerSheet {
  const out = { ...base };
  for (const { key } of SHEET_FIELDS) if (typeof s[key] === "string") out[key] = s[key]!.trim().slice(0, 300);
  for (const k of ["relocate", "office"] as const) if (s[k] === "yes" || s[k] === "no" || s[k] === "") out[k] = s[k]!;
  if (Array.isArray(s.workCountries)) out.workCountries = [...new Set(s.workCountries.map(c => countriesIn(String(c))[0] ?? String(c).trim()).filter(Boolean))].slice(0, 40);
  return out;
}

const PLACES: Record<string, string[]> = {
  India: ["india", "bengaluru", "bangalore", "mumbai", "delhi", "gurgaon", "gurugram", "noida", "hyderabad", "pune", "chennai", "kolkata"],
  "United States": ["united states", "usa", "u.s.", "us", "san francisco", "new york", "nyc", "seattle", "boston", "austin", "chicago", "los angeles", "washington", "atlanta", "denver", "palo alto", "mountain view", "california", "texas"],
  "United Kingdom": ["united kingdom", "uk", "england", "london", "manchester", "edinburgh"], Ireland: ["ireland", "dublin"], Canada: ["canada", "toronto", "vancouver", "montreal"],
  "United Arab Emirates": ["united arab emirates", "uae", "dubai", "abu dhabi"], "Saudi Arabia": ["saudi arabia", "riyadh", "jeddah"], Qatar: ["qatar", "doha"], Singapore: ["singapore"],
  Germany: ["germany", "berlin", "munich", "hamburg", "frankfurt"], France: ["france", "paris"], Netherlands: ["netherlands", "amsterdam"], Spain: ["spain", "madrid", "barcelona"], Italy: ["italy", "milan", "rome"], Switzerland: ["switzerland", "zurich", "zürich", "geneva"], Sweden: ["sweden", "stockholm"], Poland: ["poland", "warsaw"],
  Australia: ["australia", "sydney", "melbourne"], Japan: ["japan", "tokyo", "osaka"], "South Korea": ["south korea", "korea", "seoul"], "Hong Kong": ["hong kong"], Brazil: ["brazil", "são paulo", "sao paulo"], Mexico: ["mexico", "mexico city"], Israel: ["israel", "tel aviv"],
};
export const COUNTRIES = Object.keys(PLACES);
/** The countries a text names, by country or well-known city. "US" and "UK" count only in capitals ("tell us" is not a country). */
export function countriesIn(text: string): string[] {
  const t = text.toLowerCase();
  return COUNTRIES.filter(c => PLACES[c].some(p => (p === "us" ? /(^|[^A-Za-z])US([^A-Za-z]|$)/.test(text) : new RegExp(`(^|[^a-z])${p.replace(/\./g, "\\.")}([^a-z]|$)`).test(t))));
}

export type FormQuestion = { id: string; label: string; help: string; type: "text" | "long" | "one" | "many" | "file" | "number" | "place" | "date"; required: boolean; options: { label: string; value: string }[] };
export type AnswerFrom = "sheet" | "profile" | "saved" | "essay" | "you" | "resume" | "skip";
export type Decision = { from: AnswerFrom; answer?: string | string[]; why?: string; /** Legal or personal: answered only on the form itself. */ personal?: boolean };

// Law, consent, identity, security, and rules about AI. Checked first, so nothing below can answer one of these.
const PERSONAL = /arbitrat|acknowledg|attest|\bcertify\b|\bagree(ments?|s)?\b|privacy|\bconsent|\bterms\b|\bconfirm\b|opt[- ]?in\b|data transfer|export control|sanction|citizen|nationalit|\bnational of\b|permanent residen|clearance|convict|criminal|felony|misdemeanou?r|background check|gender|\brace\b|ethnic|hispanic|latin[oax]\b|veteran|disabilit|pronoun|religio|sexual|transgender|date of birth|how old|\bage\b|\b18\b|non-?compete|non-?solicit|restrict your ability|\bai (policy|usage)|use of (generative )?(ai|artificial)|equal (employment )?opportunity|passport|social security|aadhaar|\bpan\b/i;
// Only the person knows, or it leans on another answer.
const ASK = /interviewed|applied (to|at|for|with)|know any(one|body)|\brelatives?\b|\breferred\b|prior question|previous (response|question)|you selected|if (yes|so|no|not|other)\b|email me/i;
const ESSAY = /\b(why|describe|tell us|share|excites?|interests? you|motivat\w+|experience|example|proud|how (have|do|did|would|will) you|what (did|have you|makes|would you))\b/i;
const AGREE_OPTION = /^(i |yes, i )?(agree|understand|acknowledge|confirm|accept|consent|certify|have read|will read)/i;

export const sameLabel = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const yn = (q: FormQuestion, v: "yes" | "no"): string | null => {
  if (q.type === "text" || q.type === "long") return v === "yes" ? "Yes" : "No";
  if (q.type !== "one") return null;
  const hit = q.options.filter(o => new RegExp(`^${v}\\b`, "i").test(o.label.trim()));
  return hit.length === 1 ? hit[0].label : null;
};
const pick = (q: FormQuestion, v: string): string | null => {
  if (!v.trim()) return null;
  if (q.type === "text" || q.type === "long" || q.type === "place") return v;
  if (q.type === "number") return /^\d+(\.\d+)?$/.test(v.trim()) ? v.trim() : null;
  if (q.type !== "one") return null;
  const hit = q.options.filter(o => sameLabel(o.label) === sameLabel(v));
  return hit.length === 1 ? hit[0].label : null;
};

export type DecideInput = { sheet: AnswerSheet; profile: Profile; company: string; jobLocation: string; saved: Record<string, string>; /** False when the company has rules about AI. */ drafts: boolean };

export function decide(q: FormQuestion, x: DecideInput): Decision {
  const { sheet } = x, l = q.label.replace(/\s+/g, " ").trim(), low = l.toLowerCase();
  const you = (why?: string, personal = false): Decision => ({ from: "you", ...(why ? { why } : {}), ...(personal ? { personal } : {}) });
  const from = (a: string | null, f: AnswerFrom, missing: string, why?: string): Decision => (a ? { from: f, answer: a, ...(why ? { why } : {}) } : you(missing));

  if (q.type === "file") return /resume|\bcv\b/i.test(l) ? { from: "resume" } : q.required ? you("Attach this file on the form.") : { from: "skip" };
  if (q.type === "date") return q.required ? you("Pick the date on the form.") : { from: "skip" };
  if (PERSONAL.test(l) || (q.options.length > 0 && q.options.every(o => AGREE_OPTION.test(o.label.trim())))) return you("A legal or personal question. Only you can answer it, on the form.", true);

  // ── May they work there ──
  const sponsor = /spons?or|\bvisa\b|work permit/i.test(l), allowed = /(authori[sz]ed|eligible|entitled|permitted|right|allowed) to work|work authori[sz]ation/i.test(l);
  if ((sponsor || allowed) && !ASK.test(l)) {
    if (!sheet.workCountries.length) return you("Say on your answer sheet where you can work without a sponsor.");
    // "The country you currently reside in" is where they live, not where the job is.
    const home = /\b(country|location|place)\b.{0,30}\b(you )?(currently |now )?(reside|live|living|residing|(are )?(located|based))\b/i.test(l) && !/\b(job|role|position|applying|applied)\b/i.test(l);
    const named = countriesIn(l), where = named.length ? named : home ? (sheet.country ? countriesIn(sheet.country) : []) : countriesIn(x.jobLocation);
    if (!where.length) return you(home ? "Add the country you live in to your answer sheet." : "The job's country is not clear.");
    const can = where.map(c => sheet.workCountries.includes(c));
    if (new Set(can).size > 1) return you(`The answer is different for ${where.join(" and ")}.`);
    // "Are you authorised to work without sponsorship?" asks about permission; "will you need sponsorship?" asks the opposite.
    const asksNeed = sponsor && /\b(require|need|requiring|needing)\b/i.test(l) && !/^(are|do) you (currently |legally |now )*(authori[sz]ed|eligible|entitled|permitted|allowed|have the right)/i.test(l);
    if (!asksNeed && !allowed) return you();
    const v = asksNeed ? !can[0] : can[0];
    return from(yn(q, v ? "yes" : "no"), "sheet", "None of the choices is a plain yes or no.", `Your sheet ${can[0] ? "lists" : "does not list"} ${where.join(", ")} as a place you can work without a sponsor.`);
  }
  if (ASK.test(l)) return you();
  if (/\b(worked|employed|work) (for|at|by)\b/i.test(l) && /\b(ever|previously|currently|before|past)\b/i.test(l)) {
    const been = x.profile.experience.some(e => namesMatch(e.company, x.company) || low.includes(e.company.toLowerCase()));
    return been || !x.profile.experience.length ? you() : from(yn(q, "no") , "profile", "Choose the answer on the form.", `${x.company} is not in your work history.`);
  }

  // ── Facts typed once ──
  const S = (v: string, name: string) => from(pick(q, v), "sheet", v ? "Your answer is not one of the choices." : `Add ${name} to your answer sheet.`);
  if (/^(legal )?first name|^given name/i.test(l)) return S(sheet.firstName, "your first name");
  if (/^(legal )?last name|^surname|^family name/i.test(l)) return S(sheet.lastName, "your last name");
  if (/preferred (first )?name|name you go by/i.test(l)) return S(sheet.preferredName, "the name you go by");
  if (/^(full |your |legal |full legal )*name$/i.test(l)) return S(`${sheet.firstName} ${sheet.lastName}`.trim(), "your name");
  if (/^e-?mail/i.test(l)) return S(sheet.email, "your email");
  if (/^(phone|mobile|contact number)/i.test(l)) return S(sheet.phone, "your phone");
  if (/linkedin/i.test(l)) return S(sheet.linkedin, "your LinkedIn link");
  if (/github/i.test(l)) return S(sheet.github, "your GitHub link");
  if (/^(personal |your )?(website|portfolio)/i.test(l)) return sheet.website || q.required ? S(sheet.website, "your website") : { from: "skip" };
  if (/salary|compensation|expected (pay|ctc)|pay expect/i.test(l)) return S(sheet.salary, "the pay you expect");
  if (/notice period/i.test(l)) return S(sheet.notice, "your notice period");
  if (/earliest|start date|available to start|when (can|could) you start/i.test(l)) return S(sheet.startDate, "your earliest start");
  if (/how did you (hear|find|learn)/i.test(l)) return S(sheet.heard, "how you heard about jobs");
  if (/\b(current|previous|recent)\b.*\b(employer|company)\b/i.test(l)) return S(sheet.employer, "your employer");
  if (/\b(current|previous|recent)\b.*\btitle\b/i.test(l)) return S(sheet.title, "your job title");
  if (/country.*\b(reside|live)\b|\b(reside|live)\b.*country/i.test(l)) return S(sheet.country, "your country");
  if ((/^(current |your )*location\b.{0,20}$/i.test(l) || /^where are you (currently |now )?(located|based|living)/i.test(l)) && q.id !== "location") return S(sheet.location, "where you live");
  const move = /relocat/i.test(l), office = /in[- ]person|\boffice\b|hybrid|on-?site/i.test(l);
  if ((move || office) && !/located|based|address|type "/i.test(l)) {
    const needs = [...(move ? [sheet.relocate] : []), ...(office ? [sheet.office] : [])];
    if (needs.some(n => !n)) return you(`Say on your answer sheet whether you would ${move ? "move" : "work from an office"}.`);
    // An office in a country they do not live in also means moving.
    const far = office && !!sheet.country && countriesIn(`${l} ${x.jobLocation}`).some(c => c !== sheet.country);
    if (far && !move && sheet.office === "yes" && sheet.relocate !== "yes") return you("This office is in another country.");
    return from(yn(q, needs.every(n => n === "yes") ? "yes" : "no"), "sheet", "None of the choices is a plain yes or no.");
  }

  const earlier = x.saved[sameLabel(l)];
  if (earlier) { const a = pick(q, earlier); if (a) return { from: "saved", answer: a, why: "Your answer from an earlier form." }; }
  if (/cover letter|additional information|anything else/i.test(l) && !q.required) return { from: "skip" };
  if ((q.type === "long" && (q.required || ESSAY.test(l))) || (q.type === "text" && l.length > 24 && ESSAY.test(l))) return x.drafts ? { from: "essay" } : you("This company has rules about using AI, so nothing was drafted.");
  return q.required ? you() : { from: "skip" };
}

/** What the form says about using AI, if anything. Any such rule means no drafting. */
export function aiRuleIn(questions: FormQuestion[], posting = ""): string | null {
  const AI = /\b(AI|A\.I\.|artificial intelligence|ChatGPT|generative)\b/, NO = /prohibit|not (use|using|permitted|allowed)|don.t use|refrain|without (the )?(use|help|assistance|aid)|unassisted|policy|attest/i;
  const q = questions.find(x => AI.test(x.label) && /policy|usage|attest|disclos|use of/i.test(x.label)) ?? questions.find(x => AI.test(x.help) && NO.test(x.help));
  if (q) return `${q.label.trim()}${q.help ? `: ${q.help}` : ""}`.slice(0, 1500);
  const s = posting.split(/(?<=[.!?])\s+/).find(t => AI.test(t) && /application|apply|interview|cover letter|answers/i.test(t) && /prohibit|not (use|using|permitted|allowed)|don.t use|refrain|without (the )?(use|help|assistance|aid)/i.test(t));
  return s ? s.slice(0, 600) : null;
}
