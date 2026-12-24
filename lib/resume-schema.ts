// Structured resume content. The model never authors resume text other than
// the profile paragraph: it RANKS profile bullet ids and orders the builds,
// sectors and skills (ResumeModelOutputSchema). Code assembles the content
// below from the profile (lib/resume-structure.ts), and every renderer
// (preview, DOCX, PDF, markdown) draws it in the ONE structure defined
// there, whatever the job or mode.

import { z } from "zod";
import { normalizeTextForATS } from "./ats";

/**
 * "${degree} in ${field}", except when field is ALREADY embedded in degree
 * (e.g. degree="B.Tech in Mechanical Engineering", field="Mechanical
 * Engineering"), which used to render the field twice.
 */
export function formatDegreeLine(degree: string, field?: string | null): string {
  const trimmedField = field?.trim();
  if (!trimmedField) return degree;
  if (degree.toLowerCase().includes(trimmedField.toLowerCase())) return degree;
  return `${degree} in ${trimmedField}`;
}

export const ResumeBulletSchema = z.object({
  // The id of a real profile bullet. The rendered text is ALWAYS that
  // profile bullet's own text, exactly (lib/resume-structure.ts); nothing is
  // shortened, rewritten or truncated.
  sourceBulletId: z.string(),
  text: z.string(),
  // Rank by relevance to the job: 1 = most relevant. Within a role, bullets
  // render in this order.
  priority: z.number().int().min(0),
  // From the profile's bulletTags: groups a role under CONSULTING
  // ENGAGEMENTS / AI BUILDS when the sub-label rule applies.
  category: z.enum(["consulting_engagement", "ai_build"]).nullable().optional(),
  // Set by the system: the bullet is part of its role's floor and is never
  // removed to make the resume fit.
  floor: z.boolean().nullable().optional(),
  // Set by the system: relevance score used to order and trim.
  score: z.number().nullable().optional(),
});

// The model RANKS: one entry per available bullet id with a 0-100 relevance.
export const BulletRankingEntrySchema = z.object({
  sourceBulletId: z.string(),
  relevance: z.number(),
});

// Ranked profile bullets not on the page, kept so export can add the next
// most relevant whole bullet when page two is under half full.
export const ReserveBulletSchema = z.object({
  sourceBulletId: z.string(),
  company: z.string(),
  text: z.string(),
  category: z.enum(["consulting_engagement", "ai_build"]).nullable().optional(),
  score: z.number(),
});

export const ResumeExperienceEntrySchema = z.object({
  company: z.string(),
  role: z.string(),
  tenure: z.string(),
  location: z.string().nullable().optional(),
  bullets: z.array(ResumeBulletSchema),
  // The role's sub-label switch, copied from the profile at assembly.
  subLabels: z.boolean().nullable().optional(),
});

export const ResumeEducationEntrySchema = z.object({
  institution: z.string(),
  degree: z.string(),
  field: z.string().nullable().optional(),
  years: z.string(),
  gpa: z.string().nullable().optional(),
  achievements: z.array(z.string()).nullable().optional(),
});

export const ResumeSkillGroupSchema = z.object({
  category: z.string(),
  items: z.array(z.string()),
});

/** An independent build (profile.projects). Text is the profile's own name and description. */
export const ResumeProjectSchema = z.object({
  sourceBulletId: z.string(),
  name: z.string(),
  description: z.string(),
  repoUrl: z.string().nullable().optional(),
  score: z.number().nullable().optional(),
});

export const ResumeSectorSchema = z.object({
  sector: z.string(),
  items: z.array(z.string()),
});

export const ResumeCertificationSchema = z.object({
  name: z.string(),
  issuer: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
});

export const ResumePublicationSchema = z.object({
  title: z.string(),
  publication: z.string(),
  year: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
});

export const ResumeLinkSchema = z.object({
  label: z.string(),
  url: z.string(),
  // The portfolio link: first, bold, shown with its address.
  emphasis: z.boolean().nullable().optional(),
});

// The six sections, in the one order every resume uses. Headings live in
// lib/resume-structure.ts.
export const RESUME_SECTION_KEYS = ["summary", "experience", "builds", "sectors", "skills", "education"] as const;
export const ResumeSectionKeySchema = z.enum(RESUME_SECTION_KEYS);
export type ResumeSectionKey = z.infer<typeof ResumeSectionKeySchema>;

