// Lines in a profile that say what someone was responsible for and not what
// changed. Only pointed out; the person decides. Pure.
import type { Profile } from "./profile";
const DUTY = /^(?:was |were )?(?:responsible for|in charge of|accountable for|tasked with|duties|managed|oversaw|supervised|handled|worked on|worked with|helped|assisted|supported|participated|involved in|led (?:a|the) team)\b/i;
const CHANGED = /\d|\b(?:cut|reduc|grew|grow|increas|improv|sav|doubl|tripl|halv|launch|won|faster|fewer|result|so that|which let|enabl|deliver)/i;
export function dutyLines(p: Pick<Profile, "experience"> | null): { company: string; line: string }[] {
  return (p?.experience ?? []).flatMap(e => (e.bullets ?? "").split("\n").map(l => l.replace(/^[\s\-*\u2022]+/, "").trim()).filter(l => DUTY.test(l) && !CHANGED.test(l)).map(line => ({ company: e.company, line }))).slice(0, 12);
}
/** "CEO | COO | Strategy | Growth": a row of titles, which says nothing. */
export const titleRow = (headline: string) => headline.split(/\s*[|\u2022/]\s*/).filter(Boolean).length >= 4;
