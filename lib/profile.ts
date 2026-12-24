export type ExperienceEntry = {
  id: string;
  company: string;
  role: string;
  tenure: string;
  location: string;
  current: boolean;
  bullets: string; // newline-separated, free-form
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
};

export type Publication = {
  id: string;
  title: string;
  publication: string;
  year: string;
  url?: string;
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
  experience: ExperienceEntry[];
  education: EducationEntry[];
  skills: Record<string, string>;
  projects: ProjectEntry[];
  publications: Publication[];
  certifications: Certification[];
  voiceNotes: string;
  createdAt: string;
  updatedAt: string;
};

const PROFILE_KEY = "careeros_profile";

export function getProfile(): Profile | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(PROFILE_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export function saveProfile(profile: Profile) {
  if (typeof window === "undefined") return;
  localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...profile, updatedAt: new Date().toISOString() }));
  window.dispatchEvent(new Event("careeros-profile-change"));
}

export function hasProfile(): boolean {
  if (typeof window === "undefined") return false;
  return !!localStorage.getItem(PROFILE_KEY);
}

/** An empty profile. Nobody's own details belong in this file: it is sent to every visitor. */
export function blankProfile(): Profile {
  const now = new Date().toISOString();
  return {
    name: "", headline: "", email: "", phone: "", location: "", locationsOpenTo: "",
    linkedin: "", github: "", portfolio: "", yearsOfExperience: "", roleType: undefined,
    experience: [], education: [], skills: {}, projects: [], publications: [], certifications: [],
    voiceNotes: "", createdAt: now, updatedAt: now,
  };
}

/** Saves the profile as a file on this computer, to load again in another browser. */
export function downloadProfile(profile: Profile) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "my-career-profile.json";
  a.click();
  URL.revokeObjectURL(url);
}

/** Reads a saved profile file. Says so in plain words when the file is something else. */
export function readProfile(text: string): Profile {
  const wrong = new Error("This is not a saved profile. Choose the file called my-career-profile.json.");
  let p: any;
  try { p = JSON.parse(text); } catch { throw wrong; }
  if (!p || typeof p !== "object" || typeof p.name !== "string") throw wrong;
  const blank: any = blankProfile(), clean: any = {};
  for (const key of [...Object.keys(blank), "secondaryEmail"]) {
    const kind = key === "roleType" || key === "secondaryEmail" ? "" : blank[key];
    const fits = Array.isArray(kind)
      ? Array.isArray(p[key]) && p[key].every((x: any) => x && typeof x === "object")
      : p[key] !== null && !Array.isArray(p[key]) && typeof p[key] === typeof kind;
    clean[key] = fits ? p[key] : blank[key];
  }
  for (const k of Object.keys(clean.skills)) if (typeof clean.skills[k] !== "string") delete clean.skills[k];
  return clean as Profile;
}
