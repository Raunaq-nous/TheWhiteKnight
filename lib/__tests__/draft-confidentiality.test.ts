// Round 3, item 1: every draft goes through the resume's confidentiality
// substitution and gate before it is reviewed or staged. A draft that still
// contains a forbidden term, or that the reviewer failed on confidentiality,
// is never staged; the term and the draft are kept to edit.
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import os from "os";
import path from "path";
import fs from "fs";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

import { chat, chatJSON } from "../ai-client";
import { _resetDbForTesting } from "../server/db";
import { approvalRepo } from "../server/repositories/approval-repo";
import { applicationRepo } from "../server/repositories";
import { queueApproval, requireApproval } from "../server/approval-gate";
import { screenDraft, stagingBlock, StagingBlockedError, recordBlockedDraft } from "../server/draft-confidentiality";
import { generateEvaluatedDraft } from "../server/services/draft-service";
import { criteriaFor } from "../evaluation";
import { fullStructureProfile } from "./fixtures/full-structure-profile";
import type { Application } from "../store";

const USER = "drafts@example.com";
let counter = 0;
beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-drafts-"));
  process.env.CAREEROS_DB_PATH = path.join(dir, `t-${++counter}.db`);
  _resetDbForTesting();
  vi.mocked(chat).mockReset();
  vi.mocked(chatJSON).mockReset();
});
afterAll(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; });

const app = { id: "app-1", slug: "acme", company: "Acme", role: "Strategy Manager", jdRaw: "Strategy role.", jdParsed: { keyRequirements: ["capital programs"] }, contacts: [], interviews: [], reminders: [], resumeVersions: [], emailEvents: [], createdAt: "2026-12-01", updatedAt: "2026-12-01" } as unknown as Application;

/** A profile with "Haus Nous" in one of its items, as in the live run. */
function hausNousProfile() {
  const p = fullStructureProfile();
  p.projects = [...p.projects, { id: "hn", name: "Haus Nous", description: "An AI-first strategy consulting platform I built.", stack: "", outcomes: "", repoUrl: "" }];
  return p;
}

describe("screenDraft: the resume's substitution and gate, on a draft", () => {
  it("substitutes Haus Nous with its mandated substitute and repairs em dashes", () => {
    const s = screenDraft("I built Haus Nous — an AI platform — for clients.");
    expect(s.text).toBe("I built AI-first strategy consulting platform, an AI platform, for clients.");
    expect(s.ok).toBe(true);
    expect(s.substituted).toBe(true);
  });
  it("a block-only term survives substitution and is named", () => {
    const s = screenDraft("We sized a 10 GW pipeline.");
    expect(s.ok).toBe(false);
    expect(s.labels).toEqual(['"10 GW"']);
  });
});

describe("drafts are screened before the reviewer sees them", () => {
  it("a cover letter drawing on a profile item with Haus Nous reaches the reviewer and the result already substituted", async () => {
    const p = hausNousProfile();
    vi.mocked(chat).mockResolvedValue("Dear team,\n\nI built Haus Nous, which cut review time by 80% across 16 projects for $10 billion of assets.\n\nBest,\nTest" as never);
    const reviewed: string[] = [];
    vi.mocked(chatJSON).mockImplementation((async (messages: { content: string }[]) => {
      if (!Array.isArray(messages)) return null;
      reviewed.push(messages[0].content);
      return { criteria: criteriaFor("cover-letter").map(id => ({ id, pass: true, evidence: ["Dear team,"], finding: "ok" })) };
    }) as never);
    const r = await generateEvaluatedDraft({ action: "cover-letter", profile: p, app });
    expect(r.text).toContain("AI-first strategy consulting platform");
    expect(r.text).not.toMatch(/haus\s*-?\s*nous/i);
    expect(reviewed.join("\n")).not.toMatch(/haus\s*-?\s*nous/i);
    expect(r.confidentiality.ok).toBe(true);
    expect(r.evaluation.criteria.find(c => c.id === "confidentiality_clean")?.pass).toBe(true);
  });
});

describe("staging refuses a draft with a forbidden term or a confidentiality FAIL", () => {
  it("a draft that still contains a term is never staged, on every staging path; the term and the draft come back", () => {
    const payload = { draft: { text: "We sized a 10 GW pipeline for Haus Nous." }, e2e: true };
    for (const stage of [() => queueApproval(USER, { kind: "auto_staged_job", applicationId: "a", payload }), () => requireApproval(USER, { kind: "recordSend", applicationId: "a", payload }), () => approvalRepo.create(USER, { kind: "follow_up_draft", applicationId: "a", payload })]) {
      let err: unknown;
      try { stage(); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(StagingBlockedError);
      expect((err as StagingBlockedError).message).toMatch(/"10 GW"/);
      expect((err as StagingBlockedError).draft).toContain("10 GW pipeline");
    }
    expect(approvalRepo.list(USER, "pending")).toEqual([]);
  });

  it("a reviewer FAIL on the confidentiality criterion also blocks staging", () => {
    const evaluation = { verdict: "FAIL", criteria: [{ id: "confidentiality_clean", pass: false, finding: "Forbidden term(s): Haus Nous." }] };
    const blocked = stagingBlock({ payload: { draft: { text: "A clean letter." }, evaluation } });
    expect(blocked?.reason).toBe("reviewer_confidentiality_fail");
    expect(() => queueApproval(USER, { kind: "auto_staged_job", applicationId: "a", payload: { draft: { text: "A clean letter." }, evaluation } })).toThrow(StagingBlockedError);
  });

  it("a clean draft is staged", () => {
    const id = queueApproval(USER, { kind: "auto_staged_job", applicationId: "a", payload: { draft: { text: "A clean letter about capital programs." } } });
    expect(approvalRepo.get(USER, id)?.status).toBe("pending");
  });

  it("a refused draft is kept on the application with the term, to edit and re-stage", async () => {
    applicationRepo.save(USER, { ...app, status: "sourced", score: 0, location: "", remote: false, bucket: "", sector: "", seniority: "", sourceUrl: "", capturedAt: "2026-12-01", nextAction: "", notes: "" } as Application);
    const payload = { company: "Acme", role: "Strategy Manager", draft: { text: "We sized a 10 GW pipeline." }, evaluation: null };
    const err = stagingBlock({ payload })!;
    await recordBlockedDraft(USER, app.id, "cover letter", "auto_staged_job", payload, err);
    const saved = applicationRepo.getById(USER, app.id)!;
    expect(saved.blockedDraft).toMatchObject({ kind: "cover letter", stageKind: "auto_staged_job", terms: ["10 GW"], text: "We sized a 10 GW pipeline." });
    expect(saved.blockedDraft!.payload).toEqual({ company: "Acme", role: "Strategy Manager" });
    expect(saved.nextAction).toMatch(/^Edit the cover letter draft: the draft contains "10 GW"/);
  });
});
