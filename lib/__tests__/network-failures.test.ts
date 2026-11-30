/**
 * Outbound failures show their real cause: the AI client names the host and
 * code and fails over, routes answer in plain English with the host and code
 * (not "fetch failed"), the run-scoped spend cap refuses further calls, and
 * the provider-key check never reports a key. fetch is mocked throughout.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { chat, ProviderError } from "../ai-client";
import { setGatewayHooks, startRunBudget, endRunBudget, runBudgetStatus, addAiCallListener, RunBudgetError, recordAiCall, type AiCallRecord } from "../ai-gateway";
import { NetworkError } from "../net-error";

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const togetherReply = (content: string) => ({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
const orReply = (content: string, cost: number) => ({
  model: "z-ai/glm-5.3-flash", choices: [{ message: { content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 100, completion_tokens: 20, cost },
});

function fetchFailed(code: string, hostname: string): TypeError {
  return Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(`${code} ${hostname}`), { code, hostname, syscall: "getaddrinfo" }) });
}

beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "or-test-key-SECRET";
  process.env.TOGETHER_API_KEY = "tg-test-key-SECRET";
  setGatewayHooks({});
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  process.env = { ...ORIGINAL_ENV };
  global.fetch = ORIGINAL_FETCH;
  setGatewayHooks(null);
  endRunBudget();
  vi.restoreAllMocks();
});

describe("AI client: a request that never gets an answer", () => {
  it("retries, then fails over to the next provider, instead of dying with 'fetch failed'", async () => {
    process.env.AI_FALLBACK_MODELS = "some/serverless-model"; // a Together model configured explicitly
    const hosts: string[] = [];
    global.fetch = vi.fn().mockImplementation(async (u: string) => {
      hosts.push(new URL(u).hostname);
      if (u.includes("openrouter.ai")) throw fetchFailed("ECONNRESET", "openrouter.ai");
      return ok(togetherReply("from together"));
    }) as any;
    const p = chat([{ role: "user", content: "hi" }], { task: "scoring" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await p).toBe("from together");
    expect(hosts.filter(h => h === "openrouter.ai").length).toBeGreaterThan(1);
    // An unreachable host is not asked again for every model and chain: one model's retries, then on.
    expect(hosts.filter(h => h === "openrouter.ai").length).toBeLessThanOrEqual(5);
    expect(hosts).toContain("api.together.xyz");
  });

  it("when nothing else can answer, the error names the host and code in plain English", async () => {
    delete process.env.TOGETHER_API_KEY;
    global.fetch = vi.fn().mockImplementation(async () => { throw fetchFailed("ENOTFOUND", "openrouter.ai"); }) as any;
    const p = chat([{ role: "user", content: "hi" }], { task: "scoring" }).catch(e => e);
    await vi.advanceTimersByTimeAsync(20_000);
    const e = await p;
    expect(e).toBeInstanceOf(ProviderError);
    expect(e.message).toMatch(/OpenRouter unreachable: Could not find OpenRouter \(openrouter\.ai\)/);
    expect(e.code).toBe("ENOTFOUND");
    expect(e.message).not.toMatch(/fetch failed/);
    expect(e.message).not.toMatch(/SECRET/);
  });
});

describe("run-scoped spend cap", () => {
  it("adds up cost, then refuses further calls with a clear error", async () => {
    startRunBudget(0.01);
    const seen: AiCallRecord[] = [];
    const off = addAiCallListener(r => seen.push(r));
    global.fetch = vi.fn().mockImplementation(async () => ok(orReply("one", 0.006))) as any;

    expect(await chat([{ role: "user", content: "a" }], { task: "scoring" })).toBe("one");
    expect(await chat([{ role: "user", content: "b" }], { task: "scoring" })).toBe("one");
    // $0.012 spent of $0.01: the third call is refused before any request.
    const calls = (global.fetch as any).mock.calls.length;
    await expect(chat([{ role: "user", content: "c" }], { task: "scoring" })).rejects.toBeInstanceOf(RunBudgetError);
    expect((global.fetch as any).mock.calls.length).toBe(calls);
    const status = runBudgetStatus()!;
    expect(status.spentUsd).toBeCloseTo(0.012, 6);
    expect(status.calls).toBe(2);
    expect(status.byModel["z-ai/glm-5.3-flash"]).toBeCloseTo(0.012, 6);
    expect(seen.filter(r => r.ok)).toHaveLength(2);
    off();
    expect(endRunBudget()?.limitUsd).toBe(0.01);
    expect(runBudgetStatus()).toBeNull();
  });

  it("without a run budget nothing is capped, and a failed listener never breaks a call", () => {
    addAiCallListener(() => { throw new Error("listener bug"); });
    expect(() => recordAiCall({ at: "x", task: "t", provider: "openrouter", modelRequested: "m", modelServed: "m", promptTokens: 1, completionTokens: 1, reasoningTokens: 0, costUsd: 5, ok: true })).not.toThrow();
    expect(runBudgetStatus()).toBeNull();
  });
});

describe("routes answer in plain English with the host and code", () => {
  it("a NetworkError is a 502 naming the host and code, never 'fetch failed', and the cause is logged", async () => {
    const { errorResponse } = await import("../server/route-error");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const net = new NetworkError({ host: "api.example.test", code: "ENOTFOUND", technical: "host=api.example.test code=ENOTFOUND", plain: "Could not find api.example.test. The server has no working DNS or internet access, or the address is wrong." }, fetchFailed("ENOTFOUND", "api.example.test"));
    const res = errorResponse(net, "/api/fetch-url", "URL fetch failed");
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(body.error).toMatch(/Could not find api\.example\.test/);
    expect(body.error).not.toMatch(/fetch failed/);
    expect(body.network).toEqual({ host: "api.example.test", code: "ENOTFOUND" });
    expect(String(log.mock.calls[0][0])).toMatch(/\/api\/fetch-url failed \(network\): host=api\.example\.test code=ENOTFOUND/);
  });

  it("a raw 'fetch failed' reaching a route is still explained (the original cause is found)", async () => {
    const { errorResponse } = await import("../server/route-error");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(fetchFailed("ECONNREFUSED", "redis.internal"), "/api/x", "X failed");
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(body.error).toMatch(/redis\.internal refused the connection/);
    expect(body.network).toEqual({ host: "redis.internal", code: "ECONNREFUSED" });
  });

  it("a non-network failure keeps its own message and status", async () => {
    const { errorResponse } = await import("../server/route-error");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new Error("Schema validation failed"), "/api/x", "X failed", 422);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("Schema validation failed");
  });
});
