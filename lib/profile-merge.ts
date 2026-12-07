// Deterministic diff/merge engine for profile enrichment (Features 1 & 3).
// The LLM only EXTRACTS candidate entities from text; matching them against
// the existing profile and deciding add-vs-enrich-vs-nothing-to-do happens
// here, not in the model — this is what's actually testable and reliable.

import { Profile, ExperienceEntry, EducationEntry, ProjectEntry, Publication, Certification, type BulletCategory, type SectorExperience } from "./profile";
import { storeBulletCategories } from "./bullet-category";
import { sameEngagement } from "./resume-dedupe";
import { isSameEngagement } from "./resume-fill";
import { findTerms, substituteTerms, type TermFinding } from "./confidentiality-rules";

// bulletCategories: the write-time sub-label category per bullet text,
// classified server-side (lib/server/bullet-classifier.ts) and stored on
// accept; a bullet missing from it is stored as a consulting engagement.
export type CandidateExperience = { company: string; role: string; tenure: string; location?: string | null; bullets: string[]; bulletCategories?: Record<string, BulletCategory> | null };
export type CandidateEducation = { institution: string; degree: string; field?: string | null; years: string; gpa?: string | null; achievements?: string[] | null };
export type CandidateProject = { name: string; description: string; stack?: string | null; outcomes?: string | null; repoUrl?: string | null };
export type CandidatePublication = { title: string; publication: string; year: string; url?: string | null };
export type CandidateCertification = { name: string; issuer?: string | null; date?: string | null; relevance?: string | null };
export type CandidateSkillGroup = { category: string; items: string[] };
export type CandidateSector = { sector: string; items: string[] };

// Fields are nullable (not just optional) to match the zod schema the model
// output is validated against — models routinely emit null for an omitted
// optional field rather than dropping the key.
export type ExtractedProfileData = {
  experience?: CandidateExperience[] | null;
  education?: CandidateEducation[] | null;
  projects?: CandidateProject[] | null;
  publications?: CandidatePublication[] | null;
  certifications?: CandidateCertification[] | null;
  skills?: CandidateSkillGroup[] | null;
  sectors?: CandidateSector[] | null;
};

export type MergeEntityType = "experience" | "education" | "project" | "publication" | "certification" | "skill" | "sector";
// "conflict": the resume and the profile disagree on a fact (a title, dates,
// a location, a company name, a build's wording). Nothing changes unless the
// person approves the resume's value.
export type MergeAction = "add" | "enrich" | "conflict";

export type MergeDiffItem = {
  id: string;
  entityType: MergeEntityType;
  action: MergeAction;
  /** Existing entry this enriches (label only, e.g. company/institution name). Undefined for "add". */
  targetLabel?: string;
  /** Human-readable one-line summary for the review UI. */
  summary: string;
  /** What will actually be added — new bullets, new skill items, filled-in fields, or the whole new entry. */
  preview: string;
  /** Opaque payload consumed by applyMergeDiffItem — not meant to be read by the UI. */
  payload: unknown;
  /**
   * Set when the item contains a forbidden term. The payload and preview
   * already carry the mandated substitute, so approving saves the
   * substituted text; with a block-only term (no substitute) the item
   * cannot be approved as is.
   */
  confidentiality?: { findings: TermFinding[]; blockOnly: boolean; originalPreview: string };
};

// ---------------------------------------------------------------------------
// Normalization + matching (mirrors app/api/contacts/search/route.ts's
// normalizeCompany/companyMatches, generalized for any entity name).
// ---------------------------------------------------------------------------

// "&" and "and" are the same word, and legal-form suffixes (Company, Co.,
// Inc., Ltd, ...) are dropped, so "Global Strategy Consultancy", "Global Strategy Consultancy and Company" and
// "Global Strategy Consultancy & Co." all normalize to "consultancy". Without this an import created a
// second employer entry for an employer the profile already had.
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]/g, " ")
    .replace(/\b(inc|llc|ltd|limited|corp|corporation|co|company|plc|group)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|\s)and$/, "")
    .trim();
}

export function namesMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function tokenize(s: string): Set<string> {
  return new Set(
    s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(t => t.length > 2)
  );
}

/**
 * Jaccard similarity on word sets — catches near-duplicate bullets with
 * different phrasing. Exported so other write-back paths (e.g. the job-time
 * gap-fill flow) reuse the exact same dedupe rule as the extraction merge
 * engine, instead of re-implementing it.
 */
