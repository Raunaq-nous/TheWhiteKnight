// OPENROUTER MODEL METADATA AND REASONING PLANS.
// On OpenRouter, reasoning tokens count against max_tokens. A reasoning model
// left at its default effort can spend the whole budget thinking and return
// empty content. The model list says, per model, whether reasoning is
// mandatory and which effort levels it supports:
//   "reasoning": { "mandatory": true, "supported_efforts": ["max","high","low"], ... }
// This module caches that list and turns it into a plan for one request:
//   - structured tasks: effort "none" where the model allows it, otherwise the
//     lowest supported effort;
//   - writing tasks: low effort;
//   - max_tokens = the answer's budget + a reserve for the reasoning that
//     effort can still use, so the answer always fits.
// Pure except for fetchModelMetadata (one public request, cached).

export const EFFORT_SCALE = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORT_SCALE)[number];

export type ReasoningMeta = {
  /** The model can reason at all. */
  supported: boolean;
  /** Reasoning cannot be switched off. */
  mandatory: boolean;
  /** Effort levels the model accepts; empty when the list does not say. */
  efforts: string[];
  maxCompletion?: number;
};
export type ModelMetadata = Map<string, ReasoningMeta>;

/** Tokens a model may still spend reasoning at each effort: added to the answer's budget. */
export const REASONING_RESERVE: Record<string, number> = { none: 0, minimal: 1000, low: 3000, medium: 6000, high: 12000, xhigh: 18000, max: 24000 };
// When the list says nothing about effort control: a generous fixed reserve.
const UNKNOWN_RESERVE = { structured: 3000, writing: 4000 };
export const MAX_TOKENS_CEILING = 40_000;

/** Parses OpenRouter's /models response; models it cannot read are skipped. */
export function parseModelList(body: unknown): ModelMetadata {
  const out: ModelMetadata = new Map();
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return out;
  for (const m of data as Record<string, any>[]) {
    if (!m || typeof m.id !== "string") continue;
    const r = m.reasoning && typeof m.reasoning === "object" ? m.reasoning as Record<string, any> : null;
    const params: string[] = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
    const supported = !!r || params.includes("reasoning") || params.includes("reasoning_effort");
    const efforts = Array.isArray(r?.supported_efforts) ? (r!.supported_efforts as unknown[]).filter((e): e is string => typeof e === "string") : [];
    const max = m.top_provider?.max_completion_tokens;
    out.set(m.id, { supported, mandatory: r?.mandatory === true, efforts, ...(typeof max === "number" && max > 0 ? { maxCompletion: max } : {}) });
  }
  return out;
}

export type ReasoningPlan = {
  /** Sent as { reasoning: { effort } }; undefined when the model has no effort control to set. */
  effort?: string;
  /** Tokens added to the answer's budget for reasoning. */
  reserve: number;
  /** Why, for the log. */
  basis: string;
};

const rank = (e: string) => EFFORT_SCALE.indexOf(e as Effort);
const lowestAbove = (efforts: string[], floor: Effort): string | undefined =>
  efforts.filter(e => rank(e) >= rank(floor)).sort((a, b) => rank(a) - rank(b))[0];

/**
 * The reasoning plan for one model. `meta` undefined means the model is not
 * in the list (or the list could not be fetched): nothing is assumed beyond a
 * generous reserve.
 */
export function planReasoning(meta: ReasoningMeta | undefined, kind: "structured" | "writing"): ReasoningPlan {
  if (!meta) return { reserve: UNKNOWN_RESERVE[kind], basis: "model metadata unavailable" };
  if (!meta.supported) return { reserve: 0, basis: "non-reasoning model" };
  const known = meta.efforts.filter(e => rank(e) >= 0);
  if (!known.length) return { reserve: UNKNOWN_RESERVE[kind], basis: `reasoning model, effort levels not listed${meta.mandatory ? " (mandatory)" : ""}` };

  if (kind === "structured") {
    if (!meta.mandatory && known.includes("none")) return { effort: "none", reserve: 0, basis: "structured: reasoning off" };
    const lowest = lowestAbove(known, "minimal") ?? known.sort((a, b) => rank(a) - rank(b))[0];
    return { effort: lowest, reserve: REASONING_RESERVE[lowest] ?? UNKNOWN_RESERVE.structured, basis: `structured: lowest supported effort${meta.mandatory ? " (reasoning is mandatory)" : ""}` };
  }
  // Writing: low effort, or the nearest the model offers.
  const choice = known.includes("low") ? "low" : lowestAbove(known, "minimal") ?? known.sort((a, b) => rank(a) - rank(b))[0];
  return { effort: choice, reserve: REASONING_RESERVE[choice] ?? UNKNOWN_RESERVE.writing, basis: `writing: low effort${choice === "low" ? "" : ` (nearest supported: ${choice})`}` };
}

