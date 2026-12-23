// CONFIDENTIALITY AND NAMING GATE — implements Part 1 of
// docs/MASTER-PROFILE-SPEC.md. Not a style preference: it protects client
// confidentiality and internal IP. Any generated artifact containing a
// forbidden term is a FAILED BUILD, not a warning.
//
// Rules live in config/profile-rules.json, not in this file, so the
// operator can extend forbidden terms / employer locations / banned
// phrases without a code change (see the spec's Appendix). This module
// only loads and applies them.
//
// Two separate operations, deliberately kept apart:
//   1. applyConfidentialitySubstitutions — MUTATES text, replacing a
//      forbidden term with its mandated substitute where one exists (e.g.
//      "nuclear utility" -> "green energy entity"). Run this BEFORE the
//      gate, as early in the pipeline as practical.
//   2. runConfidentialityGate — a pure CHECK, never mutates. Fails the
//      build if any forbidden term (substitutable or block-only) is still
//      present, or if a never-cite fact appears at all. This is what
//      actually blocks export — substitution alone is not trusted, in
//      case a term slips through in a form the substitution didn't catch.

import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ResumeContent } from "./resume-schema";
import type { Profile } from "./profile";
import { buildResumePlan, planNodeText } from "./resume-structure";
import { ruleEmployerName } from "./employer-alias";
import { listProfileBullets } from "./profile-bullets";
import { escapeRegExp, rulePattern, ruleApplies, termLabel as sharedTermLabel, repairEmDashes } from "./confidentiality-rules";

export type ForbiddenTermRule = {
  // The term as reported in a gate failure. Matched literally and
  // case-insensitively unless `pattern` is set.
  match: string;
  // Optional regex source (case-insensitive) for terms with spelling
  // variants, e.g. "\\bhaus[\\s-]*nous\\b" for "Haus Nous" / "Haus-Nous" /
  // "HausNous". Used by both substitution and the gate.
  pattern?: string;
  // null = block-only, no auto-fix exists (e.g. omit capacity entirely).
  replace: string | null;
  severity: "block";
  // When set, this rule only applies within that scope (e.g. an
  // archetype name like "consulting") — see resolveArchetypeScope below.
  // Unscoped rules (no `scope` key) always apply.
  scope?: string;
};

export type ProfileRulesConfig = {
  forbiddenTerms: ForbiddenTermRule[];
  neverCite: string[];
  employerLocations: Record<string, string>;
  bannedPhrases: string[];
  // Phase 2 fields — loaded from the same file, not consumed here.
  toolPlacement?: Record<string, string>;
};

const CONFIG_PATH = join(process.cwd(), "config", "profile-rules.json");

let cachedConfig: ProfileRulesConfig | null = null;

/**
 * Loads config/profile-rules.json. Cached after the first read — this file
 * changes only when an operator edits it and redeploys, never at runtime.
 * Every function below also accepts an explicit config override so tests
 * never need to touch the real file on disk.
 */
export function loadProfileRulesConfig(): ProfileRulesConfig {
  if (cachedConfig) return cachedConfig;
  const raw = readFileSync(CONFIG_PATH, "utf-8");
  cachedConfig = JSON.parse(raw) as ProfileRulesConfig;
  return cachedConfig;
}

/** Test-only escape hatch — forces the next loadProfileRulesConfig() call to re-read the file. */
export function _resetProfileRulesConfigCache(): void {
  cachedConfig = null;
}

/**
 * Replaces every forbidden term that HAS a mandated substitute (rule.replace
 * !== null) with that substitute, case-insensitively. Block-only rules
 * (replace === null) are left untouched here — there is nothing to
 * substitute them WITH; they exist purely to fail runConfidentialityGate
 * below. Scoped rules (e.g. the consulting-only "knowledge graph-linked"
 * naming gate) only apply when `archetype` matches the rule's scope.
 */
export function applyConfidentialitySubstitutions(
  text: string,
  config: ProfileRulesConfig = loadProfileRulesConfig(),
  archetype?: string,
): string {
  let result = text;
  for (const rule of config.forbiddenTerms) {
    if (rule.replace === null) continue;
    if (!ruleApplies(rule, archetype)) continue;
    result = result.replace(rulePattern(rule, "gi"), rule.replace);
  }
  return result;
}

/**
 * Applies the substitutions to the ONE model-authored field, the profile
 * paragraph. Every other field (bullets, builds, sectors, skills, education)
 * is the profile's own text and is never changed: the confidentiality gate
 * only CHECKS it, and a bullet that would fail is never selected
 * (lib/resume-structure.ts isTextAllowed).
 */
