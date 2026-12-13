// Round 3, item 7: LinkedIn interface text never becomes a company or role.
import { describe, it, expect, vi } from "vitest";

vi.mock("../ai-client", () => ({ chatJSON: vi.fn(), chat: vi.fn() }));

import { chatJSON } from "../ai-client";
import { stripLinkedInChrome, cleanLinkedInField, hasLinkedInChrome, linkedInRepairs } from "../linkedin-intake";
import { parseJdFields } from "../server/services/jd-parse-service";
import { parseAlertEmail } from "../alert-email";

const POSTING = `Senior Manager, Strategy
PwC Malaysia
Kuala Lumpur, Malaysia
Promoted
Over 100 applicants
See who PwC Malaysia has hired for this role
Easy Apply
Save
About the job
Lead strategy engagements for clients across Southeast Asia.`;

describe("LinkedIn interface text is stripped before extraction", () => {
  it("removes the page's buttons and prompts and keeps the posting", () => {
    const r = stripLinkedInChrome(POSTING);
    expect(r.text).toBe("Senior Manager, Strategy\nPwC Malaysia\nKuala Lumpur, Malaysia\nLead strategy engagements for clients across Southeast Asia.");
    expect(r.companyHint).toBe("PwC Malaysia");
    expect(r.removed).toEqual(expect.arrayContaining(["Promoted", "Easy Apply", "Save", "See who PwC Malaysia has hired for this role"]));
  });

  it("cleans a company or role value", () => {
    expect(cleanLinkedInField("See who PwC Malaysia has hired for this role")).toEqual({ value: "PwC Malaysia", changed: true });
    expect(cleanLinkedInField("Strategy Manager · Promoted").value).toBe("Strategy Manager");
    expect(cleanLinkedInField("Acme Advisory")).toEqual({ value: "Acme Advisory", changed: false });
    expect(hasLinkedInChrome("See who PwC Malaysia has hired for this role")).toBe(true);
    expect(hasLinkedInChrome("PwC Malaysia")).toBe(false);
  });

  it("the extractor never sees the interface text, and a company that still carries it is cleaned and flagged", async () => {
    let seen = "";
    vi.mocked(chatJSON).mockImplementation((async (messages: { content: string }[]) => {
      seen = messages[0].content;
      return { company: "See who PwC Malaysia has hired for this role", role: "Senior Manager, Strategy", location: "Kuala Lumpur", sector: "consulting", seniority: "senior", remote: false, sourceUrl: "" };
    }) as never);
    const f = await parseJdFields(POSTING);
    expect(seen).not.toMatch(/has hired for this role|Easy Apply|Promoted/);
    expect(f.company).toBe("PwC Malaysia");
    expect(f.role).toBe("Senior Manager, Strategy");
    expect(f.needsConfirmation).toBeUndefined();
  });

  it("a value the cleaner cannot fix is flagged for confirmation", async () => {
    vi.mocked(chatJSON).mockResolvedValue({ company: "Acme", role: "Over 100 applicants", location: "", sector: "other", seniority: "mid", remote: false, sourceUrl: "" } as never);
    const f = await parseJdFields("Some posting text that is long enough.");
    expect(f.needsConfirmation).toEqual(["role"]);
  });

  it("LinkedIn alert emails never yield the interface text as a company", () => {
    const jobs = parseAlertEmail({ from: "jobs-noreply@linkedin.com", subject: "New jobs", html: "", text: "Senior Manager, Strategy\nSee who PwC Malaysia has hired for this role · Kuala Lumpur\nView job: https://www.linkedin.com/jobs/view/123" } as never);
    for (const j of jobs) expect(j.company).not.toMatch(/has hired for this role/);
  });
});

describe("one-off repair of saved applications", () => {
  it("lists applications with LinkedIn text and proposes the corrected company and role", () => {
    const r = linkedInRepairs([
      { id: "1", slug: "pwc", company: "See who PwC Malaysia has hired for this role", role: "Senior Manager · Promoted" },
      { id: "2", slug: "acme", company: "Acme", role: "Strategy Manager" },
    ]);
    expect(r).toEqual([
      { id: "1", slug: "pwc", field: "company", current: "See who PwC Malaysia has hired for this role", proposed: "PwC Malaysia" },
      { id: "1", slug: "pwc", field: "role", current: "Senior Manager · Promoted", proposed: "Senior Manager" },
    ]);
  });
});
