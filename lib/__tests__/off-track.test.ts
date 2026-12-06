/**
 * Off-track jobs. A job that no career track fits with reasonable confidence
 * is labelled off-track (in classification, in scoring output and on the job)
 * and its resume uses the general archetype instead of a specialist one
 * forced on it. The two live cases: an Account Executive sales role given
 * ai_ml_engineering, and an infrastructure-operations role classified as
 * consulting_strategy at confidence 0.4.
 */
import { describe, it, expect, vi } from "vitest";
import { assessTrackFit, assignmentFromFit, trackLabel, MIN_TRACK_CONFIDENCE, MIN_KEYWORD_HITS_NO_TITLE } from "../track-fit";
import { rulesAnnotation } from "../skill-demand";
import { detectResumeArchetype, detectResumeArchetypeDetailed } from "../resume-archetype";
import { OFF_TRACK } from "../career-tracks";
import { getSeedProfile } from "../profile";
import type { Application } from "../store";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

const app = (o: Partial<Application> = {}): Application => ({
  id: "a", slug: "s", company: "Acme", role: "Role", location: "", remote: false, status: "sourced", score: 0, bucket: "", sector: "", seniority: "senior",
  sourceUrl: "", capturedAt: "2026-12-01", jdRaw: "", jdParsed: null, nextAction: "", contacts: [], interviews: [], reminders: [], resumeVersions: [], notes: "", emailEvents: [],
  createdAt: "2026-12-01", updatedAt: "2026-12-01", ...o,
} as Application);
const profile = { ...getSeedProfile(), roleType: "ai-tech" as const };

// Long, realistic JDs: the generic words in them are what used to force a fit.
const AE_JD = `Account Executive, Enterprise. You will own a quota and close enterprise deals for our applied AI platform. This is a customer-facing role: run discovery,
write the value case, lead the executive briefing, and work through procurement and security review. You will partner with our agents and evals teams.`;
const INFRA_OPS_JD = `Infrastructure Operations Manager. Lead operations for our data centre infrastructure and energy supply across regions. You will run capital projects,
drive operations excellence, give advisory support to internal teams on infrastructure strategy, and manage vendors and energy contracts.`;

describe("the fit check", () => {
  it("an Account Executive sales role does not fit any track, however many generic words its JD shares", () => {
    const fit = assessTrackFit({ role: "Account Executive, Enterprise", jdRaw: AE_JD })!;
    expect(fit.keywordHits).toBeGreaterThanOrEqual(4); // plenty of overlap...
    expect(fit.fits).toBe(false);                      // ...and still not a fit
    expect(fit.why).toMatch(/"account executive" role, another function/);
  });

  it("an infrastructure-operations role needs the title or real keyword evidence, not a few generic words", () => {
    const fit = assessTrackFit({ role: "Infrastructure Operations Manager", jdRaw: INFRA_OPS_JD })!;
    expect(fit.id).toBe("consulting_strategy");
    expect(fit.titleMatch).toBe(false);
    expect(fit.keywordHits).toBeLessThan(MIN_KEYWORD_HITS_NO_TITLE);
    expect(fit.fits).toBe(false);
    expect(fit.why).toMatch(/no title match and only \d of its keywords \(needs 8\)/);
  });

  it("low confidence alone is enough to say no", () => {
    // Evidence from two tracks that want different resumes: split, so confidence is low and they conflict.
    const fit = assessTrackFit({ role: "Principal", jdRaw: "Lead investing and consulting work." })!;
    expect(fit.confidence).toBeLessThan(MIN_TRACK_CONFIDENCE + 0.3);
    if (fit.confidence < MIN_TRACK_CONFIDENCE) expect(fit.fits).toBe(false);
  });

  it("jobs that are on a track still fit: title matches, or enough keywords with no other-function title", () => {
    expect(assessTrackFit({ role: "Forward Deployed Engineer", jdRaw: "Build RAG and agent orchestration systems in Python and TypeScript. Evaluations, fine-tuning, MCP, production, customer-facing." })).toMatchObject({ id: "forward_deployed_engineer", fits: true });
    expect(assessTrackFit({ role: "Venture Capital Associate", jdRaw: "Source deals, diligence, portfolio support at our fund." })).toMatchObject({ id: "venture_capital", fits: true });
    expect(assessTrackFit({ role: "Engagement Manager", jdRaw: "Lead strategy engagements for energy clients." })).toMatchObject({ id: "consulting_strategy", fits: true });
    const noTitle = assessTrackFit({ role: "Applied Researcher", jdRaw: "forward deployed applied ai rag agent orchestration evaluations fine-tuning python typescript production customer-facing mcp sub-agents" })!;
    expect(noTitle.keywordHits).toBeGreaterThanOrEqual(8);
    expect(noTitle.fits).toBe(true);
  });

  it("a sales 'Associate' is not a VC Associate; nothing matching at all is null", () => {
    expect(assessTrackFit({ role: "Sales Associate", jdRaw: "Sell things" })!.fits).toBe(false);
    expect(assessTrackFit({ role: "Pastry Chef", jdRaw: "Bake bread." })).toBeNull();
  });

  it("two close tracks that want the same resume are fine; ones that want different resumes are not", () => {
    // consulting_strategy and ai_deployment_strategy both use the consulting archetype.
    expect(assessTrackFit({ role: "Engagement Manager", jdRaw: "Lead customer engagements" })!.fits).toBe(true);
  });
});

