// THE STRUCTURE CHECK on a rendered DOCX. Reads the real file's paragraphs
// (unzipped word/document.xml, not the content object) and asserts the
// Part B structure: the heading order, every role's role line, sub-labels
// only where expected, at least three builds, a Certifications line, the
// PROFILE paragraph, and text integrity (every bullet is exactly a profile
// bullet or build, none ends in an ellipsis, no em dashes anywhere).
//
// Shared by the golden test (lib/__tests__/resume-structure.golden.test.ts),
// scripts/verify-structure.ts and the e2e smoke test, so all three run the
// same assertions on the same kind of file.

import type { Profile } from "./profile";
import { listProfileBullets } from "./profile-bullets";
import { headingOrderFor, headingsFor, layoutFor, rolesNewestFirst, MIN_BUILDS, maximumFor, BUILDS_MAX } from "./resume-structure";
import { CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL } from "./resume-sublabels";
import { sameEngagementAcross, isConfirmedSideBuild } from "./project-kind";
import { repairEmDashes } from "./confidentiality-rules";

export type DocxParagraph = { text: string; isBullet: boolean; boldText: string };

const decode = (s: string) => s
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&amp;/g, "&");

/** Every paragraph of a DOCX, in order: its text (tabs kept), whether it is a list bullet, and its bold text. */
export async function readDocxParagraphs(docx: Buffer): Promise<DocxParagraph[]> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const JSZip = require("jszip");
  const zip = await JSZip.loadAsync(docx);
  const xml: string = (await zip.file("word/document.xml")?.async("string")) ?? "";
  const out: DocxParagraph[] = [];
  for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    let text = "";
    let boldText = "";
    for (const r of p.matchAll(/<w:r[ >][\s\S]*?<\/w:r>/g)) {
      const run = r[0];
      const bold = /<w:b\/>|<w:b w:val="(true|1)"\/>/.test(run);
      let t = "";
      for (const piece of run.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)) t += piece[1] !== undefined ? decode(piece[1]) : "\t";
      text += t;
      if (bold) boldText += t;
    }
    out.push({ text, isBullet: /<w:numPr>/.test(p), boldText });
  }
  return out;
}

export type StructureCheckOptions = {
  /** Companies that must show both sub-labels; every other role must show none. */
  subLabelCompanies?: string[];
  /** Roles the assembly left off because they had no bullets (ResumeContent.rolesNotRendered): reported, not expected. */
  rolesNotRendered?: { company: string; role: string; reason: string }[];
};

export type StructureCheckResult = {
  ok: boolean;
  errors: string[];
  headings: string[];
  roleLines: string[];
  /** Bullets shown per role, newest first. */
  bulletsPerRole: { company: string; bullets: number }[];
  builds: number;
  /** Build names as rendered, in order. */
  buildNames: string[];
  /** The same engagement in two sections (experience bullets, builds, education lines). */
  duplicates: string[];
  /** Data warnings (profile data to fix), never a structure failure. */
  warnings: string[];
};

type SectionItem = { section: string; text: string; name?: string };

/**
 * Every pair of rendered items that describe the same engagement, WITHIN a
 * section as well as across sections (experience bullets, builds, education
 * and publication lines): isSameEngagement, a build named inside a bullet,
 * or one tool under two build names.
 */
export function crossSectionDuplicates(items: SectionItem[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (!sameEngagementAcross(a, b)) continue;
      const where = a.section === b.section ? `twice in ${a.section}` : `in ${a.section} and ${b.section}`;
      out.push(`same engagement ${where}: "${(a.name ?? a.text).slice(0, 70)}" / "${(b.name ?? b.text).slice(0, 70)}"`);
    }
  }
  return out;
}

const EM_DASH = /—/;