export function textSimilarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const t of ta) if (tb.has(t)) intersection++;
  const union = ta.size + tb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

const BULLET_DUPLICATE_THRESHOLD = 0.6;

export function splitBullets(s: string): string[] {
  return s.split("\n").map(b => b.trim()).filter(Boolean);
}

/**
 * Two checks, deliberately kept independent (either one alone catches a
 * real duplicate the other misses):
 *   - textSimilarity (Jaccard, union-based) — catches close paraphrases
 *     where both sides are a similar length.
 *   - sameEngagement (containment, from lib/resume-dedupe.ts) — catches
 *     the SAME underlying engagement described at very different lengths
 *     or in very different wording (e.g. a terse existing bullet and a
 *     fuller imported one about the same deal), which Jaccard's
 *     union-based ratio systematically under-scores. This is what the
 *     master-profile import's real, reported "EMEA B2B Series A shows up
 *     twice, phrased differently" duplicate needed — Jaccard alone missed
 *     it because the two phrasings shared too few words relative to their
 *     combined vocabulary, even though one is a near-total subset of the
 *     other's distinctive nouns.
 */
export function isNewBullet(candidate: string, existingBullets: string[]): boolean {
  return !existingBullets.some(b => textSimilarity(b, candidate) >= BULLET_DUPLICATE_THRESHOLD || sameEngagement(b, candidate) || isSameEngagement(b, candidate));
}

let idCounter = 0;
function nextDiffId(): string {
  idCounter += 1;
  return `diff-${Date.now()}-${idCounter}`;
}

// ---------------------------------------------------------------------------
// Per-entity-type diffing
// ---------------------------------------------------------------------------

function diffExperience(candidates: CandidateExperience[], existing: ExperienceEntry[]): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  for (const cand of candidates) {
    const match = existing.find(e => namesMatch(e.company, cand.company));
    if (!match) {
      items.push({
        id: nextDiffId(),
        entityType: "experience",
        action: "add",
        summary: `Add role: ${cand.role} at ${cand.company}`,
        preview: `${cand.role} | ${cand.company} | ${cand.tenure}\n${cand.bullets.map(b => `- ${b}`).join("\n")}`,
        payload: cand,
      });
      continue;
    }
    const existingBullets = splitBullets(match.bullets);
    const newBullets = cand.bullets.filter(b => isNewBullet(b, existingBullets));
    if (newBullets.length === 0) continue; // nothing new — silently skip
    items.push({
      id: nextDiffId(),
      entityType: "experience",
      action: "enrich",
      targetLabel: match.company,
      summary: `Add ${newBullets.length} bullet${newBullets.length === 1 ? "" : "s"} to ${match.role} at ${match.company}`,
      preview: newBullets.map(b => `+ ${b}`).join("\n"),
      payload: { experienceId: match.id, newBullets, categories: Object.fromEntries(newBullets.map(b => [b, cand.bulletCategories?.[b] ?? null])) },
    });
  }
  return items;
}

function diffEducation(candidates: CandidateEducation[], existing: EducationEntry[]): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  for (const cand of candidates) {
    const match = existing.find(e => namesMatch(e.institution, cand.institution));
    if (!match) {
      items.push({
        id: nextDiffId(),
        entityType: "education",
        action: "add",
        summary: `Add education: ${cand.degree} at ${cand.institution}`,
        preview: `${cand.degree}${cand.field ? ` in ${cand.field}` : ""} | ${cand.institution} | ${cand.years}`,
        payload: cand,
      });
      continue;
    }
    const fills: Partial<EducationEntry> = {};
    if (!match.gpa && cand.gpa) fills.gpa = cand.gpa;
    const existingAch = match.achievements ? splitBullets(match.achievements) : [];
    const newAch = (cand.achievements ?? []).filter(a => isNewBullet(a, existingAch));
    if (Object.keys(fills).length === 0 && newAch.length === 0) continue;
    const previewParts: string[] = [];
    if (fills.gpa) previewParts.push(`GPA: ${fills.gpa}`);
    if (newAch.length) previewParts.push(...newAch.map(a => `+ ${a}`));
    items.push({
      id: nextDiffId(),
      entityType: "education",
      action: "enrich",
      targetLabel: match.institution,
      summary: `Enrich education: ${match.institution}`,
      preview: previewParts.join("\n"),
      payload: { educationId: match.id, fills, newAchievements: newAch },
    });
  }
  return items;
}

