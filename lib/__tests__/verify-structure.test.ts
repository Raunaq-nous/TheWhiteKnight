// Item 10: verify:structure without a slug, and what it prints per run.
import { describe, it, expect, vi } from "vitest";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

import { chatJSON } from "../ai-client";
import { mostRecent, runOne } from "../../scripts/verify-structure";
import { fullStructureProfile } from "./fixtures/full-structure-profile";
import { listProfileBullets } from "../profile-bullets";
import type { Application } from "../store";

const app = (slug: string, createdAt: string): Application => ({
  id: slug, slug, company: "Acme", role: "Strategy Manager", location: "Mumbai", remote: false, status: "sourced", score: 0, bucket: "", sector: "", seniority: "senior",
  sourceUrl: "", capturedAt: createdAt, jdRaw: "Strategy Manager. Capital programs, market entry and AI tools.",
  jdParsed: { keyRequirements: ["capital programs", "market entry", "AI tools"], technicalSkills: [], softSkills: [], yearsExperienceRequired: 8, redFlags: [], keywords: [] },
  nextAction: "", contacts: [], interviews: [], reminders: [], resumeVersions: [], notes: "", emailEvents: [], createdAt, updatedAt: createdAt,
} as Application);

describe("verify:structure without a slug", () => {
  it("picks the 3 most recently added applications, newest first", () => {
    const apps = [app("old", "2026-01-01"), app("newest", "2026-11-30"), app("mid", "2026-06-01"), app("newer", "2026-10-01")];
    expect(mostRecent(apps, 3).map(a => a.slug)).toEqual(["newest", "newer", "mid"]);
  });

  it.runIf(process.env.RESUME_LIVE_EXPORT === "1")("prints heading order, pages, role lines, builds, duplicates, confidentiality and PASS (real export)", { timeout: 300_000 }, async () => {
    const p = fullStructureProfile();
    vi.mocked(chatJSON).mockImplementation((async (messages: { content: string }[]) => {
      if (!Array.isArray(messages)) return null;
      const prompt = messages[0].content;
      if (prompt.includes("Extract the TOP 5 requirements")) return { requirements: ["capital programs", "market entry", "AI tools"] };
      const summary = "Strategy consultant with 10+ years of experience, currently a Project Leader at Global Strategy Consultancy and Company. Leads capital program and market entry work across India and the Americas. Builds and deploys AI tools and co-founded a creator platform.";
      if (prompt.includes("Rewrite this resume profile summary")) return { summary };
      return { summary, bulletRanking: listProfileBullets(p).filter(b => b.sourceType === "experience").map((b, i) => ({ sourceBulletId: b.id, relevance: 90 - i })) };
    }) as never);
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(" ")); });
    const ok = await runOne(p, app("acme", "2026-11-30"), undefined, undefined);
    log.mockRestore();
    const out = lines.join("\n");
    expect(out).toMatch(/headings: PROFILE > EXPERIENCE > BUILDS > SECTORS > SKILLS\+CERTS > EDUCATION\+PUBS/);
    expect(out).toMatch(/pages: [12]/);
    expect(out).toMatch(/role lines \(5\):\n {4}Global Strategy Consultancy and Company \| Project Leader \| Jun 2025 - Present/);
    expect(out).toMatch(/builds \(\d\): /);
    expect(out).not.toMatch(/builds.*Capital Projects Intelligence Toolkit/);
    expect(out).toMatch(/duplicates \(within and across sections\): none/);
    expect(out).toMatch(/confidentiality: ok; \d+ profile item\(s\) left out/);
    expect(out).toMatch(/\n {2}PASS$/);
    expect(ok).toBe(true);
  });
});
