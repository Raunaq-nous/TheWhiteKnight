import "server-only";
// CONTACT SEARCH (discovery only: nothing is sent to anyone).
//   - Keys are read server-side only: the person's saved integration
//     settings first, else the server environment (EXA_API_KEY,
//     APOLLO_API_KEY). Keys sent from the browser are ignored.
//   - Keys are trimmed on save and on read; a key with a space or line break
//     inside it is rejected with a plain message instead of failing inside
//     fetch.
//   - Each provider that fails gets ONE plain-English reason, and a
//     `[CareerOS net]` log line with the host and code (never the key).
//   - The route answers 200 only when at least one provider ran.

import { mayUse } from "../source-terms";
import { exaPeopleSearch } from "../../exa-client";
import { apolloPeopleSearch } from "../../apollo-client";
import { settingsRepo } from "../repositories";
import { describeNetworkError } from "../../net-error";
import type { IntegrationSettings } from "../../integration-settings";

export type Provider = "exa" | "apollo";
export const PROVIDER_LABEL: Record<Provider, string> = { exa: "Exa", apollo: "Apollo" };
const PROVIDER_HOST: Record<Provider, string> = { exa: "api.exa.ai", apollo: "api.apollo.io" };
const PROVIDER_KEY_FIELD: Record<Provider, keyof IntegrationSettings> = { exa: "exaApiKey", apollo: "apolloApiKey" };
const PROVIDER_ENV: Record<Provider, string> = { exa: "EXA_API_KEY", apollo: "APOLLO_API_KEY" };

export const KEY_HAS_WHITESPACE = "the saved key contains a space or line break; paste it again";

/** A key as stored: trimmed. Null when empty. Throws a plain message when a space or line break is inside it. */
export function normaliseApiKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim();
  if (!key) return null;
  if (/\s/.test(key)) throw new KeyFormatError(KEY_HAS_WHITESPACE);
  return key;
}

export class KeyFormatError extends Error {
  constructor(message: string) { super(message); this.name = "KeyFormatError"; }
}

/** Every *ApiKey / *AppKey / token-like field of integration settings, trimmed; the first malformed one is reported by field. */
export function normaliseIntegrationSettings(s: IntegrationSettings): { settings: IntegrationSettings; error: string | null } {
  const out: Record<string, unknown> = { ...s };
  let error: string | null = null;
  for (const [field, value] of Object.entries(s)) {
    if (typeof value !== "string") continue;
    if (!/(ApiKey|AppKey|AppId|Token)$/.test(field)) { out[field] = value.trim(); continue; }
    try {
      out[field] = normaliseApiKey(value) ?? "";
    } catch (e) {
      error = error ?? `${field}: ${(e as Error).message}`;
    }
  }
  return { settings: out as IntegrationSettings, error };
}

export type KeySource = { key: string | null; from: "settings" | "environment" | null; problem: string | null };

/** The key for a provider: saved settings first, then the environment. Trimmed; a malformed key is a problem, not a key. */
export function providerKey(provider: Provider, saved: IntegrationSettings, env: Record<string, string | undefined> = process.env): KeySource {
  const candidates: [unknown, "settings" | "environment"][] = [[saved[PROVIDER_KEY_FIELD[provider]], "settings"], [env[PROVIDER_ENV[provider]], "environment"]];
  for (const [raw, from] of candidates) {
    try {
      const key = normaliseApiKey(raw);
      if (key) return { key, from, problem: null };
    } catch (e) {
      return { key: null, from, problem: (e as Error).message };
    }
  }
  return { key: null, from: null, problem: null };
}

/** An HTTP error from a provider, with its status. */
export class ProviderHttpError extends Error {
  constructor(readonly provider: Provider, readonly status: number, detail: string) {
    super(`${PROVIDER_LABEL[provider]} answered ${status}: ${detail.slice(0, 200)}`);
    this.name = "ProviderHttpError";
  }
}

const UNREACHABLE = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "EHOSTUNREACH", "ENETUNREACH", "ECONNRESET"]);

/** One plain reason for a provider failure, plus the code for the log line. */
export function providerFailureReason(provider: Provider, err: unknown): { reason: string; code: string } {
  const name = PROVIDER_LABEL[provider];
  const status = err instanceof ProviderHttpError ? err.status : (err as { status?: unknown })?.status;
  if (typeof status === "number") {
    if (status === 401) return { reason: "the key was rejected", code: "401" };
    if (status === 403) return { reason: "the plan doesn't include API access", code: "403" };
    if (status === 402) return { reason: "out of credit", code: "402" };
    if (status === 429) return { reason: "rate limited; try again shortly", code: "429" };
    return { reason: `${name} answered with an error (HTTP ${status})`, code: String(status) };
  }
  const message = err instanceof Error ? err.message : String(err ?? "");
  if (err instanceof KeyFormatError || /invalid header value|Invalid character in header/i.test(message)) {
    return { reason: KEY_HAS_WHITESPACE, code: "invalid_header_value" };
  }
  const net = describeNetworkError(err, `https://${PROVIDER_HOST[provider]}/`);
  if (net) {
    const code = net.code ?? (/time/i.test(net.technical) ? "ETIMEDOUT" : "network");
    if (!net.code || UNREACHABLE.has(net.code) || /TIMEOUT/.test(net.code)) return { reason: `couldn't reach ${name}`, code };
    return { reason: `couldn't reach ${name} (${net.code})`, code };
  }
  return { reason: `${name} search failed`, code: "error" };
}