function diffProjects(candidates: CandidateProject[], existing: ProjectEntry[]): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  for (const cand of candidates) {
    const match = existing.find(p => namesMatch(p.name, cand.name));
    if (!match) {
      items.push({
        id: nextDiffId(),
        entityType: "project",
        action: "add",
        summary: `Add project: ${cand.name}`,
        preview: `${cand.name}: ${cand.description}`,
        payload: cand,
      });
      continue;
    }
    const fills: Partial<ProjectEntry> = {};
    if (!match.outcomes && cand.outcomes) fills.outcomes = cand.outcomes;
    if (!match.repoUrl && cand.repoUrl) fills.repoUrl = cand.repoUrl;
    if (!match.description?.trim() && cand.description) fills.description = cand.description;
    // Existing wording is kept: a different description is a conflict the person decides.
    if (match.description?.trim() && cand.description && textSimilarity(match.description, cand.description) < BULLET_DUPLICATE_THRESHOLD) {
      items.push(conflictItem("project", match.id, match.name, "description", match.description, cand.description));
    }
    if (Object.keys(fills).length === 0) continue;
    items.push({
      id: nextDiffId(),
      entityType: "project",
      action: "enrich",
      targetLabel: match.name,
      summary: `Enrich project: ${match.name}`,
      preview: Object.entries(fills).map(([k, v]) => `${k}: ${v}`).join("\n"),
      payload: { projectId: match.id, fills },
    });
  }
  return items;
}

function diffPublications(candidates: CandidatePublication[], existing: Publication[]): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  for (const cand of candidates) {
    const match = existing.find(p => namesMatch(p.title, cand.title));
    if (match) continue; // publications are immutable facts — nothing to enrich, just skip duplicates
    items.push({
      id: nextDiffId(),
      entityType: "publication",
      action: "add",
      summary: `Add publication: ${cand.title}`,
      preview: `${cand.title} — ${cand.publication} (${cand.year})`,
      payload: cand,
    });
  }
  return items;
}

function diffCertifications(candidates: CandidateCertification[], existing: Certification[]): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  for (const cand of candidates) {
    const match = existing.find(c => namesMatch(c.name, cand.name));
    if (!match) {
      items.push({
        id: nextDiffId(),
        entityType: "certification",
        action: "add",
        summary: `Add certification: ${cand.name}`,
        preview: `${cand.name}${cand.issuer ? ` — ${cand.issuer}` : ""}${cand.date ? ` (${cand.date})` : ""}`,
        payload: cand,
      });
      continue;
    }
    const fills: Partial<Certification> = {};
    if (!match.issuer && cand.issuer) fills.issuer = cand.issuer;
    if (!match.relevance && cand.relevance) fills.relevance = cand.relevance;
    if (Object.keys(fills).length === 0) continue;
    items.push({
      id: nextDiffId(),
      entityType: "certification",
      action: "enrich",
      targetLabel: match.name,
      summary: `Enrich certification: ${match.name}`,
      preview: Object.entries(fills).map(([k, v]) => `${k}: ${v}`).join("\n"),
      payload: { certificationId: match.id, fills },
    });
  }
  return items;
}

function diffSkills(candidates: CandidateSkillGroup[], existing: Record<string, string>): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  const existingCategoryKeys = Object.keys(existing);
  for (const cand of candidates) {
    const matchKey = existingCategoryKeys.find(k => namesMatch(k, cand.category));
    const existingItems = matchKey
      ? existing[matchKey].split(",").map(s => s.trim().toLowerCase()).filter(Boolean)
      : [];
    const newItems = cand.items.filter(item => !existingItems.includes(item.trim().toLowerCase()));
    if (newItems.length === 0) continue;
    items.push({
      id: nextDiffId(),
      entityType: "skill",
      action: matchKey ? "enrich" : "add",
      targetLabel: matchKey ?? cand.category,
      summary: matchKey
        ? `Add ${newItems.length} skill${newItems.length === 1 ? "" : "s"} to "${matchKey}"`
        : `Add new skill category "${cand.category}"`,
      preview: newItems.join(", "),
      payload: { category: matchKey ?? cand.category, newItems, isNewCategory: !matchKey },
    });
  }
  return items;
}

