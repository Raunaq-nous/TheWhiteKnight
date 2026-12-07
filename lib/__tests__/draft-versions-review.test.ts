// Item 9: the reviewer judges Version A and Version B as separate artifacts.
// They are alternatives (the person sends one), so the same figure in both
// is not a repetition.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

import { chatJSON } from "../ai-client";
import { splitVersions, combineVersionEvaluations, criteriaFor, CRITERION_LABELS } from "../evaluation";
import { evaluateDraft } from "../server/services/draft-service";

const DRAFT = `VERSION A
Subject: Capital programs at Acme

Hi Sam,

I cut review effort by 80% on a $10 billion portfolio. Could we speak for 15 minutes this week?

Test Candidate

---

VERSION B
Subject: A thought on Acme's capital program

Hi Sam,

Your capital program reminded me of a portfolio where we cut review effort by 80%. Would 15 minutes next week work?

Test Candidate`;

describe("splitVersions", () => {
  it("splits a draft into its labelled versions", () => {
    const v = splitVersions(DRAFT)!;
    expect(v.map(x => x.label)).toEqual(["Version A", "Version B"]);
    expect(v[0].text).toContain("this week?");
    expect(v[0].text).not.toContain("VERSION B");
    expect(v[1].text).toContain("next week work?");
  });
  it("a single message is not split", () => {
    expect(splitVersions("Hi Sam,\n\nA note for 15 minutes.\n\nTest")).toBeNull();
  });
});

describe("the reviewer on a draft with alternatives", () => {
  beforeEach(() => vi.mocked(chatJSON).mockReset());

  /** A stand-in reviewer that fails "no repetition" whenever a figure appears twice in what it is shown. */
  function reviewer(seen: string[]) {
    vi.mocked(chatJSON).mockImplementation((async (messages: { content: string }[]) => {
      if (!Array.isArray(messages)) return null;
      const prompt = messages[0].content;
      seen.push(prompt);
      const twice = (prompt.match(/15 minutes/g) ?? []).length > 1;
      return {
        criteria: criteriaFor("outreach-hm").map(id => ({
          id, pass: id === "no_repetition" ? !twice : true,
          evidence: id === "no_repetition" && twice ? [] : ["Hi Sam,"],
          finding: id === "no_repetition" && twice ? 'Repeats "15 minutes".' : "ok",
        })),
      };
    }) as never);
  }

  it("judges each version on its own: the same figure in both is not a repetition", async () => {
    const seen: string[] = [];
    reviewer(seen);
    const e = await evaluateDraft("outreach-hm", DRAFT, ["capital programs"]);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toContain("this week?");
    expect(seen[0]).not.toContain("next week work?");
    expect(seen[1]).toContain("next week work?");
    const rep = e.criteria.find(c => c.id === "no_repetition");
    expect(rep).toBeDefined();
    expect(rep!.pass).toBe(true);
    expect(e.criteria.filter(c => !c.pass).map(c => c.finding).join(" ")).not.toMatch(/15 minutes/);
  });

  it("a repetition inside one version still fails, and the finding names that version", async () => {
    const seen: string[] = [];
    reviewer(seen);
    const twiceInB = DRAFT.replace("Would 15 minutes next week work?", "Would 15 minutes next week work? Even 15 minutes helps.");
    const e = await evaluateDraft("outreach-hm", twiceInB, ["capital programs"]);
    const rep = e.criteria.find(c => c.id === "no_repetition");
    expect(rep).toBeDefined();
    expect(rep!.pass).toBe(false);
    expect(rep!.finding).toMatch(/^Version B: /);
    expect(e.verdict).toBe("FAIL");
  });

  it("combineVersionEvaluations: PASS only when every version passes", () => {
    const c = (pass: boolean) => ({ id: "no_fluff" as const, label: CRITERION_LABELS.no_fluff, pass, evidence: [], finding: pass ? "ok" : "fluff", source: "deterministic" as const });
    expect(combineVersionEvaluations([{ label: "Version A", evaluation: { verdict: "PASS", criteria: [c(true)] } }, { label: "Version B", evaluation: { verdict: "PASS", criteria: [c(true)] } }]).verdict).toBe("PASS");
    const mixed = combineVersionEvaluations([{ label: "Version A", evaluation: { verdict: "PASS", criteria: [c(true)] } }, { label: "Version B", evaluation: { verdict: "FAIL", criteria: [c(false)] } }]);
    expect(mixed.verdict).toBe("FAIL");
    expect(mixed.criteria[0].finding).toBe("Version B: fluff");
  });
});
