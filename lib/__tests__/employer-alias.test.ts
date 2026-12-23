import { describe, it, expect } from "vitest";
import { currentEmployerIn, ruleEmployerName, CURRENT_EMPLOYER_LABEL } from "../employer-alias";
import { floorFor } from "../resume-structure";
import { violatesToolPlacement, runToolPlacementGate } from "../resume-tool-placement";
import { enforceEmployerLocations } from "../resume-confidentiality";
import { isMbbConsulting } from "../resume-archetype";
import type { ResumeContent } from "../resume-schema";

// The profile holds the employer's real name; the public rules hold a label.
const ROLES = [
  { company: "Northwind Advisory", tenure: "Jun 2025 - Present", current: true },
  { company: "Aranca", tenure: "Mar 2022 - Jun 2025" },
  { company: "Evalueserve", tenure: "Oct 2020 - Nov 2021" },
  { company: "Madcue", tenure: "Jun 2015 - Jan 2018" },
];
const TOOL = "Deployed a Portfolio and project intelligence cockpit for a client.";

describe("rules for the current employer reach a profile that uses its real name", () => {
  it("finds the current employer and applies the label's rules to it only", () => {
    expect(currentEmployerIn(ROLES)).toBe("Northwind Advisory");
    expect(ruleEmployerName("Northwind Advisory", ROLES)).toBe(CURRENT_EMPLOYER_LABEL);
    expect(ruleEmployerName("Aranca", ROLES)).toBe("Aranca");
    expect(floorFor("Northwind Advisory", ROLES)).toEqual({ consulting_engagement: 4, ai_build: 3 });
    expect(floorFor("Aranca", ROLES)).toEqual({ total: 2 });
  });
  it("keeps the current employer's tool bullets, and still rejects them under another employer", () => {
    expect(violatesToolPlacement(TOOL, "Northwind Advisory", ROLES)).toBe(false);
    expect(violatesToolPlacement(TOOL, "Aranca", ROLES)).toBe(true);
    const content = { experience: ROLES.map((r, i) => ({ ...r, role: "x", bullets: i === 0 ? [{ sourceBulletId: "b", text: TOOL, priority: 1 }] : [] })) } as unknown as ResumeContent;
    expect(runToolPlacementGate(content).ok).toBe(true);
  });
  it("sets the configured location for the current employer", () => {
    expect(enforceEmployerLocations(ROLES.map(r => ({ ...r, location: "Elsewhere" })))[0].location).toBe("Gurgaon");
  });
  it("never touches another person's profile", () => {
    const other = [{ company: "Northwind Advisory", tenure: "2024 - Present", current: true }, { company: "Acme", tenure: "2020 - 2024" }];
    expect(currentEmployerIn(other)).toBeNull();
    expect(enforceEmployerLocations(other.map(r => ({ ...r, location: "Leeds" })))[0].location).toBe("Leeds");
  });
  it("does not treat any firm called a consultancy as MBB", () => {
    expect(isMbbConsulting({ company: "Acme Consultancy", role: "Analyst" } as never)).toBe(false);
  });
});
