import { describe, it, expect } from "vitest";
import type { Profile } from "../profile";
import type { Application } from "../store";
import {
  detectResumeArchetype, detectResumeArchetypeDetailed, RESUME_SPECS, RESUME_MAX_PAGES, RESUME_ARCHETYPE_LABELS, ResumeArchetype,
  isMbbConsulting, parseYearsOfExperience, resolveMaxPages,
  resolveTargetArchetypeKey, resolveConfiguredYearsOfExperience, resolveConfiguredMaxPages, resolveYearsClaim, LEGACY_YEARS_DEFAULT,
} from "../resume-archetype";

function baseProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    name: "Jordan Lee",
    headline: "",
    email: "jordan@example.com",
    phone: "",
    location: "",
    locationsOpenTo: "",
    yearsOfExperience: "5",
    experience: [],
    education: [],
    skills: {},
    projects: [],
    publications: [],
    certifications: [],
    voiceNotes: "",
    createdAt: "2025-01-01T00:00:00.000Z",
    updatedAt: "2025-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function baseApp(overrides: Partial<Application> = {}): Application {
  return {
    id: "a1",
    slug: "test-app",
    company: "Acme",
    role: "Analyst",
    location: "Remote",
    remote: true,
    status: "sourced",
    score: 0,
    bucket: "",
    sector: "",
    seniority: "mid",
    sourceUrl: "",
    capturedAt: "2025-01-01",
    jdRaw: "",
    jdParsed: { keyRequirements: [] },
    nextAction: "",
    contacts: [],
    interviews: [],
    reminders: [],
    resumeVersions: [],
    notes: "",
    emailEvents: [],
    createdAt: "2025-01-01T00:00:00.000Z",
    updatedAt: "2025-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("RESUME_SPECS: emphasis only, never layout (Part B / C2)", () => {
  it("has a spec for every archetype with all fields populated", () => {
    for (const key of Object.keys(RESUME_ARCHETYPE_LABELS) as ResumeArchetype[]) {
      const spec = RESUME_SPECS[key];
      expect(spec, key).toBeDefined();
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.emphasize.length, `${key} emphasize`).toBeGreaterThan(20);
      expect(spec.whatScreenersWant.length, `${key} missing whatScreenersWant`).toBeGreaterThan(20);
      expect(spec.quantifiedImpactMeaning.length, `${key} missing quantifiedImpactMeaning`).toBeGreaterThan(20);
      expect(spec.languageConventions.length, `${key} missing languageConventions`).toBeGreaterThan(20);
    }
  });

  it("no spec carries layout: no section sequence, no page count, no section or heading instructions", () => {
    for (const key of Object.keys(RESUME_SPECS) as ResumeArchetype[]) {
      const spec = RESUME_SPECS[key] as Record<string, unknown>;
      expect(spec.sectionSequence, key).toBeUndefined();
      expect(spec.maxPages, key).toBeUndefined();
      const text = `${spec.emphasize} ${spec.omit}`;
      expect(text, key).not.toMatch(/\b(section|heading|page|one-page|two-page|order the|place .* (first|last)|Key Projects|Key Wins)\b/i);
    }
  });
});


describe("detectResumeArchetype", () => {
  it("an explicit override always wins", () => {
    const profile = baseProfile({ roleType: "product" });
    const app = baseApp({ role: "Venture Capital Associate", company: "Acme Ventures" });
    expect(detectResumeArchetype(profile, app, "finance_ib")).toBe("finance_ib");
  });

  it("detects VC/investing from role + company keywords", () => {
    const profile = baseProfile();
    const app = baseApp({ role: "Venture Capital Associate", company: "Acme Ventures" });
    expect(detectResumeArchetype(profile, app)).toBe("vc_investing");
  });

  it("detects investment banking from role keywords", () => {
    const profile = baseProfile();
    const app = baseApp({ role: "Investment Banking Analyst", company: "Big Bank" });
    expect(detectResumeArchetype(profile, app)).toBe("finance_ib");
  });

  it("detects consulting from company name", () => {
    const profile = baseProfile();
    const app = baseApp({ role: "Associate", company: "McKinsey & Company" });
    expect(detectResumeArchetype(profile, app)).toBe("consulting");
  });

  it("detects consulting from the gerund form 'strategy consulting' in a JD requirement", () => {
    const profile = baseProfile();
    const app = baseApp({
      role: "Manager", company: "Accenture",
      jdParsed: { keyRequirements: ["Experience in strategy consulting for Fortune 500 clients"] },
    });
    expect(detectResumeArchetype(profile, app)).toBe("consulting");
  });

  it("detects consulting from the gerund form 'management consulting' in a JD requirement", () => {
    const profile = baseProfile();
    const app = baseApp({
      role: "Senior Manager", company: "Accenture",
      jdParsed: { keyRequirements: ["Background in management consulting or corporate strategy"] },
    });
    expect(detectResumeArchetype(profile, app)).toBe("consulting");
  });

  it("detects consulting from the agent noun 'management consultant' (and plural) in the role title", () => {
    const profile = baseProfile();
    expect(detectResumeArchetype(profile, baseApp({ role: "Senior Management Consultant", company: "Accenture" }))).toBe("consulting");
    expect(detectResumeArchetype(profile, baseApp({ role: "Manager", company: "Acme", jdParsed: { keyRequirements: ["Ex-strategy consultants preferred"] } }))).toBe("consulting");
  });

  it("detects consulting from 'consulting services' in a JD requirement", () => {
    const profile = baseProfile();
    const app = baseApp({
      role: "Manager", company: "Deloitte",
      jdParsed: { keyRequirements: ["Delivers consulting services to enterprise clients"] },
    });
    expect(detectResumeArchetype(profile, app)).toBe("consulting");
  });

  it("detects product management from role title", () => {
    const profile = baseProfile();
    const app = baseApp({ role: "Senior Product Manager", company: "Acme" });
    expect(detectResumeArchetype(profile, app)).toBe("product");
  });

  it("detects AI/ML/engineering from role title", () => {
    const profile = baseProfile();
    const app = baseApp({ role: "Machine Learning Engineer", company: "Acme AI" });
    expect(detectResumeArchetype(profile, app)).toBe("ai_ml_engineering");
  });

  it("a job with no keyword match that no career track fits is off-track: general, whatever the profile's own specialism", () => {
    const profile = baseProfile({ roleType: "strategy-consulting" });
    const app = baseApp({ role: "Generalist Role", company: "Some Company" });
    const d = detectResumeArchetypeDetailed(profile, app);
    expect(d.archetype).toBe("general");
    expect(d.basis).toBe("off_track");
    expect(d.note).toMatch(/off-track/);
  });

  it("falls back to general when nothing matches", () => {
    const profile = baseProfile({ roleType: "creative" });
    const app = baseApp({ role: "Something Unrelated", company: "Some Company" });
    expect(detectResumeArchetype(profile, app)).toBe("general");
  });
});