export type ContactSearchProviders = {
  exa: typeof exaPeopleSearch;
  apollo: typeof apolloPeopleSearch;
};

export type ProviderOutcome = { provider: Provider; ran: boolean; found: number; reason: string | null; keyFrom: KeySource["from"] };

export type ContactSearchResult<T> = {
  status: number;
  body: {
    contacts?: T[];
    providers: ProviderOutcome[];
    /** One line per provider that did not run, e.g. "Exa: couldn't reach Exa". */
    errors?: string[];
    error?: string;
  };
};

export type ContactSearchInput = { company: string; titles: string[]; location?: string; numResults: number };

/** Runs every configured provider; never sends anything. */
export async function runContactSearch<T>(
  input: ContactSearchInput,
  saved: IntegrationSettings,
  parse: { exa: (r: unknown) => T | null; apollo: (p: unknown) => T | null; merge: (cards: T[]) => T[] },
  deps: ContactSearchProviders = { exa: exaPeopleSearch, apollo: apolloPeopleSearch },
  env: Record<string, string | undefined> = process.env,
): Promise<ContactSearchResult<T>> {
  const keys = { exa: providerKey("exa", saved, env), apollo: providerKey("apollo", saved, env) };
  const outcomes: ProviderOutcome[] = [];
  const cards: T[] = [];

  if (!keys.exa.key && !keys.apollo.key) {
    const problems = (["exa", "apollo"] as Provider[]).filter(p => keys[p].problem).map(p => `${PROVIDER_LABEL[p]}: ${keys[p].problem}`);
    const error = problems.length
      ? `Contact search could not run. ${problems.join(". ")}. Fix it in Settings → Integrations.`
      : "Contact search is not set up. Add an Exa API key or an Apollo API key in Settings → Integrations.";
    for (const p of ["exa", "apollo"] as Provider[]) outcomes.push({ provider: p, ran: false, found: 0, reason: keys[p].problem ?? "no key configured", keyFrom: null });
    return { status: 400, body: { error, providers: outcomes, errors: problems.length ? problems : undefined } };
  }

  for (const provider of ["exa", "apollo"] as Provider[]) {
    const k = keys[provider];
    if (!k.key) {
      outcomes.push({ provider, ran: false, found: 0, reason: k.problem ?? "no key configured", keyFrom: null });
      continue;
    }
    try {
      let found: T[];
      if (provider === "exa") {
        const results = await deps.exa(k.key, input.company, input.titles, input.location, input.numResults);
        found = results.map(r => parse.exa(r)).filter((c): c is NonNullable<typeof c> => c !== null) as T[];
      } else {
        const result = await deps.apollo(k.key, {
          organizationName: input.company, personTitles: input.titles,
          personLocations: input.location ? [input.location] : undefined, perPage: Math.min(input.numResults, 25),
        });
        found = result.people.map(p => parse.apollo(p)).filter((c): c is NonNullable<typeof c> => c !== null) as T[];
      }
      cards.push(...found);
      outcomes.push({ provider, ran: true, found: found.length, reason: null, keyFrom: k.from });
    } catch (e) {
      const { reason, code } = providerFailureReason(provider, e);
      console.error(`[CareerOS net] contact search provider=${provider} host=${PROVIDER_HOST[provider]} code=${code}`);
      outcomes.push({ provider, ran: false, found: 0, reason, keyFrom: k.from });
    }
  }

  const errors = outcomes.filter(o => !o.ran && o.reason !== "no key configured").map(o => `${PROVIDER_LABEL[o.provider]}: ${o.reason}`);
  if (!outcomes.some(o => o.ran)) {
    return { status: 502, body: { error: `Contact search could not run. ${errors.join(". ")}.`, providers: outcomes, errors } };
  }
  return { status: 200, body: { contacts: parse.merge(cards), providers: outcomes, errors: errors.length ? errors : undefined } };
}

/**
 * The Exa key for the signed-in person's request, read server-side (saved
 * settings, else EXA_API_KEY). Every route that calls Exa uses this; keys
 * sent from the browser are ignored.
 */
export async function exaKeyForRequest(): Promise<string | null> {
  const { getSession } = await import("../../session");
  const session = await getSession();
  const saved = session ? settingsRepo.getIntegrationSettings(session.email) : {};
  const own = providerKey("exa", saved).key;
  if (own || !session) return own;
  return mayUse("exa", session.email) ? ownerKey("exa") : null;
}

/** The owner's own saved search key, shared with invited people within their daily allowance (lib/server/usage.ts). Never the sending key. */
export function ownerKey(provider: Provider): string | null {
  const owner = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  return owner ? providerKey(provider, settingsRepo.getIntegrationSettings(owner)).key : null;
}

/** This person's integration settings, with the owner's search keys where they have none. */
export function withOwnerSearchKeys(email: string): IntegrationSettings {
  const mine = settingsRepo.getIntegrationSettings(email);
  return { ...mine, exaApiKey: mine.exaApiKey || (mayUse("exa", email) && ownerKey("exa")) || undefined, apolloApiKey: mine.apolloApiKey || (mayUse("apollo", email) && ownerKey("apollo")) || undefined };
}

/** Their own key pays for their own searches: no plan and no allowance is asked for. */
export function hasOwnSearchKey(email: string): boolean { const mine = settingsRepo.getIntegrationSettings(email); return !!providerKey("exa", mine).key && providerKey("exa", mine).key !== process.env.EXA_API_KEY?.trim() || !!mine.apolloApiKey; }