export function applyConfidentialitySubstitutionsToResumeContent(
  content: ResumeContent,
  config: ProfileRulesConfig = loadProfileRulesConfig(),
  archetype?: string,
): ResumeContent {
  return { ...content, summary: applyConfidentialitySubstitutions(content.summary, config, archetype) };
}

export type ConfidentialityGateResult = {
  ok: boolean;
  // Hard-blocking violations: any forbidden term still present (whether or
  // not it had a substitute — substitution should have removed it; if it's
  // still here, something slipped through) plus any never-cite fact.
  blockedTerms: string[];
  // Soft, tone-only hits — never blocks a build (see Part 7 of the spec;
  // these are style guidance, not confidentiality/IP protection).
  warnings: string[];
};

/**
 * The actual HARD gate. Pure — never mutates `text`. Scans for:
 *   - any forbiddenTerms match still present (case-insensitive), honoring
 *     the same scope rule as applyConfidentialitySubstitutions
 *   - any neverCite phrase, verbatim, present at all (these have no
 *     substitute by design — they must never be cited, full stop)
 * and separately collects bannedPhrases as non-blocking warnings.
 *
 * Run this on BOTH the final DOCX text and the extracted PDF text — see
 * app/api/resume/export/route.ts. A build with any blocked term fails,
 * naming every offending term found (not just the first).
 */
export function runConfidentialityGate(
  text: string,
  config: ProfileRulesConfig = loadProfileRulesConfig(),
  archetype?: string,
): ConfidentialityGateResult {
  const blockedTerms: string[] = [];

  for (const rule of config.forbiddenTerms) {
    if (!ruleApplies(rule, archetype)) continue;
    if (rulePattern(rule, "i").test(text)) blockedTerms.push(rule.match);
  }

  for (const fact of config.neverCite) {
    const pattern = new RegExp(escapeRegExp(fact), "i");
    if (pattern.test(text)) blockedTerms.push(fact);
  }

  const warnings: string[] = [];
  for (const phrase of config.bannedPhrases) {
    const pattern = new RegExp(escapeRegExp(phrase), "i");
    if (pattern.test(text)) warnings.push(phrase);
  }

  return { ok: blockedTerms.length === 0, blockedTerms, warnings };
}

export function confidentialityGateFailureMessage(result: ConfidentialityGateResult): string {
  return `CONFIDENTIALITY GATE FAILED — build rejected. Forbidden term(s) found: ${result.blockedTerms.join(", ")}`;
}

// Employer-location enforcement — the most frequently violated fact
// (spec Part 2). Overrides whatever the profile/generated content says,
// unconditionally, for any employer in config.employerLocations.

/**
 * Normalizes a company name for matching against config.employerLocations
 * keys — case-insensitive, "&"/"and" treated the same, punctuation and
 * extra whitespace ignored. "Global Strategy Consultancy" and "Global Strategy Consultancy and Company" (and
 * "CONSULTANCY AND COMPANY") all match the same canonical entry.
 */
function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildNormalizedLocationMap(employerLocations: Record<string, string>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [company, location] of Object.entries(employerLocations)) {
    map.set(normalizeCompanyName(company), location);
  }
  return map;
}

/**
 * Overrides an experience entry's location with the canonical value from
 * config.employerLocations, when its company matches a known employer —
 * regardless of what the profile or generated content says. An employer
 * not in the config is left untouched (this is a hard-coded correction
 * list, not a validator).
 */
export function enforceEmployerLocations<T extends { company: string; location?: string | null; tenure?: string | null; current?: boolean }>(
  entries: T[],
  config: ProfileRulesConfig = loadProfileRulesConfig(),
): T[] {
  const locationMap = buildNormalizedLocationMap(config.employerLocations);
  return entries.map(e => {
    const canonical = locationMap.get(normalizeCompanyName(e.company)) ?? locationMap.get(normalizeCompanyName(ruleEmployerName(e.company, entries)));
    return canonical ? { ...e, location: canonical } : e;
  });
}

// EM-DASH REPAIR SWEEP — spec Part 10 step 2. Detection alone is not
// enough: this actually rewrites the .docx's packed XML so an em dash
// introduced anywhere (including by autocorrect during editing) never
// reaches the PDF at all. A .docx is a zip archive; word/document.xml is
// the document body.

const EM_DASH = "—";

/**
 * Opens the .docx zip, replaces every em dash in word/document.xml with
 * ", ", and rewrites the zip. Returns a NEW buffer — does not mutate the
 * input. A .docx with no em dashes at all round-trips unchanged (byte-for-
 * byte content-wise; the zip is still rebuilt, which is fine since it's
 * about to be converted to PDF regardless).
 */
