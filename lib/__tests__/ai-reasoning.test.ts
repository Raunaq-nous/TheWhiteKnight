/**
 * Reasoning control on OpenRouter. Reasoning tokens count against max_tokens,
 * so a reasoning model left at its default effort can spend the whole budget
 * thinking and return nothing (the live failure: scoring 3000 of 3000,
 * resume selection 6000 of 6000, drafting 2000 of 2000). Metadata shapes are
 * the real ones from OpenRouter's model list. fetch is mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { chat } from "../ai-client";
import { setGatewayHooks, type AiCallRecord } from "../ai-gateway";
import {
  parseModelList, planReasoning, budgetFor, retryPlan, getModelMetadata, MODEL_METADATA_TTL_MS,
  _resetModelMetadataForTesting, _setModelMetadataForTesting, MAX_TOKENS_CEILING,
} from "../ai-models";

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

const entry = (id: string, reasoning?: Record<string, unknown>, max = 131072) => ({
  id, top_provider: { max_completion_tokens: max },
  supported_parameters: reasoning ? ["include_reasoning", "max_tokens", "reasoning", "reasoning_effort"] : ["max_tokens"],
  ...(reasoning ? { reasoning } : {}),
});
// Real shapes (OpenRouter /api/v1/models, November 2026).
const MANDATORY = { mandatory: true, default_enabled: true, supported_efforts: ["max", "high", "low"], default_effort: "max" };       // z-ai/glm-5.3-flash
const OPTIONAL = { mandatory: false, default_enabled: true, supported_efforts: ["max", "high", "low", "none"], default_effort: "high" }; // deepseek/deepseek-v4.1-flash
const MINIMAL = { mandatory: true, supported_efforts: ["minimal", "low", "medium", "high"] };
const LIST = {
  data: [
    entry("glm/mandatory", MANDATORY), entry("ds/optional", OPTIONAL), entry("m/minimal", MINIMAL),
    entry("g/unlisted-efforts", { mandatory: false }), entry("llama/plain"), entry("small/ctx", OPTIONAL, 4096),
    { id: "broken" }, { nope: 1 }, null,
  ],
};
const META = parseModelList(LIST);

function reply(content: string, o: { finish?: string; completion?: number; reasoning?: number; model?: string; cost?: number } = {}) {
  return {
    model: o.model ?? "glm/mandatory",
    choices: [{ message: { content }, finish_reason: o.finish ?? "stop" }],
    usage: { prompt_tokens: 100, completion_tokens: o.completion ?? 50, completion_tokens_details: { reasoning_tokens: o.reasoning ?? 0 }, cost: o.cost ?? 0.001 },
  };
}

let records: AiCallRecord[];
let bodies: any[];
beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "or-test-key-SECRET";
  delete process.env.TOGETHER_API_KEY;
  records = []; bodies = [];
  _resetModelMetadataForTesting();
  _setModelMetadataForTesting(META);
  setGatewayHooks({ record: r => { records.push(r); }, chains: () => ({ structured: ["glm/mandatory", "ds/optional"], writing: ["ds/optional", "glm/mandatory"], fallback: ["llama/plain"] }) });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  global.fetch = ORIGINAL_FETCH;
  setGatewayHooks(null);
  _resetModelMetadataForTesting();
  vi.restoreAllMocks();
});

describe("reading the model list", () => {
  it("reads mandatory, supported efforts and max completion, and skips entries it cannot read", () => {
    expect(META.get("glm/mandatory")).toEqual({ supported: true, mandatory: true, efforts: ["max", "high", "low"], maxCompletion: 131072 });
    expect(META.get("ds/optional")).toMatchObject({ supported: true, mandatory: false, efforts: ["max", "high", "low", "none"] });
    expect(META.get("llama/plain")).toMatchObject({ supported: false, mandatory: false, efforts: [] });
    expect(META.get("g/unlisted-efforts")).toMatchObject({ supported: true, efforts: [] });
    expect(META.size).toBe(7); // the entry with only an id is kept (nothing known about it); null and id-less entries are skipped
    expect(META.get("broken")).toMatchObject({ supported: false, efforts: [] });
    expect(parseModelList(null).size).toBe(0);
    expect(parseModelList({ data: "x" }).size).toBe(0);
  });

  it("a model with only supported_parameters 'reasoning' still counts as a reasoning model", () => {
    const m = parseModelList({ data: [{ id: "a/b", supported_parameters: ["reasoning"] }] });
    expect(m.get("a/b")).toMatchObject({ supported: true, efforts: [] });
  });
});

describe("the plan", () => {
  it("structured: effort none where the model allows it, otherwise the lowest supported effort", () => {
    expect(planReasoning(META.get("ds/optional"), "structured")).toMatchObject({ effort: "none", reserve: 0 });
    expect(planReasoning(META.get("glm/mandatory"), "structured")).toMatchObject({ effort: "low", reserve: 3000 });
    expect(planReasoning(META.get("m/minimal"), "structured")).toMatchObject({ effort: "minimal", reserve: 1000 });
    // "none" is listed but reasoning is mandatory: never ask for it.
    expect(planReasoning({ supported: true, mandatory: true, efforts: ["none", "low"] }, "structured").effort).toBe("low");
  });

  it("writing: low effort, or the nearest the model offers", () => {
    expect(planReasoning(META.get("ds/optional"), "writing")).toMatchObject({ effort: "low", reserve: 3000 });
    expect(planReasoning(META.get("glm/mandatory"), "writing")).toMatchObject({ effort: "low" });
    expect(planReasoning({ supported: true, mandatory: false, efforts: ["medium", "high", "none"] }, "writing").effort).toBe("medium");
  });

  it("non-reasoning models get no reasoning parameter and no reserve; unknown models get a generous reserve and no parameter", () => {
    expect(planReasoning(META.get("llama/plain"), "structured").effort).toBeUndefined();
    expect(planReasoning(META.get("llama/plain"), "structured").reserve).toBe(0);
    expect(planReasoning(undefined, "structured").effort).toBeUndefined();
    expect(planReasoning(undefined, "structured").reserve).toBe(3000);
    expect(planReasoning(undefined, "writing").reserve).toBe(4000);
    expect(planReasoning(META.get("g/unlisted-efforts"), "structured").effort).toBeUndefined();
    expect(planReasoning(META.get("g/unlisted-efforts"), "structured").reserve).toBe(3000);
  });

  it("max_tokens is the answer plus the reserve, within the model's limit and a global ceiling", () => {
    const low = planReasoning(META.get("glm/mandatory"), "structured");
    expect(budgetFor(3000, low, META.get("glm/mandatory"))).toBe(6000);
    expect(budgetFor(6000, low, META.get("glm/mandatory"))).toBe(9000);
    expect(budgetFor(3000, low, META.get("small/ctx"))).toBe(4096);
    expect(budgetFor(90_000, low)).toBe(MAX_TOKENS_CEILING);
  });

  it("the retry lowers effort one step (never to none when mandatory) and grows the budget", () => {
    const plan = planReasoning(META.get("ds/optional"), "writing"); // low
    const r = retryPlan(META.get("ds/optional"), plan, 2000, 4000);
    expect(r.plan.effort).toBe("none");
    expect(r.maxTokens).toBeGreaterThanOrEqual(8000);
    // Already at the lowest effort: only the budget grows.
    const lowest = planReasoning(META.get("glm/mandatory"), "structured");
    const r2 = retryPlan(META.get("glm/mandatory"), lowest, 3000, 6000);
    expect(r2.plan.effort).toBe("low");
    expect(r2.plan.basis).toMatch(/no lower effort/);
    expect(r2.maxTokens).toBe(12000);
    // From high, mandatory: down to the next lower listed effort.
    expect(retryPlan(META.get("glm/mandatory"), { effort: "high", reserve: 12000, basis: "x" }, 2000, 5000).plan.effort).toBe("low");
  });
});

describe("requests carry the plan", () => {
  it("scoring (structured) on a mandatory-reasoning model: lowest effort, and room for the answer", async () => {
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return ok(reply('{"ok":1}')); }) as any;
    expect(await chat([{ role: "user", content: "score" }], { task: "scoring", maxTokens: 3000 })).toBe('{"ok":1}');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ model: "glm/mandatory", reasoning: { effort: "low" }, max_tokens: 6000 });
    expect(bodies[0].models).toBeUndefined();
  });

  it("resume selection: 6000 for the answer plus the reserve, not 6000 total", async () => {
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return ok(reply("{}")); }) as any;
    await chat([{ role: "user", content: "rank" }], { task: "resume_selection", maxTokens: 6000 });
    expect(bodies[0].max_tokens).toBe(9000);
  });

  it("drafting (writing): low effort on a model that can switch reasoning off, answer budget plus reserve", async () => {
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return ok(reply("A letter.", { model: "ds/optional" })); }) as any;
    await chat([{ role: "user", content: "write" }], { task: "drafting", maxTokens: 2000 });
    expect(bodies[0]).toMatchObject({ model: "ds/optional", reasoning: { effort: "low" }, max_tokens: 5000 });
  });

  it("a structured task on a model that allows it turns reasoning off", async () => {
    setGatewayHooks({ record: r => { records.push(r); }, chains: () => ({ structured: ["ds/optional"] }) });
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return ok(reply("{}", { model: "ds/optional" })); }) as any;
    await chat([{ role: "user", content: "x" }], { task: "evaluator", maxTokens: 1500 });
    expect(bodies[0]).toMatchObject({ reasoning: { effort: "none" }, max_tokens: 1500 });
  });

  it("a non-reasoning model is sent no reasoning parameter", async () => {
    setGatewayHooks({ record: r => { records.push(r); }, chains: () => ({ structured: ["llama/plain"] }) });
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return ok(reply("{}", { model: "llama/plain" })); }) as any;
    await chat([{ role: "user", content: "x" }], { task: "scoring", maxTokens: 3000 });
    expect(bodies[0].reasoning).toBeUndefined();
    expect(bodies[0].max_tokens).toBe(3000);
  });

  it("logs the reasoning settings on every call, and never a key", async () => {
    const logs: string[] = [];
    vi.mocked(console.log).mockImplementation((...a: unknown[]) => { logs.push(a.join(" ")); });
    global.fetch = vi.fn().mockImplementation(async () => ok(reply("fine"))) as any;
    await chat([{ role: "user", content: "x" }], { task: "scoring", maxTokens: 3000 });
    expect(records[0].reasoning).toMatch(/^first effort=low answer=3000 reserve=3000 max_tokens=6000 finish=stop \(structured: lowest supported effort \(reasoning is mandatory\)\)$/);
    expect(logs.join("\n")).toMatch(/reasoning=\[first effort=low answer=3000/);
    expect(logs.join("\n") + JSON.stringify(records)).not.toContain("SECRET");
  });

  it("without model metadata (list unreachable) the call still goes out with a generous reserve and no reasoning parameter", async () => {
    _resetModelMetadataForTesting();
    global.fetch = vi.fn().mockImplementation(async (u: string, init: any) => {
      if (String(u).endsWith("/models")) throw new Error("blocked");
      bodies.push(JSON.parse(init.body));
      return ok(reply("ok"));
    }) as any;
    expect(await chat([{ role: "user", content: "x" }], { task: "scoring", maxTokens: 3000 })).toBe("ok");
    expect(bodies[0].reasoning).toBeUndefined();
    expect(bodies[0].max_tokens).toBe(6000);
    await chat([{ role: "user", content: "again" }], { task: "scoring", maxTokens: 3000 }); // no second list fetch within a minute
    expect((global.fetch as any).mock.calls.filter((c: any[]) => String(c[0]).endsWith("/models"))).toHaveLength(1);
  });
});

describe("empty because reasoning used the whole budget", () => {
  it("retries the SAME model once with lower effort and a larger budget, and returns that answer", async () => {
    setGatewayHooks({ record: r => { records.push(r); }, chains: () => ({ writing: ["ds/optional", "glm/mandatory"] }) });
    let n = 0;
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return ok(++n === 1 ? reply("", { model: "ds/optional", finish: "length", completion: 5000, reasoning: 5000 }) : reply("The letter.", { model: "ds/optional" }));
    }) as any;
    expect(await chat([{ role: "user", content: "write" }], { task: "drafting", maxTokens: 2000 })).toBe("The letter.");
    expect(bodies).toHaveLength(2);
    expect(bodies.map(b => b.model)).toEqual(["ds/optional", "ds/optional"]); // not failed over
    expect(bodies[0]).toMatchObject({ reasoning: { effort: "low" }, max_tokens: 5000 });
    expect(bodies[1].reasoning).toEqual({ effort: "none" });
    expect(bodies[1].max_tokens).toBeGreaterThan(5000);
    expect(records.map(r => r.ok)).toEqual([false, true]);
    expect(records[1].reasoning).toMatch(/^retry effort=none/);
  });

  it("a model whose reasoning cannot be lowered gets a larger budget on the retry", async () => {
    setGatewayHooks({ record: r => { records.push(r); }, chains: () => ({ structured: ["glm/mandatory"] }) });
    let n = 0;
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return ok(++n === 1 ? reply("", { finish: "length", completion: 6000, reasoning: 6000 }) : reply("{}"));
    }) as any;
    expect(await chat([{ role: "user", content: "x" }], { task: "scoring", maxTokens: 3000 })).toBe("{}");
    expect(bodies[0].max_tokens).toBe(6000);
    expect(bodies[1].reasoning).toEqual({ effort: "low" });
    expect(bodies[1].max_tokens).toBe(12000);
  });

  it("if the retry is empty too, the chain moves to its next model", async () => {
    setGatewayHooks({ record: r => { records.push(r); }, chains: () => ({ structured: ["glm/mandatory", "ds/optional"] }) });
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => {
      const b = JSON.parse(init.body); bodies.push(b);
      return ok(b.model === "glm/mandatory" ? reply("", { finish: "length", completion: b.max_tokens, reasoning: b.max_tokens }) : reply("answered", { model: "ds/optional" }));
    }) as any;
    expect(await chat([{ role: "user", content: "x" }], { task: "scoring", maxTokens: 3000 })).toBe("answered");
    expect(bodies.map(b => b.model)).toEqual(["glm/mandatory", "glm/mandatory", "ds/optional"]);
  });

  it("a model that returns nothing without reasoning being the cause is not retried: it hands over", async () => {
    setGatewayHooks({ record: r => { records.push(r); }, chains: () => ({ structured: ["llama/plain", "ds/optional"] }) });
    global.fetch = vi.fn().mockImplementation(async (_u: string, init: any) => {
      const b = JSON.parse(init.body); bodies.push(b);
      return ok(b.model === "llama/plain" ? reply("", { model: "llama/plain", finish: "stop", completion: 0 }) : reply("ok", { model: "ds/optional" }));
    }) as any;
    expect(await chat([{ role: "user", content: "x" }], { task: "scoring" })).toBe("ok");
    expect(bodies.map(b => b.model)).toEqual(["llama/plain", "ds/optional"]);
  });
});

describe("the metadata cache", () => {
  it("fetches the list once within 6 hours, refreshes after, and keeps the old copy when a refresh fails", async () => {
    _resetModelMetadataForTesting();
    const f = vi.fn().mockImplementation(async () => ok(LIST)) as unknown as typeof fetch;
    const a = await getModelMetadata({ fetchImpl: f, now: 1_000 });
    expect(a?.get("glm/mandatory")?.mandatory).toBe(true);
    await getModelMetadata({ fetchImpl: f, now: 1_000 + MODEL_METADATA_TTL_MS - 1 });
    expect(f).toHaveBeenCalledTimes(1);
    const failing = vi.fn().mockImplementation(async () => { throw new Error("down"); }) as unknown as typeof fetch;
    const stale = await getModelMetadata({ fetchImpl: failing, now: 1_000 + MODEL_METADATA_TTL_MS + 1 });
    expect(failing).toHaveBeenCalledTimes(1);
    expect(stale?.get("ds/optional")).toBeDefined(); // the cached copy
  });

  it("an empty or bad list is not cached as if it were real", async () => {
    _resetModelMetadataForTesting();
    const f = vi.fn().mockImplementation(async () => ok({ data: [] })) as unknown as typeof fetch;
    expect(await getModelMetadata({ fetchImpl: f })).toBeNull();
  });
});