function diffSectors(candidates: CandidateSector[], existing: SectorExperience[]): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  for (const cand of candidates) {
    if (!cand.sector?.trim()) continue;
    const match = existing.find(e => namesMatch(e.sector, cand.sector));
    const have = match ? match.items.split(/[,;]/).map(x => x.trim().toLowerCase()).filter(Boolean) : [];
    const newItems = cand.items.map(x => x.trim()).filter(x => x && !have.includes(x.toLowerCase()));
    if (match && newItems.length === 0) continue;
    items.push({
      id: nextDiffId(),
      entityType: "sector",
      action: match ? "enrich" : "add",
      targetLabel: match?.sector ?? cand.sector,
      summary: match ? `Add ${newItems.length} item${newItems.length === 1 ? "" : "s"} to sector "${match.sector}"` : `Add sector "${cand.sector}"`,
      preview: match ? newItems.join(", ") : `${cand.sector}: ${newItems.join(", ")}`,
      payload: { sectorId: match?.id ?? null, sector: match?.sector ?? cand.sector.trim(), newItems },
    });
  }
  return items;
}

type ConflictField = "company" | "role" | "tenure" | "location" | "description";
const FIELD_LABEL: Record<ConflictField, string> = { company: "company name", role: "title", tenure: "dates", location: "location", description: "description" };

function conflictItem(entity: "experience" | "project", targetId: string, targetLabel: string, field: ConflictField, current: string, incoming: string): MergeDiffItem {
  return {
    id: nextDiffId(),
    entityType: entity,
    action: "conflict",
    targetLabel,
    summary: `${targetLabel}: the ${FIELD_LABEL[field]} ${field === "tenure" ? "differ" : "differs"}. Profile: "${current}". Resume: "${incoming}".`,
    preview: `Approve to use the resume's ${FIELD_LABEL[field]}: "${incoming}". Reject to keep "${current}".`,
    payload: { targetId, field, current, incoming },
  };
}

const sameValue = (a: string | undefined | null, b: string | undefined | null) =>
  (a ?? "").toLowerCase().replace(/[\u2012-\u2015]/g, "-").replace(/\s*-\s*/g, " - ").replace(/\s+/g, " ").trim()
  === (b ?? "").toLowerCase().replace(/[\u2012-\u2015]/g, "-").replace(/\s*-\s*/g, " - ").replace(/\s+/g, " ").trim();

/** Facts the resume and the profile disagree on, for roles in both: title, dates, location, company name spelling. */
export function diffExperienceConflicts(candidates: CandidateExperience[], existing: ExperienceEntry[]): MergeDiffItem[] {
  const items: MergeDiffItem[] = [];
  for (const cand of candidates) {
    const match = existing.find(e => namesMatch(e.company, cand.company));
    if (!match) continue;
    if (cand.company?.trim() && !sameValue(match.company, cand.company)) items.push(conflictItem("experience", match.id, match.company, "company", match.company, cand.company.trim()));
    if (cand.role?.trim() && !sameValue(match.role, cand.role)) items.push(conflictItem("experience", match.id, match.company, "role", match.role, cand.role.trim()));
    if (cand.tenure?.trim() && !sameValue(match.tenure, cand.tenure)) items.push(conflictItem("experience", match.id, match.company, "tenure", match.tenure, cand.tenure.trim()));
    if (cand.location?.trim() && !sameValue(match.location, cand.location)) items.push(conflictItem("experience", match.id, match.company, "location", match.location || "(none)", cand.location.trim()));
  }
  return items;
}

/** The resume sections the profile has no data for: each is left off every resume until it is filled. */
export function missingSectionWarnings(profile: Profile): string[] {
  const out: string[] = [];
  if (!profile.experience.some(e => !e.excludeFromResume)) out.push("EXPERIENCE: no roles in your profile, so resumes will have no experience section.");
  if (!(profile.projects ?? []).some(p => p.description?.trim())) out.push("INDEPENDENT BUILDS: no projects in your profile, so resumes will leave this section out.");
  if (!(profile.sectorExperience ?? []).some(s => s.sector?.trim())) out.push("SECTOR EXPERIENCE: no sector experience in your profile, so resumes will leave this section out.");
  if (!Object.keys(profile.skills ?? {}).length && !(profile.certifications ?? []).length) out.push("SKILLS AND CERTIFICATIONS: no skills or certifications in your profile, so resumes will leave this section out.");
  if (!(profile.education ?? []).length && !(profile.publications ?? []).length) out.push("EDUCATION AND PUBLICATIONS: no education or publications in your profile, so resumes will leave this section out.");
  return out;
}