export async function repairEmDashesInDocx(docxBuffer: Buffer): Promise<Buffer> {
  // require(), not a static import — same convention as pdf-parse
  // elsewhere in this codebase (lib/server/resume-pdf-pipeline.ts):
  // keeps a zip/XML dependency out of the client bundle.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const JSZip = require("jszip");
  const zip = await JSZip.loadAsync(docxBuffer);
  const documentXmlPath = "word/document.xml";
  const file = zip.file(documentXmlPath);
  if (!file) return docxBuffer; // not a well-formed docx — nothing to repair, caller's later steps will fail loudly instead

  const xml = await file.async("string");
  if (!xml.includes(EM_DASH)) return docxBuffer; // nothing to do — avoid an unnecessary re-zip

  const repaired = xml.split(EM_DASH).join(", ");
  zip.file(documentXmlPath, repaired);
  return zip.generateAsync({ type: "nodebuffer" });
}

/** Reads word/document.xml's raw text out of a .docx buffer — used to run the confidentiality gate on the pre-conversion document, not just the post-conversion PDF. */
export async function extractDocxText(docxBuffer: Buffer): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const JSZip = require("jszip");
  const zip = await JSZip.loadAsync(docxBuffer);
  const file = zip.file("word/document.xml");
  if (!file) return "";
  const xml = await file.async("string");
  // Strip XML tags to get plain readable text — good enough for a
  // substring/regex scan; this is not used for anything display-facing.
  return xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/** Every string that reaches the rendered resume, in render order (the same plan every renderer draws). */
export function renderedResumeText(c: ResumeContent): string {
  return [...buildResumePlan(c).map(planNodeText), ...(c.links ?? []).map(l => l.url)].filter(Boolean).join("\n");
}

// ─── Naming every hit (never a silent BLOCKED) ─────────────────────────────

/** A term as a person reads it (lib/confidentiality-rules.ts). */
export const termLabel = sharedTermLabel;

export type ConfidentialityHit = {
  /** The rule's term, as configured. */
  term: string;
  /** The term as shown to a person. */
  label: string;
  /** Where it is, e.g. `bullet e_abc (Global Strategy Consultancy and Company)` or `education line`. */
  where: string;
  /** The text it was found in (trimmed for display). */
  text: string;
  /** The mandated substitute, or null when the rule is block-only (the item must be removed or reworded). */
  substitute: string | null;
};

/** Every rule a piece of text breaks, with its substitute. */
export const textHitsAll = (...a: Parameters<typeof textHits>) => textHits(...a);
export function textHits(text: string, where: string, config: ProfileRulesConfig = loadProfileRulesConfig(), archetype?: string): ConfidentialityHit[] {
  const hits: ConfidentialityHit[] = [];
  const shown = text.length > 140 ? `${text.slice(0, 137)}...` : text;
  for (const rule of config.forbiddenTerms) {
    if (!ruleApplies(rule, archetype)) continue;
    if (rulePattern(rule, "i").test(text)) hits.push({ term: rule.match, label: termLabel(rule.match), where, text: shown, substitute: rule.replace });
  }
  for (const fact of config.neverCite) {
    if (new RegExp(escapeRegExp(fact), "i").test(text)) hits.push({ term: fact, label: termLabel(fact), where, text: shown, substitute: null });
  }
  return hits;
}

/** The export's own em-dash repair, applied to text: what the reader actually receives. */
export function repairEmDashesInText(text: string): string {
  return text.split(EM_DASH).join(", ");
}

/**
 * Every rendered item of the resume that breaks a rule, named. The em dash is
 * repaired by the export before its gate runs (repairEmDashesInDocx), so here
 * it is reported separately (`emDashRepairs`) and only the remaining hits
 * block, exactly as the export decides.
 */
export function resumeConfidentialityHits(content: ResumeContent, archetype?: string, config: ProfileRulesConfig = loadProfileRulesConfig()): { blocking: ConfidentialityHit[]; emDashRepairs: ConfidentialityHit[] } {
  const blocking: ConfidentialityHit[] = [];
  const emDashRepairs: ConfidentialityHit[] = [];
  const items: [string, string][] = [];
  for (const n of buildResumePlan(content)) {
    const text = planNodeText(n);
    if (!text) continue;
    const where = n.kind === "bullet" ? (n.boldPrefix ? `build "${n.boldPrefix.replace(/:$/, "")}"` : `bullet ${n.sourceBulletId ?? ""}`.trim())
      : n.kind === "roleLine" ? `role line "${n.left}"`
      : n.kind === "line" ? (n.label ? `line "${n.label}"` : "education or publication line")
      : n.kind === "paragraph" ? "profile paragraph"
      : n.kind;
    items.push([text, where]);
  }
  for (const l of content.links ?? []) items.push([l.url, `link "${l.label}"`]);
  for (const [text, where] of items) {
    for (const h of textHits(text, where, config, archetype)) (h.term === EM_DASH ? emDashRepairs : blocking).push(h);
    // A term that only appears once the em dash is repaired still blocks, as it would at export.
    if (text.includes(EM_DASH)) {
      for (const h of textHits(repairEmDashesInText(text), where, config, archetype)) {
        if (h.term !== EM_DASH && !blocking.some(b => b.term === h.term && b.where === h.where)) blocking.push(h);
      }
    }
  }
  return { blocking, emDashRepairs };
}

