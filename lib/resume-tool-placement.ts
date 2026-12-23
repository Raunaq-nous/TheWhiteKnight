// TOOL PLACEMENT AND SIDE-BUILD VISIBILITY — implements docs/MASTER-PROFILE-
// SPEC.md's "Tool placement" and "Side builds" rules (Part 8), driven by
// config/profile-rules.json's toolPlacement, not prose.
//
// One operation (side builds are no longer suppressed per target: every
// resume shows INDEPENDENT BUILDS, lib/resume-structure.ts):
//   runToolPlacementGate — a pure, blocking CHECK (like the
//      confidentiality gate): each named build in toolPlacement belongs to
//      exactly one employer; if that build's name turns up under a
//      DIFFERENT employer's experience entry, that is a fabrication risk
//      (the tool never worked there) and the build fails, naming the
//      mismatch. This is a hard-coded correction list, not a fuzzy
//      classifier — an unnamed/unlisted build is never flagged.
//
// Client-safe (plain JSON import, no fs/server-only) — same convention as
// the target-archetype resolution in lib/resume-archetype.ts, since this
// also needs to run from generateResumeContent (server) with no barrier to
// being unit-tested directly.

import type { ResumeContent } from "./resume-schema";
import type { TargetArchetypeKey } from "./resume-archetype";
import { ruleEmployerName } from "./employer-alias";
import profileRulesConfig from "../config/profile-rules.json";

type ToolPlacementConfigShape = {
  toolPlacement?: Record<string, string>;
};
const CONFIG = profileRulesConfig as ToolPlacementConfigShape;

/** Loose company-name match — case/&-vs-and/punctuation-insensitive, same convention as lib/resume-confidentiality.ts's employer-location matching. */
function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}


/** The roles that say which employer is the current one: the full profile where it is at hand, else the resume itself. */
export type PlacementRoles = { company: string; tenure?: string | null; current?: boolean }[];

export type ToolPlacementViolation = {
  tool: string;
  expectedEmployer: string;
  foundUnder: string;
};

export type ToolPlacementGateResult = {
  ok: boolean;
  violations: ToolPlacementViolation[];
};

/**
 * Checks every named build in config.toolPlacement against where it
 * actually appears in the resume. A build's name found in a bullet under
 * an experience entry whose company does not match its configured
 * employer is a hard failure — the tool never belonged there, so citing it
 * there is a fabrication, not a stylistic slip. Scans experience bullets
 * only (projects are personal side builds, a different category entirely
 * — see suppressSideBuilds above; toolPlacement names professional
 * employer-attributed builds).
 */
export function runToolPlacementGate(content: ResumeContent, roles: PlacementRoles = content.experience): ToolPlacementGateResult {
  const toolPlacement = CONFIG.toolPlacement ?? {};
  const violations: ToolPlacementViolation[] = [];

  for (const [tool, expectedEmployer] of Object.entries(toolPlacement)) {
    const expectedNormalized = normalizeCompanyName(expectedEmployer);
    const toolPattern = new RegExp(tool.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

    for (const e of content.experience) {
      const hasTool = e.bullets.some(b => toolPattern.test(b.text));
      if (!hasTool) continue;
      if (normalizeCompanyName(e.company) !== expectedNormalized && normalizeCompanyName(ruleEmployerName(e.company, roles)) !== expectedNormalized) {
        violations.push({ tool, expectedEmployer, foundUnder: e.company });
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

/** True when `text` names a build that config.toolPlacement assigns to an employer other than `company`. */
export function violatesToolPlacement(text: string, company: string, roles?: PlacementRoles): boolean {
  return !runToolPlacementGate({ experience: [{ company, role: "", tenure: "", bullets: [{ sourceBulletId: "", text, priority: 1 }] }] } as unknown as ResumeContent, roles).ok;
}

export function toolPlacementGateFailureMessage(result: ToolPlacementGateResult): string {
  return `TOOL PLACEMENT GATE FAILED — build rejected. ${result.violations
    .map(v => `"${v.tool}" belongs to ${v.expectedEmployer}, found under ${v.foundUnder}`)
    .join("; ")}`;
}
