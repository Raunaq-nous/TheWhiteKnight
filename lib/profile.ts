import type { CareerStage } from "./career-plan";
import { getCache, wt_saveProfile } from "./data-cache";
import { showToast } from "./toast";

// A bullet's experience sub-label category (lib/resume-sublabels.ts),
// stored in ExperienceEntry.bulletTags when the bullet is written (see
// lib/bullet-category.ts). Never guessed at render time: an untagged bullet
// is treated as a consulting engagement.
export type BulletCategory = "consulting_engagement" | "ai_build";

export type ExperienceEntry = {
  id: string;
  company: string;
  role: string;
  tenure: string;
  location: string;
  current: boolean;
  bullets: string; // newline-separated, free-form
  // Keeps the entry in the candidate's career history (profile, scoring,
  // other documents) while hiding it specifically from generated resumes —
  // e.g. a placeholder/empty stint the candidate never wants on a resume,
  // without deleting the underlying record. Optional; defaults to shown.
  excludeFromResume?: boolean;
  // Per-bullet category, keyed by the bullet's own exact text (same string
  // that appears verbatim in `bullets` above, and the same string
  // lib/profile-bullets.ts hashes into a stable id) — a bullet not present
  // here has no explicit tag and falls back to the renderer's heuristic.
  bulletTags?: Record<string, BulletCategory>;
  // "Split into Consulting engagements and AI builds" on the resume. Unset:
  // on for the current role, off for every other role.
  splitSubLabels?: boolean;
  // Exact texts of bullets that came from the master-profile import. Stored,
  // not inferred from text matching, so the marker survives merges between
  // entries and later edits to the spec's wording.
  importedBullets?: string[];
};

export type EducationEntry = {
  id: string;
  institution: string;
  degree: string;
  field: string;
  years: string;
  gpa?: string;
  achievements?: string;
};

export type ProjectEntry = {
  id: string;
  name: string;
  description: string;
  stack: string;
  outcomes: string;
  repoUrl?: string;
  // "side_build": the person's own build, shown in INDEPENDENT BUILDS.
  // "employer_tool": built inside an employer's work (already an experience
  // bullet there), never shown in INDEPENDENT BUILDS. Unset: proposed
  // automatically (lib/project-kind.ts) until confirmed.
  kind?: "side_build" | "employer_tool";
  employer?: string;
  kindConfirmed?: boolean;
};

export type Publication = {
  id: string;
  title: string;
  publication: string;
  year: string;
  url?: string;
};

/** One line of SECTOR EXPERIENCE on the resume: "Sector: items". */
export type SectorExperience = {
  id: string;
  sector: string;
  items: string; // comma-separated, like a skills line
};

export type Certification = {
  id: string;
  name: string;
  issuer: string;
  date: string;
  relevance?: string;
};

export type RoleType =
  | "strategy-consulting"
  | "ai-tech"
  | "product"
  | "engineering"
  | "design"
  | "marketing"
  | "sales"
  | "finance"
  | "operations"
  | "data"
  | "research"
  | "creative"
  | "other";

export const ROLE_TYPES: { id: RoleType; label: string; description: string }[] = [
  { id: "strategy-consulting", label: "Strategy / Consulting", description: "MBB, biz ops, chief of staff, GTM strategy" },
  { id: "ai-tech", label: "AI / ML / Tech", description: "AI engineer, ML, applied research, frontier tech" },
  { id: "product", label: "Product", description: "PM, product lead, growth product" },
  { id: "engineering", label: "Software Engineering", description: "Backend, frontend, fullstack, infra, mobile" },
  { id: "design", label: "Design", description: "Brand, UX, UI, visual, product design" },
  { id: "marketing", label: "Marketing", description: "Brand, growth, content, performance, lifecycle" },
  { id: "sales", label: "Sales / BD", description: "AE, BD, partnerships, customer success" },
  { id: "finance", label: "Finance", description: "FP&A, IB, PE/VC, corporate development" },
  { id: "operations", label: "Operations", description: "Ops manager, supply chain, expansion, COO" },
  { id: "data", label: "Data / Analytics", description: "Data analyst, data scientist, BI" },
  { id: "research", label: "Research", description: "Academic, industry research, R&D" },
  { id: "creative", label: "Creative / Content", description: "Writer, editor, video, creative direction" },
  { id: "other", label: "Other / Multidisciplinary", description: "Hybrid, founder, polymath" },
];

export type Profile = {
  name: string;
  headline: string;
  email: string;
  secondaryEmail?: string;
  phone: string;
  location: string;
  locationsOpenTo: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;
  yearsOfExperience: string;
  roleType?: RoleType;
  // Set for everyone except the app owner: this profile follows its own
  // career plan (lib/career-plan.ts), and none of the owner's rules apply.
  stage?: CareerStage;
  experience: ExperienceEntry[];
  education: EducationEntry[];
  skills: Record<string, string>;
  projects: ProjectEntry[];
  publications: Publication[];
  certifications: Certification[];
  // Sectors worked in, with the specific areas in each (resume SECTOR EXPERIENCE).
  sectorExperience?: SectorExperience[];
  voiceNotes: string;
  createdAt: string;
  updatedAt: string;
};

export function getProfile(): Profile | null {
  return getCache().profile;
}

// Returns true on success, false on failure (and surfaces a toast either way
// the caller doesn't have to). Callers that need to block navigation on
// failure (e.g. the profile editor) should await this and check the result.
export async function saveProfile(profile: Profile): Promise<boolean> {
  try {
    await wt_saveProfile(profile);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] saveProfile failed:", e);
    showToast(e?.message ?? "Failed to save profile", "error");
    return false;
  }
}

export function hasProfile(): boolean {
  return getCache().profile !== null;
}

// Real admin profile lives in private/admin-profile.json (gitignored).
// Phase 1 data layer seeds from that file on first run if present.
// New users start from this empty template.
export function getSeedProfile(): Profile {
  return {
    name: "",
    headline: "",
    email: "",
    secondaryEmail: "",
    phone: "",
    location: "",
    locationsOpenTo: "",
    linkedin: "",
    github: "",
    portfolio: "",
    yearsOfExperience: "",
    experience: [],
    education: [],
    skills: {},
    projects: [],
    publications: [],
    certifications: [],
    voiceNotes: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}