// Fields from earlier layouts (sectionOrder, sectionSequence, keyWins,
// keyWinIds, leadership, scope) are no longer part of the schema; zod drops
// them when an old saved draft is parsed, and nothing reads them.
export const ResumeContentSchema = z.object({
  name: z.string(),
  // location | phone | email
  contactLine: z.string(),
  // Which section order and headings (lib/resume-structure.ts). Absent: the standard one.
  layout: z.enum(["standard", "early", "portfolio"]).nullable().optional(),
  links: z.array(ResumeLinkSchema).nullable().optional(),
  summary: z.string(),
  targetPriorities: z.array(z.string()).nullable().optional(),
  subFocus: z.string().nullable().optional(),
  experience: z.array(ResumeExperienceEntrySchema),
  projects: z.array(ResumeProjectSchema).nullable().optional(),
  sectors: z.array(ResumeSectorSchema).nullable().optional(),
  skills: z.array(ResumeSkillGroupSchema),
  certifications: z.array(ResumeCertificationSchema).nullable().optional(),
  education: z.array(ResumeEducationEntrySchema),
  publications: z.array(ResumePublicationSchema).nullable().optional(),
  bulletRanking: z.array(BulletRankingEntrySchema).nullable().optional(),
  reserve: z.array(ReserveBulletSchema).nullable().optional(),
  // Bullets the person unchecked in the resume builder: never put back by
  // the system (a floor is met with another bullet instead).
  excludedBulletIds: z.array(z.string()).nullable().optional(),
  // Roles left off because they had no bullets to show (never rendered with an empty role line).
  rolesNotRendered: z.array(z.object({ company: z.string(), role: z.string(), reason: z.string() })).nullable().optional(),
  skillEvidence: z.array(z.object({ skill: z.string(), sourceBulletId: z.string().nullable() })).nullable().optional(),
  requirementCoverage: z.array(z.object({
    requirement: z.string(),
    sourceBulletId: z.string().nullable().optional(),
  })).nullable().optional(),
});

/**
 * What the model returns for a resume: rankings and orderings, plus the
 * profile paragraph. No layout, no bullet text.
 */
export const ResumeModelOutputSchema = z.object({
  summary: z.string(),
  subFocus: z.string().nullable().optional(),
  bulletRanking: z.array(BulletRankingEntrySchema).default([]),
  requirementCoverage: z.array(z.object({
    requirement: z.string(),
    sourceBulletId: z.string().nullable().optional(),
  })).nullable().optional(),
  // Independent builds, most relevant first, by id from the BUILDS list.
  buildOrder: z.array(z.string()).nullable().optional(),
  // Sector names, most relevant first.
  sectorOrder: z.array(z.string()).nullable().optional(),
  // Skill categories, most relevant first, each with its items most relevant first.
  skillOrder: z.array(z.object({ category: z.string(), items: z.array(z.string()).default([]) })).nullable().optional(),
});
export type ResumeModelOutput = z.infer<typeof ResumeModelOutputSchema>;

export type ResumeBullet = z.infer<typeof ResumeBulletSchema>;
export type ResumeExperienceEntry = z.infer<typeof ResumeExperienceEntrySchema>;
export type ResumeEducationEntry = z.infer<typeof ResumeEducationEntrySchema>;
export type ResumeSkillGroup = z.infer<typeof ResumeSkillGroupSchema>;
export type ResumeProject = z.infer<typeof ResumeProjectSchema>;
export type ResumeSector = z.infer<typeof ResumeSectorSchema>;
export type ResumeCertification = z.infer<typeof ResumeCertificationSchema>;
export type ResumePublication = z.infer<typeof ResumePublicationSchema>;
export type ResumeContent = z.infer<typeof ResumeContentSchema>;
export type BulletRankingEntry = z.infer<typeof BulletRankingEntrySchema>;
export type ReserveBullet = z.infer<typeof ReserveBulletSchema>;
export type ResumeLink = z.infer<typeof ResumeLinkSchema>;

/**
 * Strips em/en dashes, smart quotes and fancy bullets from the fields a
 * person or the model may have typed: the profile paragraph, the header and
 * the labels. Bullet and build text is left exactly as the profile has it
 * (the profile import already normalises it), so a rendered bullet always
 * equals its profile bullet.
 */
export function normalizeResumeContent(content: ResumeContent): ResumeContent {
  const clean = (s: string) => normalizeTextForATS(s);
  return {
    ...content,
    name: clean(content.name),
    contactLine: clean(content.contactLine),
    summary: clean(content.summary),
    links: content.links?.map(l => ({ ...l, label: clean(l.label), url: l.url.trim() })),
    targetPriorities: content.targetPriorities?.map(clean),
    subFocus: content.subFocus ? clean(content.subFocus) : content.subFocus,
  };
}

/**
 * The render order: always the same six sections, whatever the content,
 * the archetype or anything stamped on a saved draft. A section with no data
 * is left out by the renderer (lib/resume-structure.ts sectionsToRender).
 */
export function resolveSectionSequence(_content?: unknown, _archetype?: unknown): ResumeSectionKey[] {
  return [...RESUME_SECTION_KEYS];
}
