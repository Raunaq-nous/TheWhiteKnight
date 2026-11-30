/**
 * The one-time cleanup of saved model settings that name a model that is no
 * longer available, and the health check scope (only models in a configured
 * chain, plus Together models configured explicitly).
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import os from "os";
import path from "path";
import fs from "fs";
import { _resetDbForTesting, getDb } from "../server/db";
import { settingsRepo } from "../server/repositories/settings-repo";
import { clearUnavailableModelSettings, MIGRATION_KEY } from "../server/model-settings-migration";
import type { ModelProbe } from "../ai-client";

const ORIGINAL_ENV = { ...process.env };
let n = 0;
beforeEach(() => {
  process.env.CAREEROS_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "careeros-mig-")), `m-${++n}.db`);
  _resetDbForTesting();
});
afterEach(() => { process.env = { ...ORIGINAL_ENV }; vi.restoreAllMocks(); });
afterAll(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; });

const probeFor = (map: Record<string, ModelProbe["status"]>) =>
  vi.fn(async (model: string): Promise<ModelProbe> => ({ model, status: map[model] ?? "serverless", ...(map[model] === "not-serverless" ? { code: "model_not_available" } : {}) }));
const saved = (email: string) => (getDb().prepare("SELECT data FROM singletons WHERE user_email = ? AND key = 'model_settings'").get(email) as { data: string } | undefined)?.data;

describe("clearUnavailableModelSettings", () => {
  it("clears the DeepSeek-V4-Pro setting (known) and any Together model Together refuses, logs each, and keeps the rest", async () => {
    settingsRepo.saveModelSettings("a@x", { provider: "together", model: "deepseek-ai/DeepSeek-V4-Pro" });
    settingsRepo.saveModelSettings("b@x", { provider: "together", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo" });
    settingsRepo.saveModelSettings("c@x", { provider: "together", model: "acme/still-serverless" });
    settingsRepo.saveModelSettings("d@x", { provider: "anthropic", model: "claude-opus-4-7", apiKey: "sk-ant-keep-me" });
    const probe = probeFor({ "meta-llama/Llama-3.3-70B-Instruct-Turbo": "not-serverless" });
    const logs: string[] = [];

    const r = await clearUnavailableModelSettings({ probe, log: l => logs.push(l), hasTogetherKey: true });

    expect(r.cleared.map(c => `${c.userEmail}:${c.model}`)).toEqual(["a@x:deepseek-ai/DeepSeek-V4-Pro", "b@x:meta-llama/Llama-3.3-70B-Instruct-Turbo"]);
    expect(saved("a@x")).toBeUndefined();
    expect(saved("b@x")).toBeUndefined();
    expect(saved("c@x")).toContain("acme/still-serverless");
    expect(saved("d@x")).toContain("claude-opus-4-7"); // someone's own provider and key are never judged
    expect(probe).not.toHaveBeenCalledWith("deepseek-ai/DeepSeek-V4-Pro"); // known: no request spent
    expect(probe).not.toHaveBeenCalledWith("claude-opus-4-7");
    expect(logs.filter(l => /cleared saved model setting/.test(l))).toHaveLength(2);
    expect(logs.join("\n")).toMatch(/a@x: together deepseek-ai\/DeepSeek-V4-Pro \(known to need a dedicated endpoint\)/);
    expect(logs.join("\n")).toMatch(/b@x: together meta-llama\/Llama-3\.3-70B-Instruct-Turbo \(Together refuses it as non-serverless \(model_not_available\)\)/);
    expect(logs.join("\n")).not.toContain("sk-ant-keep-me");
    // The cleared user gets the default again.
    expect(settingsRepo.getModelSettings("a@x").provider).toBe("together");
  });

  it("runs once: a second start does nothing", async () => {
    settingsRepo.saveModelSettings("a@x", { provider: "together", model: "deepseek-ai/DeepSeek-V4-Pro" });
    await clearUnavailableModelSettings({ probe: probeFor({}), log: () => {}, hasTogetherKey: true });
    const marker = getDb().prepare("SELECT data FROM singletons WHERE user_email = '__migrations__' AND key = ?").get(MIGRATION_KEY) as { data: string };
    expect(JSON.parse(marker.data).cleared).toEqual([{ user: "a@x", model: "deepseek-ai/DeepSeek-V4-Pro", reason: "known to need a dedicated endpoint" }]);

    settingsRepo.saveModelSettings("late@x", { provider: "together", model: "deepseek-ai/DeepSeek-V4-Pro" });
    const again = await clearUnavailableModelSettings({ probe: probeFor({}), log: () => {}, hasTogetherKey: true });
    expect(again.alreadyDone).toBe(true);
    expect(saved("late@x")).toBeDefined();
  });

  it("an outage while checking keeps the setting and tries again at the next start (not marked done)", async () => {
    settingsRepo.saveModelSettings("c@x", { provider: "together", model: "acme/maybe" });
    const logs: string[] = [];
    const r = await clearUnavailableModelSettings({ probe: probeFor({ "acme/maybe": "error" }), log: l => logs.push(l), hasTogetherKey: true });
    expect(r.cleared).toEqual([]);
    expect(r.inconclusive).toHaveLength(1);
    expect(saved("c@x")).toBeDefined();
    expect(logs.join("\n")).toMatch(/kept saved model setting for c@x/);
    expect((await clearUnavailableModelSettings({ probe: probeFor({ "acme/maybe": "not-serverless" }), log: () => {}, hasTogetherKey: true })).cleared).toHaveLength(1);
  });

  it("without a Together key only the known models are cleared; the rest wait", async () => {
    settingsRepo.saveModelSettings("a@x", { provider: "together", model: "deepseek-ai/DeepSeek-V4-Pro" });
    settingsRepo.saveModelSettings("b@x", { provider: "together", model: "acme/unknown" });
    const probe = probeFor({});
    const r = await clearUnavailableModelSettings({ probe, log: () => {}, hasTogetherKey: false });
    expect(r.cleared.map(c => c.userEmail)).toEqual(["a@x"]);
    expect(r.inconclusive.map(c => c.userEmail)).toEqual(["b@x"]);
    expect(probe).not.toHaveBeenCalled();
  });

  it("nothing saved means nothing to clear, and it is recorded as done", async () => {
    const r = await clearUnavailableModelSettings({ probe: probeFor({}), log: () => {}, hasTogetherKey: true });
    expect(r).toEqual({ alreadyDone: false, cleared: [], inconclusive: [] });
    expect((await clearUnavailableModelSettings({ probe: probeFor({}), log: () => {} })).alreadyDone).toBe(true);
  });
});

describe("the health check looks only at models that are actually configured", () => {
  const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

  it("a stale saved setting and the built-in Together defaults are not checked; every chain id is, including the fallback chain", async () => {
    const { probeModels, _resetModelHealthCacheForTesting } = await import("../server/services/model-health");
    const { DEFAULT_CHAINS } = await import("../ai-gateway");
    _resetModelHealthCacheForTesting();
    process.env.TOGETHER_API_KEY = "tg-key";
    for (const k of ["AI_MODEL", "AI_MODEL_SCORING", "AI_FALLBACK_MODELS"]) delete process.env[k];
    settingsRepo.saveModelSettings("a@x", { provider: "together", model: "deepseek-ai/DeepSeek-V4-Pro" }); // saved, but changes no call
    const together = vi.fn();
    const orig = global.fetch;
    global.fetch = together as unknown as typeof fetch;
    const all = Object.values(DEFAULT_CHAINS).flat();
    const r = await probeModels({ force: true, fetchImpl: (async () => ok({ data: all.map(id => ({ id })) })) as unknown as typeof fetch });
    global.fetch = orig;

    expect(r.together.models).toEqual([]);
    expect(r.together.nonServerlessModels).toEqual([]);
    expect(together).not.toHaveBeenCalled(); // no Together request at all
    expect(r.openrouter.chains.map(c => c.chain)).toContain("fallback");
    expect(r.openrouter.unknownIds).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("a Together model configured explicitly is probed, and flagged by name when it is not serverless", async () => {
    const { probeModels, _resetModelHealthCacheForTesting } = await import("../server/services/model-health");
    const { DEFAULT_CHAINS } = await import("../ai-gateway");
    _resetModelHealthCacheForTesting();
    process.env.TOGETHER_API_KEY = "tg-key";
    process.env.AI_FALLBACK_MODELS = "acme/dedicated-only";
    const orig = global.fetch;
    global.fetch = (async () => ({ ok: false, status: 400, text: async () => '{"error":{"code":"model_not_available"}}' })) as unknown as typeof fetch;
    const r = await probeModels({ force: true, fetchImpl: (async () => ok({ data: Object.values(DEFAULT_CHAINS).flat().map(id => ({ id })) })) as unknown as typeof fetch });
    global.fetch = orig;
    expect(r.together.nonServerlessModels).toEqual(["acme/dedicated-only"]);
    expect(r.ok).toBe(false);
  });
});
