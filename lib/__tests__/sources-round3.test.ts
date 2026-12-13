// Round 3, item 8: Salesforce's Workday host, tenant verification before
// saving, The Muse removed, Remote OK and Jobicy retried once.
import { describe, it, expect, vi, afterEach } from "vitest";
import { DEFAULT_COMPANY_TARGETS, withMovedCareersUrls } from "../company-targets";
import { verifyWorkdayBoard } from "../server/services/collectors/workday";
import { verifyWorkdayTargets } from "../server/services/workday-targets";
import { memorySourceHealth } from "../server/source-health";
import { REMOTE_BOARD_COLLECTORS } from "../server/services/collectors";
import { remoteOkCollector } from "../server/services/collectors/remoteok";
import { jobicyCollector } from "../server/services/collectors/jobicy";

const res = (status: number, url: string, body = "") => ({ ok: status >= 200 && status < 300, status, url, text: async () => body, json: async () => JSON.parse(body || "null") }) as unknown as Response;

describe("Workday: Salesforce is on wd12; tenants are verified before saving", () => {
  it("the seed uses wd12, and a saved wd1 target is corrected on read", () => {
    const sf = DEFAULT_COMPANY_TARGETS.find(t => t.id === "salesforce")!;
    expect(sf.careersUrl).toBe("https://salesforce.wd12.myworkdayjobs.com/External_Career_Site");
    const saved = withMovedCareersUrls([{ ...sf, careersUrl: "https://salesforce.wd1.myworkdayjobs.com/External_Career_Site", atsTenant: "salesforce/wd1/External_Career_Site" }]);
    expect(saved[0]).toMatchObject({ careersUrl: "https://salesforce.wd12.myworkdayjobs.com/External_Career_Site", atsTenant: "salesforce/wd12/External_Career_Site" });
  });

  it("verification loads the public careers page and adopts a redirect to another Workday host", async () => {
    const fetchImpl = vi.fn(async () => res(200, "https://salesforce.wd12.myworkdayjobs.com/en-US/External_Career_Site")) as unknown as typeof fetch;
    const v = await verifyWorkdayBoard({ careersUrl: "https://salesforce.wd1.myworkdayjobs.com/External_Career_Site" }, fetchImpl);
    expect((fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][0]).toBe("https://salesforce.wd1.myworkdayjobs.com/External_Career_Site");
    expect(v).toMatchObject({ ok: true, moved: true, careersUrl: "https://salesforce.wd12.myworkdayjobs.com/External_Career_Site" });
  });

  it("a new or changed tenant that fails verification is saved but paused, with the reason; an unchanged one is not re-checked", async () => {
    const health = memorySourceHealth();
    const target = { id: "acme", name: "Acme", region: ["global"], sector: "industry", ats: "workday", careersUrl: "https://acme.wd3.myworkdayjobs.com/Careers", enabled: true } as never;
    const fail = vi.fn(async () => res(404, "https://acme.wd3.myworkdayjobs.com/Careers")) as unknown as typeof fetch;
    const r = await verifyWorkdayTargets([target], [], { fetchImpl: fail, health });
    expect(r.reports).toEqual([{ id: "acme", name: "Acme", status: "paused", detail: "the public careers page answered HTTP 404" }]);
    expect(health.isPaused("workday:acme")).toBe(true);
    expect(health.all()["workday:acme"].lastError).toBe("failed verification: the public careers page answered HTTP 404");
    const again = vi.fn() as unknown as typeof fetch;
    const r2 = await verifyWorkdayTargets([target], [target], { fetchImpl: again, health });
    expect(r2.reports).toEqual([]);
    expect(again).not.toHaveBeenCalled();
  });

  it("a moved tenant is saved at its current host and site, and any pause is lifted", async () => {
    const health = memorySourceHealth();
    health.pause("workday:salesforce", "workday (Salesforce)", "old failure");
    const sf = { ...DEFAULT_COMPANY_TARGETS.find(t => t.id === "salesforce")!, careersUrl: "https://salesforce.wd1.myworkdayjobs.com/External_Career_Site" };
    const ok = vi.fn(async () => res(200, "https://salesforce.wd12.myworkdayjobs.com/External_Career_Site")) as unknown as typeof fetch;
    const r = await verifyWorkdayTargets([sf], [], { fetchImpl: ok, health });
    expect(r.targets[0]).toMatchObject({ careersUrl: "https://salesforce.wd12.myworkdayjobs.com/External_Career_Site", atsTenant: "salesforce/wd12/External_Career_Site" });
    expect(r.reports[0].status).toBe("moved");
    expect(health.isPaused("workday:salesforce")).toBe(false);
  });
});

describe("The Muse is removed; Remote OK and Jobicy retry once with a 20-second timeout", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("The Muse is no longer a collector", () => {
    expect(REMOTE_BOARD_COLLECTORS.map(c => c.name)).not.toContain("themuse");
  });

  for (const [name, collector, body] of [
    ["Remote OK", remoteOkCollector, JSON.stringify([{ legal: "x" }, { id: "1", position: "Strategy Manager", company: "Acme", url: "https://remoteok.com/remote-jobs/1", tags: ["strategy"] }])],
    ["Jobicy", jobicyCollector, JSON.stringify({ jobs: [{ id: 1, jobTitle: "Strategy Manager", companyName: "Acme", url: "https://jobicy.com/jobs/1" }] })],
  ] as const) {
    it(`${name}: a timeout is retried once, then the board answers`, async () => {
      const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      const fetchMock = vi.fn().mockRejectedValueOnce(timeout).mockResolvedValueOnce(res(200, "x", body));
      vi.stubGlobal("fetch", fetchMock);
      const r = await collector.collect({ query: "strategy" });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(r.error).toBeUndefined();
      expect(r.jobs.length).toBeGreaterThan(0);
    });

    it(`${name}: two timeouts give up after one retry`, async () => {
      const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
      const fetchMock = vi.fn().mockRejectedValue(timeout);
      vi.stubGlobal("fetch", fetchMock);
      const r = await collector.collect({ query: "strategy" });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(r.jobs).toEqual([]);
      expect(r.error).toBeTruthy();
    });
  }
});