describe("RESUME_MAX_PAGES", () => {
  it("is two for every mode", () => {
    expect(RESUME_MAX_PAGES).toBe(2);
  });
});

describe("isMbbConsulting", () => {
  it("detects McKinsey, Global Strategy Consultancy, and BCG by company name", () => {
    expect(isMbbConsulting(baseApp({ company: "McKinsey & Company" }))).toBe(true);
    expect(isMbbConsulting(baseApp({ company: "Global Strategy Consultancy" }))).toBe(true);
    expect(isMbbConsulting(baseApp({ company: "BCG" }))).toBe(true);
    expect(isMbbConsulting(baseApp({ company: "Boston Consulting Group" }))).toBe(true);
  });

  it("does not flag general/Big-4/MNC advisory consulting as MBB", () => {
    expect(isMbbConsulting(baseApp({ company: "Accenture", role: "Management Consultant" }))).toBe(false);
    expect(isMbbConsulting(baseApp({ company: "Deloitte", role: "Strategy Consultant" }))).toBe(false);
    expect(isMbbConsulting(baseApp({ company: "Acme Advisory" }))).toBe(false);
  });
});

describe("parseYearsOfExperience", () => {
  it("parses the digits out of free-text values (same convention as automation-service.ts elsewhere in this codebase)", () => {
    expect(parseYearsOfExperience(baseProfile({ yearsOfExperience: "7+" }))).toBe(7);
    expect(parseYearsOfExperience(baseProfile({ yearsOfExperience: "12" }))).toBe(12);
    expect(parseYearsOfExperience(baseProfile({ yearsOfExperience: "9 years" }))).toBe(9);
  });

  it("defaults to 0 when blank or unparseable", () => {
    expect(parseYearsOfExperience(baseProfile({ yearsOfExperience: "" }))).toBe(0);
    expect(parseYearsOfExperience(baseProfile({ yearsOfExperience: "several" }))).toBe(0);
  });
});

describe("resolveMaxPages: always two pages, A4, in every mode, MBB included (Part B)", () => {
  it("returns 2 whatever the archetype, firm or years of experience", () => {
    for (const years of ["", "3", "10", "15"]) {
      const profile = baseProfile({ yearsOfExperience: years });
      for (const archetype of ["consulting", "vc_investing", "product", "ai_ml_engineering", "finance_ib", "general"] as ResumeArchetype[]) {
        expect(resolveMaxPages(profile, baseApp({ company: "McKinsey & Company" }), archetype)).toBe(2);
        expect(resolveMaxPages(profile, baseApp({ company: "Acme" }), archetype)).toBe(2);
      }
    }
  });
});