/** Asserts the Part B structure on rendered paragraphs, against the profile they were built from. */
export function checkResumeStructure(paragraphs: DocxParagraph[], profile: Profile, opts: StructureCheckOptions = {}): StructureCheckResult {
  const errors: string[] = [];
  // Data warnings: something in the profile to fix, not a structure failure.
  const warnings: string[] = [];
  const texts = paragraphs.map(p => p.text.trim());
  const layout = layoutFor(profile);
  const ORDER = headingOrderFor(layout), H = headingsFor(layout);
  const headingSet = new Set(ORDER);
  const headingIdx = texts.map((t, i) => (headingSet.has(t) ? i : -1)).filter(i => i >= 0);
  const headings = headingIdx.map(i => texts[i]);

  // Heading order: exactly Part B (a section with no profile data is the only allowed gap).
  const expected = ORDER.filter(h => headings.includes(h));
  if (JSON.stringify(headings) !== JSON.stringify(expected)) errors.push(`heading order ${headings.join(" > ")} is not ${expected.join(" > ")}`);
  const missing = ORDER.filter(h => !headings.includes(h) && sectionHasProfileData(h, profile, H));
  if (missing.length) errors.push(`missing section(s) the profile has data for: ${missing.join(", ")}`);
  if (new Set(headings).size !== headings.length) errors.push("a heading appears twice");

  const section = (h: string) => {
    const start = texts.indexOf(h);
    if (start < 0) return [] as number[];
    const next = headingIdx.find(i => i > start) ?? texts.length;
    return Array.from({ length: next - start - 1 }, (_, k) => start + 1 + k);
  };

  // PROFILE paragraph.
  const profileParas = section("PROFILE").filter(i => texts[i]);
  if (profileParas.length !== 1) errors.push(`PROFILE has ${profileParas.length} paragraphs (expected 1)`);

  // Every role with its role line "Company | Title<TAB>Dates | Location", newest first.
  const expIdx = section("EXPERIENCE");
  const roleLines = expIdx.filter(i => paragraphs[i].text.includes("\t") && !paragraphs[i].isBullet).map(i => texts[i]);
  // A role with no bullets is never rendered: it is reported (rolesNotRendered), not expected.
  const notRendered = opts.rolesNotRendered ?? [];
  for (const r of notRendered) warnings.push(`${r.company} | ${r.role} not rendered: ${r.reason}`);
  const expectedRoles = rolesNewestFirst(profile).filter(r => !notRendered.some(n => n.company === r.company && n.role === r.role));
  const found: { r: (typeof expectedRoles)[number]; i: number }[] = [];
  for (const r of expectedRoles) {
    const i = expIdx.find(k => texts[k].startsWith(`${r.company} | ${r.role}\t`));
    if (i === undefined) errors.push(`role line missing for ${r.company} | ${r.role}`);
    else found.push({ r, i });
  }
  const roles = found.map(x => x.r);
  const roleAt = found.map(x => x.i);
  if (roleAt.some((v, k) => k > 0 && v < roleAt[k - 1])) errors.push("roles are not newest first");
  if (roleLines.length !== expectedRoles.length) errors.push(`${roleLines.length} role lines for ${expectedRoles.length} roles`);

  // Sub-labels: both under the named companies, none elsewhere.
  const labelSet = new Set([CONSULTING_ENGAGEMENTS_LABEL, AI_BUILDS_LABEL]);
  roles.forEach((r, k) => {
    const from = roleAt[k];
    if (from === undefined) return;
    const to = roleAt[k + 1] ?? (expIdx.length ? expIdx[expIdx.length - 1] + 1 : from);
    const labels = texts.slice(from + 1, to).filter(t => labelSet.has(t));
    const want = opts.subLabelCompanies?.includes(r.company);
    if (want && (labels[0] !== CONSULTING_ENGAGEMENTS_LABEL || labels[1] !== AI_BUILDS_LABEL || labels.length !== 2)) {
      errors.push(`${r.company} should show ${CONSULTING_ENGAGEMENTS_LABEL} then ${AI_BUILDS_LABEL}, shows [${labels.join(", ")}]`);
    }
    if (!want && opts.subLabelCompanies && labels.length) errors.push(`${r.company} shows sub-labels [${labels.join(", ")}] but should not`);
  });

  // Maximums (the taper): no role over its maximum, no older role with more bullets than the current role.
  const perRole = roles.map((r, k) => {
    const from = roleAt[k];
    if (from === undefined) return 0;
    const to = roleAt[k + 1] ?? (expIdx.length ? expIdx[expIdx.length - 1] + 1 : from);
    return paragraphs.slice(from + 1, to).filter(p => p.isBullet).length;
  });
  perRole.forEach((n, k) => {
    if (n === 0) errors.push(`${roles[k].company} | ${roles[k].role} renders with no bullets`);
    const max = maximumFor(k).total;
    if (max !== undefined && n > max) errors.push(`${roles[k].company} shows ${n} bullets, over its maximum of ${max}`);
    if (k > 0 && n > perRole[0]) errors.push(`${roles[k].company} shows ${n} bullets, more than the current role (${perRole[0]})`);
  });

  // Builds: at least three when the profile has three side builds.
  const buildIdx = section(H.builds).filter(i => paragraphs[i].isBullet);
  const builds = buildIdx.length;
  const buildNames = buildIdx.map(i => texts[i].split(":")[0]);
  // Builds come only from projects confirmed as side builds; fewer than 3 confirmed is a DATA warning, not a structure failure.
  const profileBuilds = (profile.projects ?? []).filter(p => p.description?.trim() && isConfirmedSideBuild(p)).length;
  if (builds < Math.min(MIN_BUILDS, profileBuilds)) errors.push(`${builds} builds (at least ${Math.min(MIN_BUILDS, profileBuilds)} expected)`);
  if (profileBuilds < MIN_BUILDS) warnings.push(`only ${profileBuilds} project(s) confirmed as side builds (3 wanted): confirm kinds on the profile page`);
  if (builds > BUILDS_MAX) errors.push(`${builds} builds (at most ${BUILDS_MAX})`);

  // Certifications line.
  if ((profile.certifications ?? []).some(c => c.name?.trim()) && !section(H.skills).some(i => texts[i].startsWith("Certifications:"))) {
    errors.push("no Certifications line");
  }

  // Text integrity: bullets are exact profile text; nothing ends in an ellipsis; no em dashes.
  const allowed = new Set<string>();
  // Exact profile text, with the one permitted change: an em dash rendered as ", ".
  for (const b of listProfileBullets(profile)) {
    if (b.sourceType === "experience") allowed.add(repairEmDashes(b.text).replace(/\*\*/g, ""));
    else allowed.add(repairEmDashes(`${b.sourceId}: ${b.text}`).replace(/\*\*/g, ""));
  }
  paragraphs.forEach(p => {
    const t = p.text.trim();
    if (!t) return;
    if (p.isBullet && !allowed.has(t)) errors.push(`bullet is not exact profile text: "${t.slice(0, 90)}"`);
    if (/(…|\.\.\.)$/.test(t)) errors.push(`paragraph ends with an ellipsis: "${t.slice(-60)}"`);
    if (EM_DASH.test(t)) errors.push(`em dash in: "${t.slice(0, 90)}"`);
  });

  // No engagement in more than one section.
  const items: SectionItem[] = [
    ...expIdx.filter(i => paragraphs[i].isBullet).map(i => ({ section: "EXPERIENCE", text: texts[i] })),
    ...buildIdx.map(i => { const [name, ...rest] = texts[i].split(": "); return { section: "INDEPENDENT BUILDS", text: rest.join(": ") || texts[i], name }; }),
    ...section(H.education).filter(i => texts[i] && !paragraphs[i].text.includes("\t")).map(i => ({ section: "EDUCATION AND PUBLICATIONS", text: texts[i] })),
  ];
  const duplicates = crossSectionDuplicates(items);
  errors.push(...duplicates);

  return { ok: errors.length === 0, errors, headings, roleLines, bulletsPerRole: roles.map((r, k) => ({ company: r.company, bullets: perRole[k] })), builds, buildNames, duplicates, warnings };
}

function sectionHasProfileData(heading: string, p: Profile, H: ReturnType<typeof headingsFor>): boolean {
  switch (heading) {
    case H.experience: return p.experience.some(e => !e.excludeFromResume);
    case H.builds: return (p.projects ?? []).some(x => x.description?.trim());
    case H.sectors: return (p.sectorExperience ?? []).some(s => s.sector?.trim());
    case H.skills: return Object.keys(p.skills ?? {}).length > 0 || (p.certifications ?? []).length > 0;
    case H.education: return (p.education ?? []).length > 0 || (p.publications ?? []).length > 0;
    default: return false; // PROFILE is model-written; checked separately
  }
}