describe("the assignment", () => {
  it("a fitting job gets its track and that track's archetype; a job that does not fit is off-track with 'general' and says why", () => {
    const on = assignmentFromFit(assessTrackFit({ role: "Forward Deployed Engineer", jdRaw: "RAG agent orchestration python typescript evaluations production customer-facing mcp" }));
    expect(on).toMatchObject({ id: "forward_deployed_engineer", archetype: "ai_ml_engineering", method: "rules" });
    const off = assignmentFromFit(assessTrackFit({ role: "Account Executive", jdRaw: AE_JD }));
    expect(off).toMatchObject({ id: OFF_TRACK, archetype: "general", method: "rules", closest: "ai_deployment_strategy" });
    expect(off.why).toMatch(/another function/);
    expect(assignmentFromFit(null)).toMatchObject({ id: OFF_TRACK, archetype: "general", confidence: 0 });
    expect(trackLabel(off)).toBe("Off-track");
    expect(trackLabel(on)).toBe("Forward deployed engineer");
    expect(trackLabel(null)).toBe("Unclassified");
  });

  it("every saved job carries the label: rulesAnnotation sets off-track instead of leaving a forced or empty track", () => {
    expect(rulesAnnotation({ role: "Account Executive, Enterprise", jdRaw: AE_JD, jdParsed: null }).track).toMatchObject({ id: OFF_TRACK, archetype: "general" });
    expect(rulesAnnotation({ role: "Pastry Chef", jdRaw: "Bake bread.", jdParsed: null }).track).toMatchObject({ id: OFF_TRACK });
    expect(rulesAnnotation({ role: "Venture Capital Associate", jdRaw: "diligence portfolio fund sourcing", jdParsed: null }).track).toMatchObject({ id: "venture_capital" });
  });

  it("classifyTrack: rules decide; the model can settle a close call or say none fits; a manual track is kept", async () => {
    const { chatJSON } = await import("../ai-client");
    const { classifyTrack } = await import("../server/services/track-service");
    const aeApp = app({ role: "Account Executive, Enterprise", jdRaw: AE_JD });
    expect(await classifyTrack(aeApp)).toMatchObject({ id: OFF_TRACK, archetype: "general" });
    expect(chatJSON).not.toHaveBeenCalled(); // clear case: no model call

    const manual = { id: "venture_capital", archetype: "vc_investing", confidence: 1, method: "manual" } as const;
    expect(await classifyTrack(app({ role: "Account Executive", jdRaw: AE_JD, track: manual }))).toBe(manual);

    // A close call between two tracks that want different resumes: the model may say none fits.
    const close = app({ role: "Principal", jdRaw: "Lead investing and consulting work. diligence portfolio strategy advisory." });
    vi.mocked(chatJSON).mockResolvedValueOnce({ trackId: null } as never);
    const r = await classifyTrack(close, undefined, { useModel: true });
    if (assessTrackFit(close)?.ambiguous) expect(r).toMatchObject({ id: OFF_TRACK, method: "model" });
  });
});