describe("resolveTargetArchetypeKey — the spec's finer-grained target taxonomy", () => {
  it("maps MBB consulting to consulting_mbb and general consulting to consulting_senior", () => {
    expect(resolveTargetArchetypeKey(baseApp({ company: "Global Strategy Consultancy" }), "consulting")).toBe("consulting_mbb");
    expect(resolveTargetArchetypeKey(baseApp({ company: "Accenture" }), "consulting")).toBe("consulting_senior");
  });

  it("maps vc_investing directly", () => {
    expect(resolveTargetArchetypeKey(baseApp({}), "vc_investing")).toBe("vc_investing");
  });

  it("maps product/ai_ml_engineering to ai_product by default", () => {
    expect(resolveTargetArchetypeKey(baseApp({ role: "Product Manager" }), "product")).toBe("ai_product");
    expect(resolveTargetArchetypeKey(baseApp({ role: "ML Engineer" }), "ai_ml_engineering")).toBe("ai_product");
  });

  it("detects a startup/founder signal and prefers it over ai_product", () => {
    expect(resolveTargetArchetypeKey(baseApp({ role: "Founding Engineer at a startup" }), "product")).toBe("startup");
  });

  it("detects a chief-of-staff signal ahead of any other mapping", () => {
    expect(resolveTargetArchetypeKey(baseApp({ role: "Chief of Staff" }), "general")).toBe("chief_of_staff");
    expect(resolveTargetArchetypeKey(baseApp({ role: "Chief of Staff" }), "consulting")).toBe("chief_of_staff");
  });

  it("returns undefined for archetypes/situations the spec's taxonomy doesn't name", () => {
    expect(resolveTargetArchetypeKey(baseApp({ role: "Investment Banking Analyst" }), "finance_ib")).toBeUndefined();
    expect(resolveTargetArchetypeKey(baseApp({ role: "Something Unrelated" }), "general")).toBeUndefined();
  });
});

// The Part 3 table (docs/MASTER-PROFILE-SPEC.md), chosen by code from the
// job's career track and archetype, never by the model.
describe("resolveYearsClaim: the per-target years table", () => {
  const profile = baseProfile({ yearsOfExperience: "10+" });

  it("an AI deployment job gets 8 years", () => {
    const app = baseApp({ role: "AI Deployment Lead", jdParsed: { keyRequirements: ["deploy AI products into production"] } as Application["jdParsed"] });
    const archetype = detectResumeArchetype(profile, app);
    expect(["product", "ai_ml_engineering"]).toContain(archetype);
    const claim = resolveYearsClaim(profile, app, archetype);
    expect(claim).toMatchObject({ years: "8", source: "table", targetKey: "ai_product" });
    expect(claim.reason).toMatch(/AI or product role/);
  });

  it("a consulting job gets 10+ years", () => {
    for (const company of ["Accenture", "Global Strategy Consultancy"]) {
      const app = baseApp({ company, role: "Manager, Strategy Consulting" });
      expect(resolveYearsClaim(profile, app, "consulting")).toMatchObject({ years: "10+", source: "table" });
    }
    expect(resolveYearsClaim(profile, baseApp({ role: "Chief of Staff" }), "general").years).toBe("10+");
    expect(resolveYearsClaim(profile, baseApp({ role: "Venture Capital Associate" }), "vc_investing").years).toBe("10+");
    expect(resolveYearsClaim(profile, baseApp({ role: "Founding PM at a startup" }), "product").years).toBe("8");
  });

  it("a job stating 6-8 years gets that band", () => {
    for (const jdRaw of ["We want 6-8 years of experience in strategy.", "Requires 6 to 8 years in consulting.", "6\u20138 years preferred."]) {
      expect(resolveYearsClaim(profile, baseApp({ company: "Accenture", jdRaw }), "consulting")).toMatchObject({ years: "6-8", source: "jd_band" });
    }
    expect(resolveYearsClaim(profile, baseApp({ company: "Accenture", jdRaw: "6+ years required." }), "consulting").years).toBe("10+");
  });

  it("a manual override for the application wins over every row", () => {
    const app = baseApp({ role: "AI Product Manager", yearsOverride: "9", jdRaw: "6-8 years." });
    expect(resolveYearsClaim(profile, app, "product")).toMatchObject({ years: "9", source: "override" });
  });

  it("no row matches: the profile's own field, else the legacy 7+", () => {
    expect(resolveYearsClaim(profile, baseApp({ role: "IB Analyst" }), "finance_ib")).toMatchObject({ years: "10+", source: "profile" });
    expect(resolveYearsClaim(baseProfile({ yearsOfExperience: "" }), baseApp({ role: "IB Analyst" }), "finance_ib")).toMatchObject({ years: LEGACY_YEARS_DEFAULT, source: "legacy_default" });
    expect(LEGACY_YEARS_DEFAULT).toBe("7+");
    expect(resolveConfiguredYearsOfExperience(profile, baseApp({ role: "AI Product Manager" }), "product")).toBe("8");
  });
});

describe("resolveConfiguredMaxPages: two pages for everyone (the under-5-years one-page rule was removed)", () => {
  it("gives 2 pages for every archetype and every years value", () => {
    for (const years of ["", "3", "10"]) {
      for (const archetype of ["consulting", "vc_investing", "product", "ai_ml_engineering", "finance_ib", "general"] as ResumeArchetype[]) {
        expect(resolveConfiguredMaxPages(baseProfile({ yearsOfExperience: years }), baseApp({ company: "McKinsey & Company" }), archetype)).toBe(2);
      }
    }
  });
});
