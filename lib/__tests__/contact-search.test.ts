// E6: contact search reads keys server-side, trims them, and explains every
// provider failure in plain English. Discovery only: nothing is sent.
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  normaliseApiKey, normaliseIntegrationSettings, providerKey, providerFailureReason, runContactSearch, KEY_HAS_WHITESPACE,
  type ContactSearchProviders,
} from "../server/services/contact-search-service";

type Card = { name: string; source: "exa" | "apollo" };
const parse = {
  exa: (r: unknown) => ({ name: (r as { title: string }).title, source: "exa" as const }),
  apollo: (p: unknown) => ({ name: (p as { name: string }).name, source: "apollo" as const }),
  merge: (c: Card[]) => c,
};
const INPUT = { company: "Acme", titles: ["Head of Strategy"], numResults: 5 };

/** What Node's fetch throws when DNS fails: a bare "fetch failed" with the real cause underneath. */
function fetchFailed(code: string): Error {
  const cause = Object.assign(new Error(`getaddrinfo ${code} api.exa.ai`), { code, syscall: "getaddrinfo", hostname: "api.exa.ai" });
  return new TypeError("fetch failed", { cause });
}
const httpError = (status: number) => Object.assign(new Error(`Exa search failed (${status}): nope`), { status });

function deps(exa: () => Promise<unknown>, apollo: () => Promise<unknown> = async () => ({ people: [{ name: "Ada" }], total: 1 })): ContactSearchProviders {
  return { exa: vi.fn(exa) as never, apollo: vi.fn(apollo) as never };
}
const noEnv = {};

describe("keys: trimmed on save and on read, never taken from the browser", () => {
  it("a key with a trailing newline is trimmed on save", () => {
    const { settings, error } = normaliseIntegrationSettings({ exaApiKey: "exa_abc123\n", apolloApiKey: "  ap_xyz  ", senderName: " Me " });
    expect(error).toBeNull();
    expect(settings.exaApiKey).toBe("exa_abc123");
    expect(settings.apolloApiKey).toBe("ap_xyz");
    expect(settings.senderName).toBe("Me");
  });

  it("a key with a space or line break inside is rejected with a clear message", () => {
    expect(() => normaliseApiKey("exa_abc\n123")).toThrow(KEY_HAS_WHITESPACE);
    const { error } = normaliseIntegrationSettings({ exaApiKey: "exa abc" });
    expect(error).toBe(`exaApiKey: ${KEY_HAS_WHITESPACE}`);
  });

  it("is trimmed on read too, and falls back to the server environment", () => {
    expect(providerKey("exa", { exaApiKey: "exa_saved\r\n" }, noEnv)).toEqual({ key: "exa_saved", from: "settings", problem: null });
    expect(providerKey("exa", {}, { EXA_API_KEY: " exa_env \n" })).toEqual({ key: "exa_env", from: "environment", problem: null });
    expect(providerKey("apollo", {}, noEnv)).toEqual({ key: null, from: null, problem: null });
  });

  it("the route ignores keys in the request body and reads the saved settings server-side", () => {
    const route = fs.readFileSync(path.join(__dirname, "../../app/api/contacts/search/route.ts"), "utf-8");
    expect(route).not.toMatch(/body\.(exaApiKey|apolloApiKey)|\{[^}]*exaApiKey[^}]*\}\s*=\s*body/);
    expect(route).toContain("withOwnerSearchKeys(session.email)");
    const service = fs.readFileSync(path.join(__dirname, "../server/services/contact-search-service.ts"), "utf-8");
    expect(service.slice(service.indexOf("export function withOwnerSearchKeys"))).toContain("settingsRepo.getIntegrationSettings(email)");
    const panel = fs.readFileSync(path.join(__dirname, "../../app/contacts-panel.tsx"), "utf-8");
    expect(panel).not.toMatch(/exaApiKey|apolloApiKey/);
  });
});

