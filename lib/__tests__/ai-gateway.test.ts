/**
 * P0-3: the OpenRouter model gateway. fetch is mocked: no live provider is
 * ever called. Storage tests use a temporary database.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import os from "os";
import path from "path";
import fs from "fs";
import { chat, visionExtract } from "../ai-client";
import { parseModelList, _setModelMetadataForTesting, _resetModelMetadataForTesting } from "../ai-models";
import { setGatewayHooks, resolveChain, chainNameForTask, DEFAULT_CHAINS, overSpendCap, type AiCallRecord } from "../ai-gateway";

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const err = (status: number, body: unknown) => ({ ok: false, status, json: async () => body, text: async () => JSON.stringify(body) });
const orReply = (content: string, model = "z-ai/glm-5.3-flash") => ({
  model, choices: [{ message: { content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 100, completion_tokens: 20, completion_tokens_details: { reasoning_tokens: 5 }, cost: 0.0012 },
});
const togetherReply = (content: string) => ({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } });

// The reasoning metadata OpenRouter's model list reports for the default chains (real shapes, November 2026).
const entry = (id: string, reasoning?: Record<string, unknown>) => ({ id, ...(reasoning ? { reasoning, supported_parameters: ["reasoning", "max_tokens"] } : { supported_parameters: ["max_tokens"] }), top_provider: { max_completion_tokens: 131072 } });
const MODEL_LIST = {
  data: [
    entry("z-ai/glm-5.3-flash", { mandatory: true, supported_efforts: ["max", "high", "low"] }),
    entry("deepseek/deepseek-v4.1-flash", { mandatory: false, supported_efforts: ["max", "high", "low", "none"] }),
    entry("z-ai/glm-5.3", { mandatory: true, supported_efforts: ["max", "high", "low"] }),
    entry("moonshotai/kimi-k3", { mandatory: false, supported_efforts: ["max", "high", "low", "none"] }),
    entry("anthropic/claude-sonnet-5.5", { mandatory: true, supported_efforts: ["max", "xhigh", "high", "medium", "low"] }),
    entry("qwen/qwen3.8-27b", { mandatory: false, supported_efforts: ["xhigh", "medium", "low", "none"] }),
    entry("meta-llama/llama-3.3-70b-instruct"),
  ],
};

let records: AiCallRecord[];
beforeEach(() => {
  _setModelMetadataForTesting(parseModelList(MODEL_LIST));
  process.env.OPENROUTER_API_KEY = "or-test-key-SECRET";
  process.env.TOGETHER_API_KEY = "tg-test-key-SECRET";
  records = [];
  setGatewayHooks({ record: r => { records.push(r); } });
});
afterEach(() => {
  _resetModelMetadataForTesting();
  process.env = { ...ORIGINAL_ENV };
  global.fetch = ORIGINAL_FETCH;
  setGatewayHooks(null);
  vi.restoreAllMocks();
});

describe("chains", () => {
  it("structured tasks use the structured chain; writing (untasked, drafting) the writing chain; images the vision chain", () => {
    for (const t of ["scoring", "jd_extraction", "requirement_map", "resume_selection", "gap_analysis", "evaluator", "skill_extraction", "reflector"]) expect(chainNameForTask(t)).toBe("structured");
    expect(chainNameForTask(undefined)).toBe("writing");
    expect(chainNameForTask("drafting")).toBe("writing");
    expect(chainNameForTask("vision")).toBe("vision");
    expect(DEFAULT_CHAINS.structured.length).toBe(3);
    expect(DEFAULT_CHAINS.writing.length).toBe(3);
    // The fallback is a single non-reasoning OpenRouter model; Together is in no default chain.
    expect(DEFAULT_CHAINS.fallback).toEqual(["meta-llama/llama-3.3-70b-instruct"]);
    expect(JSON.stringify(DEFAULT_CHAINS)).not.toMatch(/together|deepseek-ai|Llama-3\.3-70B-Instruct-Turbo/);
  });

  it("an operator edit replaces a chain; an empty edit keeps the default", () => {
    setGatewayHooks({ chains: () => ({ writing: ["a/x", "a/x", " b/y "], structured: [] }) });
    expect(resolveChain("writing")).toEqual(["a/x", "b/y"]);
    expect(resolveChain("structured")).toEqual(DEFAULT_CHAINS.structured);
  });
});

describe("OpenRouter requests", () => {
  it("sends the task's first model with its own reasoning plan, denies data collection, and records the model that served", async () => {
    let url = ""; let body: any; let headers: any;
    global.fetch = vi.fn().mockImplementation(async (u: string, init: any) => { url = u; body = JSON.parse(init.body); headers = init.headers; return ok(orReply("hello", "deepseek/deepseek-v4.1-flash")); }) as any;
    const out = await chat([{ role: "user", content: "score" }], { task: "scoring" });
    expect(out).toBe("hello");
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(body.models).toBeUndefined(); // one request per model, each with its own plan
    expect(body.model).toBe(DEFAULT_CHAINS.structured[0]);
    expect(body.reasoning).toEqual({ effort: "low" }); // GLM Flash: reasoning is mandatory, lowest effort is "low"
    expect(body.max_tokens).toBe(2000 + 3000); // the answer plus the reasoning "low" can still use
    expect(body.provider).toEqual({ data_collection: "deny" });
    expect(body.usage).toEqual({ include: true });
    expect(headers.Authorization).toBe("Bearer or-test-key-SECRET");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ provider: "openrouter", task: "scoring", modelServed: "deepseek/deepseek-v4.1-flash", promptTokens: 100, completionTokens: 20, reasoningTokens: 5, costUsd: 0.0012, ok: true });
    expect(records[0].reasoning).toMatch(/first effort=low answer=2000 reserve=3000 max_tokens=5000/);
  });

  it("never logs or records a key", async () => {
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logs.push(a.join(" ")); });
    global.fetch = vi.fn().mockImplementation(async () => ok(orReply("x"))) as any;
    await chat([{ role: "user", content: "hi" }], { task: "evaluator" });
    expect(JSON.stringify(records) + logs.join("\n")).not.toContain("SECRET");
  });

  it("a failed model hands over to the next in its chain, then to the non-reasoning fallback chain, all on OpenRouter", async () => {
    const models: string[] = [];
    global.fetch = vi.fn().mockImplementation(async (u: string, init: any) => {
      const m = JSON.parse(init.body).model;
      models.push(m);
      return m === "meta-llama/llama-3.3-70b-instruct" ? ok(orReply("from fallback", m)) : err(402, { error: { code: 402, message: "Insufficient credits" } });
    }) as any;
    expect(await chat([{ role: "user", content: "hi" }], { task: "scoring" })).toBe("from fallback");
    expect(models).toEqual([...DEFAULT_CHAINS.structured, "meta-llama/llama-3.3-70b-instruct"]);
    expect(records.filter(r => r.provider === "openrouter" && !r.ok).length).toBeGreaterThan(0);
  });

  it("Together is never tried by default, even with a Together key; a model configured explicitly is the last resort", async () => {
    const urls: string[] = [];
    global.fetch = vi.fn().mockImplementation(async (u: string) => { urls.push(u); return u.includes("openrouter") ? err(402, { error: { message: "no credits" } }) : ok(togetherReply("from together")); }) as any;
    await expect(chat([{ role: "user", content: "hi" }], { task: "scoring" })).rejects.toThrow(/OpenRouter error 402/);
    expect(urls.some(u => u.includes("together"))).toBe(false);

    process.env.AI_FALLBACK_MODELS = "some/serverless-model";
    urls.length = 0;
    expect(await chat([{ role: "user", content: "hi" }], { task: "scoring" })).toBe("from together");
    expect(urls.at(-1)).toContain("together");
  });

  it("model_not_available and empty content (not caused by reasoning) hand over to the next model", async () => {
    for (const bad of [err(400, { error: { code: "model_not_available" } }), ok({ model: "x", choices: [{ message: { content: "" }, finish_reason: "stop" }], usage: { completion_tokens: 0 } })]) {
      const models: string[] = [];
      global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => {
        const m = JSON.parse(init.body).model;
        models.push(m);
        return models.length === 1 ? bad : ok(orReply("next one answered", m));
      }) as any;
      expect(await chat([{ role: "user", content: "hi" }], { task: "scoring" })).toBe("next one answered");
      expect(models).toEqual([DEFAULT_CHAINS.structured[0], DEFAULT_CHAINS.structured[1]]);
    }
  });

  it("without a Together key, an OpenRouter failure is the error returned", async () => {
    delete process.env.TOGETHER_API_KEY;
    global.fetch = vi.fn().mockImplementation(async () => err(402, { error: { message: "no credits" } })) as any;
    await expect(chat([{ role: "user", content: "hi" }], { task: "scoring" })).rejects.toThrow(/OpenRouter error 402/);
  });

  it("without an OpenRouter key, calls go straight to Together as before", async () => {
    delete process.env.OPENROUTER_API_KEY;
    const urls: string[] = [];
    global.fetch = vi.fn().mockImplementation(async (u: string) => { urls.push(u); return ok(togetherReply("tg")); }) as any;
    await chat([{ role: "user", content: "hi" }], { task: "scoring" });
    expect(urls).toEqual(["https://api.together.xyz/v1/chat/completions"]);
  });

  it("vision tries the OpenRouter vision chain once, then the Together vision models", async () => {
    const calls: { url: string; model: string; models?: string[] }[] = [];
    global.fetch = vi.fn().mockImplementation(async (u: string, init: any) => {
      const b = JSON.parse(init.body); calls.push({ url: u, model: b.model, models: b.models });
      return u.includes("openrouter") ? err(503, { error: "down" }) : ok(togetherReply("text"));
    }) as any;
    vi.useFakeTimers();
    const p = visionExtract("AAAA", "image/png", "read");
    await vi.runAllTimersAsync();
    expect(await p).toBe("text");
    vi.useRealTimers();
    const orCalls = calls.filter(c => c.url.includes("openrouter"));
    expect(orCalls[0].model).toBe(DEFAULT_CHAINS.vision[0]);
    expect(new Set(orCalls.map(c => c.model)).size).toBe(1); // one vision model, retried only by backoff
    expect(calls.at(-1)!.url).toContain("together");
  });
});

describe("spend guard", () => {
  it("a provider at its monthly cap is skipped and the call falls through", async () => {
    setGatewayHooks({ caps: () => ({ openrouter: 5 }), monthlySpend: p => (p === "openrouter" ? 5 : 0), record: r => { records.push(r); } });
    expect(overSpendCap("openrouter")).toBe(true);
    expect(overSpendCap("together")).toBe(false);
    const urls: string[] = [];
    process.env.AI_FALLBACK_MODELS = "some/serverless-model"; // a Together model configured explicitly
    global.fetch = vi.fn().mockImplementation(async (u: string) => { urls.push(u); return ok(togetherReply("tg")); }) as any;
    expect(await chat([{ role: "user", content: "hi" }], { task: "scoring" })).toBe("tg");
    expect(urls.every(u => !u.includes("openrouter"))).toBe(true);
  });

  it("when every provider is capped, the call fails with a clear message", async () => {
    setGatewayHooks({ caps: () => ({ openrouter: 1, together: 1 }), monthlySpend: () => 2 });
    global.fetch = vi.fn() as any;
    await expect(chat([{ role: "user", content: "hi" }], { task: "scoring" })).rejects.toThrow(/spend cap/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("no cap means no limit", () => {
    setGatewayHooks({ caps: () => ({ openrouter: null }), monthlySpend: () => 1e9 });
    expect(overSpendCap("openrouter")).toBe(false);
  });
});

describe("gateway storage (temporary database)", () => {
  let tmp: string;
  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-gw-"));
    process.env.CAREEROS_DB_PATH = path.join(tmp, "gw.db");
    const { _resetDbForTesting } = await import("../server/db");
    _resetDbForTesting();
  });

  it("records calls, sums this month's spend per provider, and lists recent calls per task", async () => {
    const { gatewayStore } = await import("../server/gateway-store");
    const base = { task: "scoring", provider: "openrouter" as const, modelRequested: "a", modelServed: "a", promptTokens: 1, completionTokens: 1, reasoningTokens: 0, ok: true };
    gatewayStore.record({ ...base, at: "2026-10-02T00:00:00.000Z", costUsd: 1.5 });
    gatewayStore.record({ ...base, at: "2026-10-03T00:00:00.000Z", costUsd: 2 });
    gatewayStore.record({ ...base, at: "2026-09-30T23:59:59.000Z", costUsd: 100 }); // last month
    gatewayStore.record({ ...base, task: "drafting", at: "2026-10-04T00:00:00.000Z", costUsd: 0.5, modelServed: "z-ai/glm-5.3" });
    expect(gatewayStore.monthlySpend("openrouter", new Date("2026-10-21T12:00:00Z"))).toBeCloseTo(4);
    const recent = gatewayStore.recentCalls(10);
    expect(Object.keys(recent).sort()).toEqual(["drafting", "scoring"]);
    expect(recent.drafting[0].modelServed).toBe("z-ai/glm-5.3");
    expect(recent.scoring.map(r => r.at)).toEqual(["2026-10-03T00:00:00.000Z", "2026-10-02T00:00:00.000Z", "2026-09-30T23:59:59.000Z"]); // newest first
  });

  it("stores sanitised chains and caps, and the registered hooks feed resolveChain and the spend guard", async () => {
    const { gatewayStore, registerGatewayHooks, sanitiseGatewaySettings } = await import("../server/gateway-store");
    expect(sanitiseGatewaySettings({ chains: { writing: ["ok/model", "bad id with spaces", ""] , bogus: ["x/y"] }, caps: { openrouter: "12", together: -1, anthropic: "" } }))
      .toEqual({ chains: { writing: ["ok/model"] }, caps: { openrouter: 12 } });
    gatewayStore.saveSettings({ chains: { structured: ["edited/one", "edited/two"] }, caps: { openrouter: 0 } });
    registerGatewayHooks();
    expect(resolveChain("structured")).toEqual(["edited/one", "edited/two"]);
    expect(overSpendCap("openrouter")).toBe(true); // cap 0
  });
});

describe("model health (behind login, cached 10 minutes)", () => {
  it("flags configured OpenRouter ids missing from the public model list, and caches for 10 minutes", async () => {
    const { probeModels, _resetModelHealthCacheForTesting, MODEL_HEALTH_TTL_MS } = await import("../server/services/model-health");
    _resetModelHealthCacheForTesting();
    delete process.env.TOGETHER_API_KEY; // no live Together probes
    const listed = [...DEFAULT_CHAINS.structured, ...DEFAULT_CHAINS.writing, ...DEFAULT_CHAINS.fallback]; // vision id missing
    const fetchImpl = vi.fn().mockImplementation(async () => ok({ data: listed.map(id => ({ id })) })) as unknown as typeof fetch;
    const r1 = await probeModels({ now: 1_000, fetchImpl });
    expect(r1.cached).toBe(false);
    expect(r1.openrouter.unknownIds).toEqual(DEFAULT_CHAINS.vision);
    expect(r1.ok).toBe(false);
    expect(JSON.stringify(r1)).not.toContain("SECRET");
    const r2 = await probeModels({ now: 1_000 + MODEL_HEALTH_TTL_MS - 1, fetchImpl });
    expect(r2.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await probeModels({ now: 1_000 + MODEL_HEALTH_TTL_MS + 1, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await probeModels({ now: 1_000 + MODEL_HEALTH_TTL_MS + 2, fetchImpl, force: true });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("an unreachable model list is reported, not treated as every id being fine", async () => {
    const { probeModels, _resetModelHealthCacheForTesting } = await import("../server/services/model-health");
    _resetModelHealthCacheForTesting();
    delete process.env.TOGETHER_API_KEY;
    const r = await probeModels({ force: true, fetchImpl: (async () => { throw new Error("blocked"); }) as unknown as typeof fetch });
    expect(r.openrouter.listReachable).toBe(false);
    expect(r.openrouter.chains.every(c => c.listed === null)).toBe(true);
    expect(r.ok).toBe(false);
  });
});
