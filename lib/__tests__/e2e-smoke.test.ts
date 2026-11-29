/**
 * npm run e2e: the pieces that can be tested without the network or a live
 * database: step running and failure reasons, secret redaction, the report,
 * the provider-key check, and the guards that keep the run from sending.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import os from "os";
import path from "path";
import fs from "fs";
import { runStep, describeFailure, redactor, secretValues, renderReport, renderStepConsole, type StepResult } from "../e2e";
import { checkProviderKeys, requiredSettings } from "../server/services/key-health";
import { NetworkError } from "../net-error";

const { sends } = vi.hoisted(() => ({ sends: vi.fn() }));
vi.mock("../server/channels/email-channel", async () => {
  const actual = await vi.importActual<typeof import("../server/channels/email-channel")>("../server/channels/email-channel");
  return { ...actual, buildEmailChannel: (...a: unknown[]) => { sends(...a); return { sendEmail: vi.fn() }; } };
});

function fetchFailed(code: string, hostname: string): TypeError {
  return Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code, hostname }) });
}

describe("runStep", () => {
  it("passes when every check passes, and shows pass details only where given", async () => {
    const r = await runStep(1, "Environment", async c => {
      c.check("a", true, "never shown", "shown on pass");
      c.check("b", true);
      c.note("a note");
    });
    expect(r.status).toBe("PASS");
    expect(r.reason).toBeUndefined();
    expect(r.checks).toEqual([{ ok: true, label: "a", detail: "shown on pass" }, { ok: true, label: "b" }]);
    expect(renderStepConsole(r)).toMatch(/^PASS  1\. Environment/);
  });

  it("fails with every failed check's reason, keeping the passing checks", async () => {
    const r = await runStep(2, "Login", async c => {
      c.check("created", true);
      c.check("signed in", false, "HTTP 502: Could not find the login database [host=x.upstash.io code=ENOTFOUND]", "unused");
      c.check("signed out", false, "no cookie");
    });
    expect(r.status).toBe("FAIL");
    expect(r.reason).toBe("signed in: HTTP 502: Could not find the login database [host=x.upstash.io code=ENOTFOUND]; signed out: no cookie");
    expect(renderStepConsole(r)).toMatch(/FAIL {2}2\. Login[\s\S]*reason: signed in/);
  });

  it("turns a thrown error into FAIL with the real cause, and a bare 'fetch failed' into host and code", async () => {
    const thrown = await runStep(3, "Intake", async () => { throw new Error("board API job detail returned HTTP 404"); });
    expect(thrown).toMatchObject({ status: "FAIL", reason: "board API job detail returned HTTP 404" });

    const net = await runStep(3, "Intake", async () => { await Promise.reject(fetchFailed("ENOTFOUND", "boards-api.greenhouse.io")); });
    expect(net.status).toBe("FAIL");
    expect(net.reason).toMatch(/Could not find Greenhouse \(boards-api\.greenhouse\.io\)/);
    expect(net.reason).toMatch(/\[host=boards-api\.greenhouse\.io code=ENOTFOUND\]/);
    expect(net.reason).not.toMatch(/^fetch failed/);
  });

  it("keeps the checks recorded before a throw", async () => {
    const r = await runStep(4, "Scoring", async c => { c.check("saved", true); throw new Error("boom"); });
    expect(r.status).toBe("FAIL");
    expect(r.checks).toHaveLength(1);
  });

  it("describeFailure handles non-Error values and NetworkError", () => {
    expect(describeFailure("plain string")).toBe("plain string");
    expect(describeFailure(new NetworkError({ host: "h.test", code: "ETIMEDOUT", technical: "t", plain: "h.test did not answer in time." }))).toBe("h.test did not answer in time. [host=h.test code=ETIMEDOUT]");
  });
});

describe("secrets never reach the output", () => {
  it("collects secret values by variable name and redacts them, including url-encoded forms", () => {
    const env = { OPENROUTER_API_KEY: "sk-or-v1-abcdef123456", SESSION_SECRET: "a-long-session-secret", NODE_ENV: "production", SHORT_KEY: "abc", PORT: "3000" };
    const secrets = secretValues(env, ["imap-password-xyz1", undefined]);
    expect(secrets).toEqual(expect.arrayContaining(["sk-or-v1-abcdef123456", "a-long-session-secret", "imap-password-xyz1"]));
    expect(secrets).not.toContain("production");
    expect(secrets).not.toContain("abc");
    const redact = redactor(secrets);
    expect(redact("key=sk-or-v1-abcdef123456 and sk-or-v1-abcdef123456 again; pw imap-password-xyz1; q=a-long-session-secret")).toBe("key=[redacted] and [redacted] again; pw [redacted]; q=[redacted]");
    expect(redact(`https://x.test/?k=${encodeURIComponent("p@ss word/123456")}`)).toContain("p%40ss");
    expect(redactor([encodeURIComponent("p@ss word/123456"), "p@ss word/123456"])(`?k=${encodeURIComponent("p@ss word/123456")}`)).toBe("?k=[redacted]");
    expect(redactor([])("nothing to hide")).toBe("nothing to hide");
  });
});

describe("report", () => {
  const results: StepResult[] = [
    { n: 1, title: "Environment", status: "PASS", checks: [{ ok: true, label: "SESSION_SECRET is set" }], notes: ["ADMIN_EMAIL: not set"], ms: 1200 },
    { n: 2, title: "Login", status: "FAIL", checks: [{ ok: false, label: "signed in", detail: "HTTP 502 | host=x" }], notes: [], reason: "signed in: HTTP 502 | host=x", ms: 3000 },
  ];
  it("lists every step with its result and reason, and the spend against the cap", () => {
    const md = renderReport(results, { startedAt: "2026-11-29T10:00:00Z", finishedAt: "2026-11-29T10:05:00Z", account: "a@b.co", baseUrl: "http://127.0.0.1:3000", spendUsd: 0.0421, spendCapUsd: 1, modelCalls: 9 });
    expect(md).toMatch(/Result: 1 of 2 steps passed, 1 failed/);
    expect(md).toMatch(/Model spend: \$0\.0421 of a \$1\.00 cap \(9 model calls/);
    expect(md).toMatch(/\| 2 \| Login \| FAIL \| signed in: HTTP 502 \/ host=x \|/);
    expect(md).toMatch(/## 1\. Environment: PASS/);
    expect(md).toMatch(/Reason: signed in/);
  });
});

describe("provider key check", () => {
  const reply = (status: number, body = "") => ({ ok: status >= 200 && status < 300, status, text: async () => body });

  it("probes each configured key with a free read, reports accepted and rejected keys, and never returns a key", async () => {
    const seen: { url: string; auth: string }[] = [];
    const f = vi.fn(async (url: string, init: any) => {
      seen.push({ url, auth: String(init.headers.Authorization ?? init.headers["x-api-key"] ?? "") });
      if (url.includes("openrouter.ai")) return reply(200);
      if (url.includes("together.xyz")) return reply(401, '{"error":"invalid"}');
      if (url.includes("upstash")) return reply(200);
      if (url.includes("resend.com")) return reply(401, '{"name":"restricted_api_key"}');
      return reply(500);
    }) as unknown as typeof fetch;
    const keys = await checkProviderKeys({
      env: { OPENROUTER_API_KEY: "or-secret-123456", TOGETHER_API_KEY: "tg-secret-123456", UPSTASH_REDIS_REST_URL: "https://x.upstash.io/", UPSTASH_REDIS_REST_TOKEN: "up-secret-123456", JSEARCH_API_KEY: "js-secret-123456" },
      userKeys: { resendApiKey: "re-secret-123456" },
      fetchImpl: f,
    });
    const by = Object.fromEntries(keys.map(k => [k.name, k]));
    expect(by["OpenRouter"]).toMatchObject({ valid: true, where: "OPENROUTER_API_KEY" });
    expect(by["Together AI"].valid).toBe(false);
    expect(by["Together AI"].detail).toMatch(/rejected by the provider \(HTTP 401\)/);
    expect(by["Upstash Redis (accounts)"]).toMatchObject({ valid: true, detail: "accepted (PONG)" });
    expect(by["Resend"]).toMatchObject({ valid: true, detail: "accepted (send-only key)" });
    expect(by["JSearch"]).toMatchObject({ valid: null });
    expect(by["JSearch"].detail).toMatch(/not probed/);
    expect(seen.find(s => s.url === "https://x.upstash.io/ping")).toBeTruthy();
    expect(JSON.stringify(keys)).not.toMatch(/secret-123456/);
  });

  it("a network failure is inconclusive and says why, not 'fetch failed'", async () => {
    const f = (async () => { throw fetchFailed("ENOTFOUND", "openrouter.ai"); }) as unknown as typeof fetch;
    const [k] = await checkProviderKeys({ env: { OPENROUTER_API_KEY: "or-secret-123456" }, fetchImpl: f });
    expect(k.valid).toBeNull();
    expect(k.detail).toMatch(/Could not find OpenRouter \(openrouter\.ai\).*\[ENOTFOUND\]/);
  });

  it("no keys configured means nothing probed; required settings report names only", async () => {
    expect(await checkProviderKeys({ env: {}, fetchImpl: vi.fn() as unknown as typeof fetch })).toEqual([]);
    const s = requiredSettings({ SESSION_SECRET: "x", OPENROUTER_API_KEY: "y" });
    expect(s.find(x => x.name === "SESSION_SECRET")?.present).toBe(true);
    expect(s.find(x => x.name.startsWith("OPENROUTER_API_KEY or"))?.present).toBe(true);
    expect(s.find(x => x.name.startsWith("UPSTASH_REDIS_REST_URL"))?.present).toBe(false);
    expect(JSON.stringify(s)).not.toMatch(/"x"|"y"/);
  });
});

describe("the run cannot send anything", () => {
  let tmpDir: string;
  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-e2e-test-"));
    process.env.CAREEROS_DB_PATH = path.join(tmpDir, "t.db");
    const { _resetDbForTesting } = await import("../server/db");
    _resetDbForTesting();
    sends.mockClear();
  });
  afterAll(() => { delete process.env.CAREEROS_DB_PATH; delete process.env.CAREEROS_NO_OPERATOR_NOTIFY; delete process.env.ADMIN_EMAIL; });

  it("with CAREEROS_NO_OPERATOR_NOTIFY=1, staging an approval does not email the operator (even with everything configured)", async () => {
    process.env.ADMIN_EMAIL = "operator@example.com";
    const { settingsRepo } = await import("../server/repositories/settings-repo");
    settingsRepo.saveIntegrationSettings("u@x", { resendApiKey: "re_test_key_123456" });
    const { notifyOperator } = await import("../server/channels/notify-operator");

    process.env.CAREEROS_NO_OPERATOR_NOTIFY = "1";
    await notifyOperator("u@x", "approval-1", { kind: "auto_staged_job" });
    expect(sends).not.toHaveBeenCalled();

    delete process.env.CAREEROS_NO_OPERATOR_NOTIFY;
    await notifyOperator("u@x", "approval-2", { kind: "auto_staged_job" }).catch(() => {});
    expect(sends).toHaveBeenCalledTimes(1);
  });

  it("deleteApprovalRecord removes only the named user's record, and the send counter starts at zero", async () => {
    const { approvalRepo, deleteApprovalRecord } = await import("../server/repositories/approval-repo");
    const { emailSendAttempts } = await import("../server/channels/email-channel");
    const a = approvalRepo.create("u@x", { kind: "k" });
    const b = approvalRepo.create("other@x", { kind: "k" });
    expect(deleteApprovalRecord("other@x", a)).toBe(false);
    expect(deleteApprovalRecord("u@x", a)).toBe(true);
    expect(approvalRepo.get("u@x", a)).toBeUndefined();
    expect(approvalRepo.get("other@x", b)).toBeDefined();
    expect(emailSendAttempts()).toBe(0);
  });
});