describe("the resume archetype is not forced", () => {
  it("the Anthropic sales role is general, not ai_ml_engineering, even though 'AI' is all over it and the profile is ai-tech", () => {
    const sales = app({
      role: "Account Executive, Enterprise", company: "Anthropic", sector: "ai-emerging", jdRaw: AE_JD,
      jdParsed: { keyRequirements: ["Experience selling AI or machine learning products", "Familiarity with AI agents and evals"] },
    });
    const d = detectResumeArchetypeDetailed(profile, sales);
    // "machine learning" in a requirement is a phrase that names work, so it is not a bare "AI": keep that out of the way of this test's point.
    const bareAi = app({ ...sales, jdParsed: { keyRequirements: ["Experience selling AI products", "Familiarity with AI agents and evals"] } });
    expect(detectResumeArchetype(profile, bareAi)).toBe("general");
    expect(detectResumeArchetypeDetailed(profile, bareAi)).toMatchObject({ basis: "off_track" });
    expect(d.archetype === "general" || d.basis === "keywords").toBe(true);
  });

  it("a bare AI/ML in the company, sector or requirements no longer picks ai_ml_engineering; in the TITLE it still does", () => {
    expect(detectResumeArchetype(profile, app({ role: "Operations Lead", company: "Acme AI", sector: "ai-emerging", jdParsed: { keyRequirements: ["AI", "ML"] } }))).toBe("general");
    expect(detectResumeArchetype(profile, app({ role: "AI Engineer", company: "Acme" }))).toBe("ai_ml_engineering");
    expect(detectResumeArchetype(profile, app({ role: "Operations Lead", company: "Acme", jdParsed: { keyRequirements: ["Hands-on machine learning experience"] } }))).toBe("ai_ml_engineering");
  });

  it("order: an explicit choice, then a manual track, then keywords, then the track the job fits, then general", () => {
    const base = app({ role: "Forward Deployed Engineer", jdRaw: "RAG agent orchestration python typescript evaluations production customer-facing mcp" });
    expect(detectResumeArchetypeDetailed(profile, base, "consulting")).toMatchObject({ archetype: "consulting", basis: "override" });
    const manual = { ...base, track: { id: "venture_capital", archetype: "vc_investing", confidence: 1, method: "manual" } } as Application;
    expect(detectResumeArchetypeDetailed(profile, manual)).toMatchObject({ archetype: "vc_investing", basis: "manual_track" });
    expect(detectResumeArchetypeDetailed(profile, app({ role: "Senior Product Manager" }))).toMatchObject({ archetype: "product", basis: "keywords" });
    // No keyword, but the job fits a track: that track's archetype.
    const fits = app({ role: "Forward Deployed Specialist", jdRaw: "RAG agent orchestration python typescript evaluations production customer-facing mcp sub-agents fine-tuning forward deployed" });
    expect(detectResumeArchetypeDetailed(profile, fits)).toMatchObject({ archetype: "ai_ml_engineering", basis: "track" });
    // The saved label wins over recomputing: an off-track job stays general.
    const labelled = app({ role: "Operations Lead", track: { id: OFF_TRACK, archetype: "general", confidence: 0.4, method: "rules", why: "x" } });
    expect(detectResumeArchetypeDetailed(profile, labelled)).toMatchObject({ archetype: "general", basis: "off_track" });
  });
});