/** The one-line status: "ok", or BLOCKED naming every term and the item it is in. Never BLOCKED without both. */
export function describeConfidentialityStatus(blocking: ConfidentialityHit[]): string {
  if (!blocking.length) return "ok";
  return `BLOCKED: ${blocking.map(h => `${h.label} in ${h.where}`).join("; ")}`;
}

export type ConfidentialityExclusion = ConfidentialityHit & { id: string | null; kind: "bullet" | "build" | "sector" | "skill" | "certification" };

/**
 * Every profile item that resume assembly leaves out because it breaks a rule
 * (lib/resume-structure.ts isTextAllowed): never silent. Each comes with its
 * term and the mandated substitute, so the person can fix the profile.
 */
export function confidentialityExclusions(profile: Profile, archetype?: string, config: ProfileRulesConfig = loadProfileRulesConfig()): ConfidentialityExclusion[] {
  // Only confidential terms exclude: the em dash is punctuation, repaired in every rendered item.
  const textHits = (text: string, where: string, cfg: ProfileRulesConfig, arch?: string) => textHitsAll(text, where, cfg, arch).filter(h => h.term !== EM_DASH);
  const out: ConfidentialityExclusion[] = [];
  for (const b of listProfileBullets(profile)) {
    const kind = b.sourceType === "experience" ? "bullet" : "build";
    const text = kind === "build" ? `${b.sourceId}: ${b.text}` : b.text;
    for (const h of textHits(text, kind === "bullet" ? `bullet ${b.id} (${b.sourceId})` : `build "${b.sourceId}"`, config, archetype)) out.push({ ...h, id: b.id, kind });
  }
  for (const s of profile.sectorExperience ?? []) {
    for (const h of textHits(`${s.sector}: ${s.items}`, `sector "${s.sector}"`, config, archetype)) out.push({ ...h, id: s.id, kind: "sector" });
  }
  for (const [category, raw] of Object.entries(profile.skills ?? {})) {
    for (const item of raw.split(/[,;\n]/).map(x => x.trim()).filter(Boolean)) {
      for (const h of textHits(item, `skill "${item}" (${category})`, config, archetype)) out.push({ ...h, id: null, kind: "skill" });
    }
  }
  for (const c of profile.certifications ?? []) {
    for (const h of textHits(c.name ?? "", `certification "${c.name}"`, config, archetype)) out.push({ ...h, id: c.id, kind: "certification" });
  }
  return out;
}

/**
 * Whether a profile item may appear on a resume: only a confidential term
 * excludes it. Punctuation never does (an em dash is repaired to ", " in
 * every rendered item), so the check runs on the repaired text.
 */
export function resumeTextAllowed(text: string, archetype?: string): boolean {
  return runConfidentialityGate(repairEmDashes(text), undefined, archetype).ok;
}

/** Profile items with an em dash: rendered with ", " in its place (never left out), listed so the profile can be fixed. */
export function emDashItems(profile: Profile): ConfidentialityHit[] {
  const out: ConfidentialityHit[] = [];
  const add = (text: string | undefined, where: string) => {
    if (text && text.includes(EM_DASH)) out.push({ term: EM_DASH, label: termLabel(EM_DASH), where, text: text.length > 140 ? `${text.slice(0, 137)}...` : text, substitute: ", " });
  };
  for (const b of listProfileBullets(profile)) add(b.sourceType === "experience" ? b.text : `${b.sourceId}: ${b.text}`, b.sourceType === "experience" ? `bullet ${b.id} (${b.sourceId})` : `build "${b.sourceId}"`);
  for (const e of profile.experience) { add(e.role, `title (${e.company})`); add(e.tenure, `dates (${e.company})`); }
  for (const s of profile.sectorExperience ?? []) add(`${s.sector}: ${s.items}`, `sector "${s.sector}"`);
  for (const [category, raw] of Object.entries(profile.skills ?? {})) add(raw, `skills (${category})`);
  for (const ed of profile.education ?? []) { add(ed.degree, `degree (${ed.institution})`); for (const a of (ed.achievements ?? "").split("\n")) add(a.trim(), `education line (${ed.institution})`); }
  for (const p of profile.publications ?? []) add(p.title, `publication "${p.title.slice(0, 50)}"`);
  for (const c of profile.certifications ?? []) add(c.name, `certification "${c.name}"`);
  return out;
}