describe("plain reasons per provider", () => {
  it("ENOTFOUND renders as \"couldn't reach Exa\"", () => {
    expect(providerFailureReason("exa", fetchFailed("ENOTFOUND")).reason).toBe("couldn't reach Exa");
  });
  it("ECONNREFUSED, ETIMEDOUT and UND_ERR_CONNECT_TIMEOUT are also \"couldn't reach\"", () => {
    for (const code of ["ECONNREFUSED", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"]) {
      expect(providerFailureReason("apollo", fetchFailed(code)).reason, code).toBe("couldn't reach Apollo");
    }
  });
  it("401, 403, 402 and 429 each have their own reason", () => {
    expect(providerFailureReason("exa", httpError(401)).reason).toBe("the key was rejected");
    expect(providerFailureReason("exa", httpError(403)).reason).toBe("the plan doesn't include API access");
    expect(providerFailureReason("exa", httpError(402)).reason).toBe("out of credit");
    expect(providerFailureReason("exa", httpError(429)).reason).toBe("rate limited; try again shortly");
  });
  it("an invalid header value says the saved key has a space or line break", () => {
    const e = new TypeError("Headers.append: \"exa_abc\n123\" is an invalid header value.");
    expect(providerFailureReason("exa", e).reason).toBe(KEY_HAS_WHITESPACE);
  });
});

describe("runContactSearch", () => {
  it("no keys renders the configure message, and is not a 200", async () => {
    const r = await runContactSearch<Card>(INPUT, {}, parse, deps(async () => []), noEnv);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("Contact search is not set up. Add an Exa API key or an Apollo API key in Settings → Integrations.");
  });

  it("returns 200 when at least one provider ran, with the other's plain reason and a [CareerOS net] log line", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runContactSearch<Card>(INPUT, { exaApiKey: "exa_k", apolloApiKey: "ap_k" }, parse, deps(async () => { throw fetchFailed("ENOTFOUND"); }), noEnv);
    expect(r.status).toBe(200);
    expect(r.body.contacts).toEqual([{ name: "Ada", source: "apollo" }]);
    expect(r.body.errors).toEqual(["Exa: couldn't reach Exa"]);
    expect(r.body.providers.find(p => p.provider === "apollo")).toMatchObject({ ran: true, found: 1 });
    expect(log.mock.calls.map(c => String(c[0])).join("\n")).toMatch(/\[CareerOS net\] contact search provider=exa host=api\.exa\.ai code=ENOTFOUND/);
    expect(log.mock.calls.map(c => String(c[0])).join("\n")).not.toContain("exa_k");
    log.mockRestore();
  });

  it("401 renders as \"the key was rejected\"; with no provider running it is not a 200", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runContactSearch<Card>(INPUT, { exaApiKey: "exa_k" }, parse, deps(async () => { throw httpError(401); }), noEnv);
    expect(r.status).toBe(502);
    expect(r.body.error).toContain("Exa: the key was rejected");
  });

  it("a saved key with a line break inside is reported, not sent", async () => {
    const exa = vi.fn(async () => []);
    const r = await runContactSearch<Card>(INPUT, { exaApiKey: "exa_a\nb" }, parse, { exa: exa as never, apollo: vi.fn() as never }, noEnv);
    expect(exa).not.toHaveBeenCalled();
    expect(r.status).toBe(400);
    expect(r.body.error).toContain(KEY_HAS_WHITESPACE);
  });

  it("no response ever contains \"fetch failed\"", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cases = [fetchFailed("ENOTFOUND"), fetchFailed("ECONNREFUSED"), new TypeError("fetch failed"), httpError(500), new Error("boom")];
    for (const err of cases) {
      const r = await runContactSearch<Card>(INPUT, { exaApiKey: "exa_k", apolloApiKey: "ap_k" }, parse, deps(async () => { throw err; }, async () => { throw err; }), noEnv);
      expect(JSON.stringify(r.body)).not.toMatch(/fetch failed/i);
    }
  });
});

describe("item 5: no page sends an Exa or Adzuna key; the routes read them server-side", () => {
  const read = (p: string) => fs.readFileSync(path.join(__dirname, "../..", p), "utf-8");
  it("the batch page and every other caller stop sending keys from the browser", () => {
    for (const page of ["app/batch/page.tsx", "app/form-qa-section.tsx", "app/ingest/page.tsx", "app/application/page.tsx", "app/contacts-panel.tsx"]) {
      expect(read(page), page).not.toMatch(/exaApiKey|adzunaAppKey|adzunaAppId|apolloApiKey/);
    }
  });
  it("the scan, fetch-url and research routes take the key from saved settings or the environment, never the body", () => {
    const scan = read("app/api/scan/jobs/route.ts");
    expect(scan).toContain("settingsRepo.getIntegrationSettings(session.email)");
    expect(scan).toContain("exaApiKey: exa.key ?? undefined");
    for (const route of ["app/api/fetch-url/route.ts", "app/api/research-company/route.ts"]) {
      const src = read(route);
      expect(src, route).toContain("await exaKeyForRequest()");
      expect(src, route).not.toMatch(/\{[^}]*exaApiKey[^}]*\}\s*=\s*await req\.json/);
    }
  });
});
