// Item 11: a source that fails 3 scan runs in a row is paused: skipped (no
// request, no repeated error line), reported as paused, until resumed; any
// successful run resets the count.
import { describe, it, expect, vi, beforeEach } from "vitest";

const { calls, state, workday, board } = vi.hoisted(() => {
  const calls: string[] = [];
  const state = { workdayFails: true, boardFails: true };
  return {
    calls, state,
    workday: { name: "workday", collect: async () => { calls.push("workday"); return state.workdayFails ? { jobs: [], error: "Workday HTTP 422: bad search" } : { jobs: [{ title: "Strategy Manager", url: "https://x/w", source: "workday", company: "Salesforce" }] }; } },
    board: { name: "jobicy", collect: async () => { calls.push("jobicy"); return state.boardFails ? { jobs: [], error: "Jobicy HTTP 503" } : { jobs: [] }; } },
  };
});

vi.mock("../server/services/collectors", () => ({
  ATS_COLLECTORS: { workday },
  GOOGLE_JOBS_COLLECTORS: [],
  KEYED_AGGREGATORS: [],
  REMOTE_BOARD_COLLECTORS: [board],
  REGION_PORTAL_DOMAINS: { global: [] },
  exaPortalCollector: { name: "exa-portal", collect: async () => ({ jobs: [] }) },
  exaCompanyCollector: { name: "exa-company", collect: async () => ({ jobs: [] }) },
  adzunaCollector: { name: "adzuna", collect: async () => ({ jobs: [] }) },
}));

import { scanJobs } from "../server/services/scan-service";
import { memorySourceBudget } from "../server/source-budget";
import { memorySourceHealth, PAUSE_AFTER_FAILED_RUNS } from "../server/source-health";

const salesforce = { id: "salesforce", name: "Salesforce", region: ["global"], sector: "big-tech-strategy", ats: "workday", careersUrl: "https://salesforce.wd1.myworkdayjobs.com/External_Career_Site", enabled: true } as never;
const scan = (health: ReturnType<typeof memorySourceHealth>) =>
  scanJobs({ query: "strategy manager", regions: ["global"], companies: [salesforce], budget: memorySourceBudget(), sourceHealth: health, countTowardsPause: true });

beforeEach(() => { calls.length = 0; state.workdayFails = true; state.boardFails = true; });

describe("source pausing", () => {
  it("pauses after 3 consecutive failed runs; then skips the source without an error line", async () => {
    expect(PAUSE_AFTER_FAILED_RUNS).toBe(3);
    const health = memorySourceHealth();
    const r1 = await scan(health);
    const r2 = await scan(health);
    expect(r1.errors).toEqual(expect.arrayContaining(["workday (Salesforce): Workday HTTP 422: bad search", "jobicy: Jobicy HTTP 503"]));
    expect(r2.pausedNow).toBeUndefined();
    const r3 = await scan(health);
    expect(r3.pausedNow).toEqual(expect.arrayContaining(["workday (Salesforce)", "jobicy"]));
    calls.length = 0;
    const r4 = await scan(health);
    expect(calls).toEqual([]);
    expect(r4.errors).toBeUndefined();
    expect(r4.paused?.map(p => p.label)).toEqual(expect.arrayContaining(["workday (Salesforce)", "jobicy"]));
    expect(r4.paused?.find(p => p.label === "jobicy")?.lastError).toBe("Jobicy HTTP 503");
  });

  it("a successful run resets the count, so failures must be consecutive", async () => {
    const health = memorySourceHealth();
    await scan(health);
    await scan(health);
    state.workdayFails = false;
    await scan(health);
    state.workdayFails = true;
    const r = await scan(health);
    expect(r.pausedNow ?? []).not.toContain("workday (Salesforce)");
    expect(health.all()["workday:salesforce"].consecutiveFailures).toBe(1);
  });

  it("resuming a paused source runs it again", async () => {
    const health = memorySourceHealth();
    for (let i = 0; i < 3; i++) await scan(health);
    health.resume("jobicy");
    calls.length = 0;
    await scan(health);
    expect(calls).toContain("jobicy");
    expect(calls).not.toContain("workday");
  });
});

describe("round 3, item 8: only scheduled scans count towards the pause", () => {
  it("a scan that does not count (manual scan, e2e dry run) never records a failure or pauses", async () => {
    const health = memorySourceHealth();
    for (let i = 0; i < 4; i++) {
      const r = await scanJobs({ query: "strategy manager", regions: ["global"], companies: [salesforce], budget: memorySourceBudget(), sourceHealth: health });
      expect(r.pausedNow).toBeUndefined();
    }
    expect(health.all()).toEqual({});
  });

  it("runAutomation counts only when scheduled and not a dry run (cron passes scheduled: true)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const auto = fs.readFileSync(path.join(__dirname, "../server/services/automation-service.ts"), "utf-8");
    expect(auto).toContain("countTowardsPause: !!opts.scheduled && !opts.dryRun");
    const cron = fs.readFileSync(path.join(__dirname, "../../app/api/cron/automation/route.ts"), "utf-8");
    expect(cron).toContain("runDaily()");
    const daily = fs.readFileSync(path.join(__dirname, "../server/services/daily-service.ts"), "utf-8");
    expect(daily).toContain("deps.automation(email, now, { scheduled: true })");
    const probe = fs.readFileSync(path.join(__dirname, "../../scripts/probe-sources.ts"), "utf-8");
    expect(probe).not.toMatch(/scanJobs|record\(/);
  });
});