/** max_tokens for a plan: the answer plus the reasoning reserve, within the model's and a global ceiling. */
export function budgetFor(answerTokens: number, plan: ReasoningPlan, meta?: ReasoningMeta): number {
  const want = Math.max(256, answerTokens) + plan.reserve;
  return Math.min(want, meta?.maxCompletion ?? MAX_TOKENS_CEILING, MAX_TOKENS_CEILING);
}

/**
 * The plan for the single retry after empty content (reasoning used the
 * whole budget): the next lower effort the model supports (or "none" where
 * allowed), and a larger budget. Null when nothing lower exists, in which
 * case only the budget grows.
 */
export function retryPlan(meta: ReasoningMeta | undefined, current: ReasoningPlan, answerTokens: number, usedTokens: number): { plan: ReasoningPlan; maxTokens: number } {
  let plan: ReasoningPlan = { ...current };
  if (meta?.supported) {
    const known = meta.efforts.filter(e => rank(e) >= 0);
    const here = current.effort ? rank(current.effort) : Infinity;
    const lower = known.filter(e => rank(e) < here && (e !== "none" || !meta.mandatory)).sort((a, b) => rank(b) - rank(a))[0];
    if (lower) plan = { effort: lower, reserve: REASONING_RESERVE[lower] ?? current.reserve, basis: `retry: effort lowered from ${current.effort ?? "default"} to ${lower}` };
    else plan = { ...current, basis: `retry: no lower effort available (${current.effort ?? "default"}); larger budget only` };
  } else {
    plan = { ...current, basis: "retry: larger budget" };
  }
  const grown = Math.max(answerTokens + plan.reserve, usedTokens * 2, answerTokens * 2);
  return { plan, maxTokens: Math.min(grown, meta?.maxCompletion ?? MAX_TOKENS_CEILING, MAX_TOKENS_CEILING) };
}

// ─── Fetch and cache ────────────────────────────────────────────────────────

export const MODEL_METADATA_TTL_MS = 6 * 60 * 60 * 1000;
const g = globalThis as unknown as { __careeros_or_meta?: { at: number; meta: ModelMetadata }; __careeros_or_meta_inflight?: Promise<ModelMetadata | null>; __careeros_or_meta_failed_at?: number };
const RETRY_AFTER_FAILURE_MS = 60_000;

/**
 * The model list's reasoning metadata, cached for 6 hours (and kept past
 * that when a refresh fails). Null when it has never been fetched.
 */
export async function getModelMetadata(opts: { fetchImpl?: typeof fetch; now?: number; force?: boolean } = {}): Promise<ModelMetadata | null> {
  const now = opts.now ?? Date.now();
  const hit = g.__careeros_or_meta;
  if (!opts.force && hit && now - hit.at < MODEL_METADATA_TTL_MS) return hit.meta;
  if (g.__careeros_or_meta_inflight && !opts.force) return g.__careeros_or_meta_inflight;
  // A recent failure is not retried on every call (a dead host would add its timeout to each one).
  if (!opts.force && g.__careeros_or_meta_failed_at && now - g.__careeros_or_meta_failed_at < RETRY_AFTER_FAILURE_MS) return hit?.meta ?? null;
  const f = opts.fetchImpl ?? fetch;
  const run = (async () => {
    try {
      const res = await f("https://openrouter.ai/api/v1/models", { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const meta = parseModelList(await res.json());
      if (meta.size === 0) throw new Error("empty model list");
      g.__careeros_or_meta = { at: now, meta };
      g.__careeros_or_meta_failed_at = undefined;
      return meta;
    } catch (e) {
      g.__careeros_or_meta_failed_at = now;
      console.warn(`[CareerOS AI] could not refresh OpenRouter model metadata (${(e as Error).message}); ${hit ? "using the cached copy" : "reasoning plans fall back to a generous token reserve"}`);
      return hit?.meta ?? null;
    } finally {
      g.__careeros_or_meta_inflight = undefined;
    }
  })();
  g.__careeros_or_meta_inflight = run;
  return run;
}

export function _resetModelMetadataForTesting(): void {
  g.__careeros_or_meta = undefined;
  g.__careeros_or_meta_inflight = undefined;
  g.__careeros_or_meta_failed_at = undefined;
}

/** Seeds the cache (tests, and callers that already fetched the list). */
export function _setModelMetadataForTesting(meta: ModelMetadata, at = Date.now()): void {
  g.__careeros_or_meta = { at, meta };
}