/**
 * Diff LLM-extracted candidate entities against the current profile.
 * Returns only items with something genuinely new to review — matches with
 * nothing new are silently dropped, never shown as noise. With
 * `conflicts: true` (importing the person's latest resume, which lists every
 * role as written) it also lists what the two disagree on.
 */
export function diffExtractionAgainstProfile(extracted: ExtractedProfileData, profile: Profile, opts: { conflicts?: boolean } = {}): MergeDiffItem[] {
  return withTermProposals([
    ...(opts.conflicts ? diffExperienceConflicts(extracted.experience ?? [], profile.experience) : []),
    ...diffExperience(extracted.experience ?? [], profile.experience),
    ...diffEducation(extracted.education ?? [], profile.education),
    ...diffProjects(extracted.projects ?? [], profile.projects).filter(i => opts.conflicts || i.action !== "conflict"),
    ...diffPublications(extracted.publications ?? [], profile.publications),
    ...diffCertifications(extracted.certifications ?? [], profile.certifications),
    ...diffSkills(extracted.skills ?? [], profile.skills),
    ...diffSectors(extracted.sectors ?? [], profile.sectorExperience ?? []),
  ]);
}

// Payload fields that point at existing profile data and must never be rewritten.
const UNTOUCHED_KEYS = new Set(["current", "experienceId", "educationId", "projectId", "certificationId", "sectorId", "targetId", "field", "isNewCategory"]);

function deepSubstitute(v: unknown, key?: string): unknown {
  if (key && UNTOUCHED_KEYS.has(key)) return v;
  if (typeof v === "string") return substituteTerms(v);
  if (Array.isArray(v)) return v.map(x => deepSubstitute(x));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [substituteTerms(k), deepSubstitute(x, k)]));
  return v;
}

function deepStrings(v: unknown, key?: string): string[] {
  if (key && UNTOUCHED_KEYS.has(key)) return [];
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(x => deepStrings(x));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => deepStrings(x, k));
  return [];
}

/**
 * The confidentiality gate on the import, before anything is saved: every
 * proposed item is checked against the forbidden list, and an item with a
 * term is proposed WITH the mandated substitute, for approval. Nothing is
 * written until the person approves it.
 */
export function withTermProposals(items: MergeDiffItem[]): MergeDiffItem[] {
  return items.map(item => {
    const findings = deepStrings(item.payload).flatMap(t => findTerms(t));
    const unique = findings.filter((f, i) => findings.findIndex(g => g.term === f.term) === i);
    if (!unique.length) return item;
    const blockOnly = unique.some(f => f.substitute === null);
    const note = unique.map(f => (f.substitute === null
      ? `${f.label} has no substitute: reword it before saving`
      : `${f.label} becomes "${f.substitute.trim() || f.substitute}"`)).join("; ");
    return {
      ...item,
      payload: deepSubstitute(item.payload),
      preview: `${substituteTerms(item.preview)}\n[Confidentiality: ${note}]`,
      confidentiality: { findings: unique, blockOnly, originalPreview: item.preview },
    };
  });
}

// ---------------------------------------------------------------------------
// Apply — non-destructive: only adds new entries/fields, never overwrites
// or removes existing non-empty data.
// ---------------------------------------------------------------------------

function nanoid(): string {
  return Math.random().toString(36).slice(2, 9);
}

