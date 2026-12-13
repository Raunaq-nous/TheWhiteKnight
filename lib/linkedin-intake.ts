// LinkedIn interface text, stripped before a posting is extracted. A copied
// or scraped LinkedIn posting carries the page's own buttons and prompts
// ("See who PwC Malaysia has hired for this role", "Apply", "Save",
// "Promoted"), and an extractor that reads them as data saves the company as
// "See who PwC Malaysia has hired for this role". Pure and client-safe.

// Whole lines that are LinkedIn interface, not posting text.
const UI_LINES: RegExp[] = [
  /^see who .+ has hired for this role\.?$/i,
  /^(easy )?apply( now)?$/i,
  /^save(d)?$/i,
  /^promoted( by hirer)?$/i,
  /^(actively (recruiting|hiring)|be an early applicant|reposted .*|posted .* ago|\d+\s*(hours?|days?|weeks?|months?) ago)$/i,
  /^(over )?\d[\d,]*\+?\s*applicants?$/i,
  /^\d[\d,]*\s*(people )?clicked apply$/i,
  /^(show (more|less)|see more|see less|…\s*more|\.\.\.\s*more)$/i,
  /^(meet the hiring team|message|follow|following|connect|share|report this job|set alert|job alert|get notified about new .+ jobs.*)$/i,
  /^(your profile matches .*|how you match|see how you compare to .*|am i a good fit for this job\?|tailor my resume.*|help me stand out.*)$/i,
  /^(responses managed off linkedin|on-site|hybrid|remote|full-time|part-time|contract|internship)\s*(·|$)/i,
  /^(skills|about the job|about the company|people you can reach out to)$/i,
];

// Interface phrases that can be fused into a company or role value.
const UI_FRAGMENTS: RegExp[] = [
  /\bsee who (.+?) has hired for this role\b/i,
  /\s*[·•|]\s*(promoted|easy apply|actively recruiting|reposted.*|\d+\s*applicants?.*)$/i,
  /^(promoted|easy apply|apply|save)\s*[·•|:-]\s*/i,
  /\s+(promoted|easy apply)$/i,
];

/** The posting text with LinkedIn interface lines removed (the "See who … has hired" line yields the company). */
export function stripLinkedInChrome(text: string): { text: string; companyHint: string | null; removed: string[] } {
  let companyHint: string | null = null;
  const removed: string[] = [];
  const kept: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const hired = line.match(/^see who (.+?) has hired for this role\.?$/i);
    if (hired) companyHint = companyHint ?? hired[1].trim();
    if (line && UI_LINES.some(re => re.test(line))) { removed.push(line); continue; }
    kept.push(raw);
  }
  return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(), companyHint, removed };
}

/** A company or role value with LinkedIn interface text removed: "See who PwC Malaysia has hired for this role" becomes "PwC Malaysia". */
export function cleanLinkedInField(value: string): { value: string; changed: boolean } {
  let v = (value ?? "").trim();
  const hired = v.match(/\bsee who (.+?) has hired for this role\b/i);
  if (hired) v = hired[1].trim();
  for (const re of UI_FRAGMENTS.slice(1)) v = v.replace(re, "").trim();
  return { value: v, changed: v !== (value ?? "").trim() };
}

/** True when a value still contains LinkedIn interface text (flagged for the person to confirm). */
export function hasLinkedInChrome(value: string): boolean {
  const v = (value ?? "").trim();
  if (!v) return false;
  return UI_FRAGMENTS.some(re => re.test(v)) || UI_LINES.some(re => re.test(v)) || /\b(has hired for this role|applicants?|easy apply|promoted)\b/i.test(v);
}

export type IntakeRepair = { id: string; slug: string; field: "company" | "role"; current: string; proposed: string };

/** Existing applications whose company or role carries LinkedIn interface text, with the corrected value proposed. */
export function linkedInRepairs(apps: { id: string; slug: string; company: string; role: string }[]): IntakeRepair[] {
  const out: IntakeRepair[] = [];
  for (const a of apps) {
    for (const field of ["company", "role"] as const) {
      const current = a[field] ?? "";
      if (!hasLinkedInChrome(current)) continue;
      out.push({ id: a.id, slug: a.slug, field, current, proposed: cleanLinkedInField(current).value });
    }
  }
  return out;
}
