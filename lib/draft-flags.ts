// THE WARNINGS ON A DRAFT, kept honest while it changes. A warning goes when
// what it is about is gone from the text, and comes back if the text does. One
// that cannot be matched to words stays until the person says they checked it.
import { mentionsCompany } from "./outreach-profile";

const flat = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
export function stillApplies(flag: string, text: string, original: string): boolean {
  const now = flat(text), then = flat(original), end = now.slice(-420);
  if (/does not end by asking/i.test(flag)) return !(/problem|challenge/.test(end) && /\?|would love|happy to|glad to/.test(end));
  if (/does not end with a question/i.test(flag)) return !end.includes("?");
  if (/link to the tool is missing/i.test(flag)) return !/https?:\/\//.test(now);
  if (/\[First Name\]/i.test(flag)) return /\[first name\]/.test(now);
  const gap = flag.match(/^Fill in (\[[^\]]+\])/)?.[1]; if (gap) return now.includes(flat(gap));
  if (/been studying/i.test(flag)) return /\bi(?:'ve| have) been (?:studying|learning)\b/.test(now);
  const who = flag.match(/names your current employer, ([^:.]+)/i)?.[1]; if (who) return mentionsCompany(text, who.trim());
  const n = flag.match(/\b(?:number|figure) (\d[\d,.]*)/i)?.[1]; if (n) return text.replace(/,/g, "").includes(n.replace(/,/g, "").replace(/\.$/, ""));
  // Words quoted from the draft: gone from the text, gone from the list. When they never were there word for word, it cannot be told.
  const q = flag.match(/["\u201c]([^"\u201d]{4,})["\u201d]/)?.[1]; if (q) { const w = flat(q).replace(/(\.{3}|\u2026)$/, ""); if (then.includes(w)) return now.includes(w); }
  return true;
}
export const flagsFor = (flags: string[], text: string, original: string): string[] => [...new Set(flags)].filter(f => stillApplies(f, text, original));

/** The founder pitch ends with notes for its author. They are cut off here, so they can never be sent. */
export function splitPrivate(text: string): { message: string; notes: string } {
  const at = text.search(/\n\s*(?:-{3,}\s*\n\s*)?[*_#\s]*(?:BEFORE YOU SEND|FOR YOUR EYES|NOTES? (?:TO|FOR) (?:YOURSELF|SELF))/i);
  return at < 0 ? { message: text, notes: "" } : { message: text.slice(0, at).replace(/\n\s*-{3,}\s*$/, "").trim(), notes: text.slice(at).replace(/^\s*-{3,}/, "").replace(/^[\s*_#]*BEFORE YOU SEND[^\n]*\n?/i, "").trim() };
}