export function applyMergeDiffItem(profile: Profile, item: MergeDiffItem): Profile {
  if (item.action === "conflict") {
    // Only an APPROVED conflict reaches here: the resume's value replaces that one field.
    const { targetId, field, incoming } = item.payload as { targetId: string; field: ConflictField; incoming: string };
    if (item.entityType === "project") {
      return { ...profile, projects: profile.projects.map(p => (p.id === targetId && field === "description" ? { ...p, description: incoming } : p)) };
    }
    return { ...profile, experience: profile.experience.map(e => (e.id === targetId && field !== "description" ? { ...e, [field]: incoming } : e)) };
  }
  switch (item.entityType) {
    case "experience": {
      if (item.action === "add") {
        const cand = item.payload as CandidateExperience;
        const entry: ExperienceEntry = {
          id: nanoid(), company: cand.company, role: cand.role, tenure: cand.tenure,
          location: cand.location ?? "", current: false, bullets: cand.bullets.join("\n"),
        };
        // Every new bullet's category is stored now, never guessed later.
        const tagged = storeBulletCategories(entry, cand.bullets.map(b => [b, cand.bulletCategories?.[b]] as [string, BulletCategory | null | undefined]));
        return { ...profile, experience: [...profile.experience, tagged] };
      }
      const { experienceId, newBullets, categories } = item.payload as {
        experienceId: string; newBullets: string[]; categories?: Record<string, BulletCategory | null> | null;
      };
      return {
        ...profile,
        experience: profile.experience.map(e =>
          e.id === experienceId
            ? storeBulletCategories(
                { ...e, bullets: [...splitBullets(e.bullets), ...newBullets].join("\n") },
                newBullets.map(b => [b, categories?.[b]] as [string, BulletCategory | null | undefined]),
              )
            : e
        ),
      };
    }
    case "education": {
      if (item.action === "add") {
        const cand = item.payload as CandidateEducation;
        const entry: EducationEntry = {
          id: nanoid(), institution: cand.institution, degree: cand.degree, field: cand.field ?? "",
          years: cand.years, gpa: cand.gpa ?? undefined, achievements: cand.achievements?.join("\n"),
        };
        return { ...profile, education: [...profile.education, entry] };
      }
      const { educationId, fills, newAchievements } = item.payload as { educationId: string; fills: Partial<EducationEntry>; newAchievements: string[] };
      return {
        ...profile,
        education: profile.education.map(e => {
          if (e.id !== educationId) return e;
          const merged = { ...e, ...fills };
          if (newAchievements.length > 0) {
            merged.achievements = [...(e.achievements ? splitBullets(e.achievements) : []), ...newAchievements].join("\n");
          }
          return merged;
        }),
      };
    }
    case "project": {
      if (item.action === "add") {
        const cand = item.payload as CandidateProject;
        const entry: ProjectEntry = {
          id: nanoid(), name: cand.name, description: cand.description,
          stack: cand.stack ?? "", outcomes: cand.outcomes ?? "", repoUrl: cand.repoUrl ?? undefined,
        };
        return { ...profile, projects: [...profile.projects, entry] };
      }
      const { projectId, fills } = item.payload as { projectId: string; fills: Partial<ProjectEntry> };
      return {
        ...profile,
        projects: profile.projects.map(p => (p.id === projectId ? { ...p, ...fills } : p)),
      };
    }
    case "publication": {
      const cand = item.payload as CandidatePublication;
      const entry: Publication = { id: nanoid(), title: cand.title, publication: cand.publication, year: cand.year, url: cand.url ?? undefined };
      return { ...profile, publications: [...profile.publications, entry] };
    }
    case "certification": {
      if (item.action === "add") {
        const cand = item.payload as CandidateCertification;
        const entry: Certification = {
          id: nanoid(), name: cand.name, issuer: cand.issuer ?? "", date: cand.date ?? "", relevance: cand.relevance ?? undefined,
        };
        return { ...profile, certifications: [...profile.certifications, entry] };
      }
      const { certificationId, fills } = item.payload as { certificationId: string; fills: Partial<Certification> };
      return {
        ...profile,
        certifications: profile.certifications.map(c => (c.id === certificationId ? { ...c, ...fills } : c)),
      };
    }
    case "sector": {
      const { sectorId, sector, newItems } = item.payload as { sectorId: string | null; sector: string; newItems: string[] };
      const current = profile.sectorExperience ?? [];
      if (!sectorId) return { ...profile, sectorExperience: [...current, { id: nanoid(), sector, items: newItems.join(", ") }] };
      return {
        ...profile,
        sectorExperience: current.map(s => (s.id === sectorId ? { ...s, items: [...s.items.split(/[,;]/).map(x => x.trim()).filter(Boolean), ...newItems].join(", ") } : s)),
      };
    }
    case "skill": {
      const { category, newItems, isNewCategory } = item.payload as { category: string; newItems: string[]; isNewCategory: boolean };
      if (isNewCategory) {
        return { ...profile, skills: { ...profile.skills, [category]: newItems.join(", ") } };
      }
      const current = profile.skills[category] ?? "";
      const currentItems = current.split(",").map(s => s.trim()).filter(Boolean);
      return { ...profile, skills: { ...profile.skills, [category]: [...currentItems, ...newItems].join(", ") } };
    }
  }
}
