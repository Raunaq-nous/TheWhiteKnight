import "server-only";
// Are the configured provider keys accepted? One cheap, free, read-only
// request per provider that has a key (no tokens spent, no quota used).
// Complements model-health.ts (are the model ids real and serverless).
// Returns names and verdicts only: never a key value.

import { describeNetworkError } from "../../net-error";

export type KeyCheck = {
  name: string;
  /** Where the key lives: an env var name, or "settings" for a per-user key. */
  where: string;
  valid: boolean | null; // null: not probed or inconclusive
  detail: string;
};

type Probe = { name: string; where: string; url: string; headers: Record<string, string>; okDetail?: string };

async function probe(p: Probe, f: typeof fetch): Promise<KeyCheck> {
  try {
    const res = await f(p.url, { headers: p.headers, signal: AbortSignal.timeout(15_000) });
    if (res.ok) return { name: p.name, where: p.where, valid: true, detail: p.okDetail ?? `accepted (HTTP ${res.status})` };
    const body = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403) {
      // Resend: a send-only key is valid for sending but may not list domains.
      if (/restricted_api_key/.test(body)) return { name: p.name, where: p.where, valid: true, detail: "accepted (send-only key)" };
      return { name: p.name, where: p.where, valid: false, detail: `rejected by the provider (HTTP ${res.status}); the key is wrong, revoked or expired` };
    }
    return { name: p.name, where: p.where, valid: null, detail: `inconclusive (HTTP ${res.status})` };
  } catch (e) {
    const net = describeNetworkError(e, p.url);
    return { name: p.name, where: p.where, valid: null, detail: net ? `${net.plain}${net.code ? ` [${net.code}]` : ""}` : `probe failed: ${(e as Error).message}` };
  }
}

export type KeyHealthInput = {
  env?: Record<string, string | undefined>;
  /** Per-user keys saved in Settings (checked when present). */
  userKeys?: { modelProvider?: string; modelApiKey?: string; resendApiKey?: string };
  fetchImpl?: typeof fetch;
};

const NOT_PROBED = "configured; not probed (a probe would use free-tier quota)";

export async function checkProviderKeys(input: KeyHealthInput = {}): Promise<KeyCheck[]> {
  const env = input.env ?? process.env;
  const f = input.fetchImpl ?? fetch;
  const probes: Probe[] = [];
  const out: KeyCheck[] = [];
  const bearer = (k: string) => ({ Authorization: `Bearer ${k}` });

  if (env.OPENROUTER_API_KEY) probes.push({ name: "OpenRouter", where: "OPENROUTER_API_KEY", url: "https://openrouter.ai/api/v1/auth/key", headers: bearer(env.OPENROUTER_API_KEY) });
  if (env.TOGETHER_API_KEY) probes.push({ name: "Together AI", where: "TOGETHER_API_KEY", url: "https://api.together.xyz/v1/models", headers: bearer(env.TOGETHER_API_KEY) });
  const redisUrl = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (redisUrl && redisToken) probes.push({ name: "Upstash Redis (accounts)", where: "UPSTASH_REDIS_REST_TOKEN", url: `${redisUrl.replace(/\/$/, "")}/ping`, headers: bearer(redisToken), okDetail: "accepted (PONG)" });
  if (env.SERPAPI_API_KEY) probes.push({ name: "SerpAPI", where: "SERPAPI_API_KEY", url: `https://serpapi.com/account.json?api_key=${encodeURIComponent(env.SERPAPI_API_KEY)}`, headers: {} });

  const u = input.userKeys;
  if (u?.modelApiKey && u.modelProvider === "anthropic") probes.push({ name: "Anthropic (your own key)", where: "settings", url: "https://api.anthropic.com/v1/models", headers: { "x-api-key": u.modelApiKey, "anthropic-version": "2023-06-01" } });
  if (u?.modelApiKey && u.modelProvider === "openai") probes.push({ name: "OpenAI (your own key)", where: "settings", url: "https://api.openai.com/v1/models", headers: bearer(u.modelApiKey) });
  if (u?.resendApiKey) probes.push({ name: "Resend", where: "settings", url: "https://api.resend.com/domains", headers: bearer(u.resendApiKey) });

  out.push(...await Promise.all(probes.map(p => probe(p, f))));

  for (const [name, where] of [["JSearch", "JSEARCH_API_KEY"], ["TheirStack", "THEIRSTACK_API_KEY"], ["JobsPipe", "JOBSPIPE_API_KEY"], ["Jina Reader", "JINA_API_KEY"]] as const) {
    if (env[where]) out.push({ name, where, valid: null, detail: NOT_PROBED });
  }
  return out;
}

/** Setting names the app needs (and optional ones worth knowing about), with whether each is present. Names only. */
export function requiredSettings(env: Record<string, string | undefined> = process.env): { name: string; present: boolean; required: boolean; note?: string }[] {
  const has = (...names: string[]) => names.some(n => !!env[n]);
  return [
    { name: "SESSION_SECRET", present: has("SESSION_SECRET"), required: true, note: "signs login sessions" },
    { name: "UPSTASH_REDIS_REST_URL (or KV_REST_API_URL)", present: has("UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"), required: true, note: "accounts and invite codes" },
    { name: "UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_TOKEN)", present: has("UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_TOKEN"), required: true, note: "accounts and invite codes" },
    { name: "OPENROUTER_API_KEY or TOGETHER_API_KEY", present: has("OPENROUTER_API_KEY", "TOGETHER_API_KEY"), required: true, note: "at least one model provider" },
    { name: "ADMIN_EMAIL", present: has("ADMIN_EMAIL"), required: false, note: "operator notifications" },
    { name: "NEXT_PUBLIC_APP_URL", present: has("NEXT_PUBLIC_APP_URL"), required: false, note: "links in notification emails" },
    { name: "CAREEROS_DB_PATH", present: has("CAREEROS_DB_PATH"), required: false, note: "defaults to private/careeros.db" },
  ];
}
