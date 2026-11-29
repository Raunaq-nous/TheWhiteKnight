// Network failures: the real cause (host and code) is found under "fetch
// failed", said in plain English, and surfaced by routes and the AI client.
import { describe, it, expect, vi, afterEach } from "vitest";
import { describeNetworkError, plainErrorMessage, NetworkError, installFetchDiagnostics, hostOf } from "../net-error";

function fetchFailed(code: string, hostname: string, extra: Record<string, unknown> = {}): TypeError {
  const cause = Object.assign(new Error(`getaddrinfo ${code} ${hostname}`), { code, hostname, syscall: "getaddrinfo", ...extra });
  return Object.assign(new TypeError("fetch failed"), { cause });
}

describe("describeNetworkError", () => {
  it("names the host and code behind a bare 'fetch failed'", () => {
    const info = describeNetworkError(fetchFailed("ENOTFOUND", "us1-fake-12345.upstash.io"));
    expect(info).toMatchObject({ host: "us1-fake-12345.upstash.io", code: "ENOTFOUND" });
    expect(info!.plain).toMatch(/login database \(Upstash\)/);
    expect(info!.plain).toMatch(/DNS|internet/);
    expect(info!.plain).not.toMatch(/fetch failed/);
  });

  it("covers refused, timeout, reset and certificate causes", () => {
    expect(describeNetworkError(fetchFailed("ECONNREFUSED", "127.0.0.1"))!.plain).toMatch(/refused/);
    expect(describeNetworkError(fetchFailed("UND_ERR_CONNECT_TIMEOUT", "openrouter.ai"))!.plain).toMatch(/OpenRouter .* did not answer in time/);
    expect(describeNetworkError(fetchFailed("ECONNRESET", "api.together.xyz"))!.plain).toMatch(/cut off/);
    expect(describeNetworkError(fetchFailed("CERT_HAS_EXPIRED", "example.com"))!.plain).toMatch(/certificate/);
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    expect(describeNetworkError(timeout, "https://r.jina.ai/https://x.test/job?token=SECRET")!).toMatchObject({ host: "r.jina.ai" });
  });

  it("falls back to the url's host, finds causes inside AggregateError, and handles browser wording", () => {
    const bare = describeNetworkError(new TypeError("fetch failed"), "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs?content=true");
    expect(bare!.host).toBe("boards-api.greenhouse.io");
    expect(bare!.plain).toMatch(/Greenhouse/);
    const agg = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new AggregateError([Object.assign(new Error("x"), { code: "ECONNREFUSED", address: "::1" })]), {}) });
    expect(describeNetworkError(agg)!.code).toBe("ECONNREFUSED");
    expect(describeNetworkError(new TypeError("Failed to fetch"))!.plain).toMatch(/Could not reach the CareerOS server/);
  });

  it("is null for errors that are not network failures, and for a caller's own abort", () => {
    expect(describeNetworkError(new Error("Invalid email or password"))).toBeNull();
    expect(describeNetworkError(new TypeError("Cannot read properties of undefined"))).toBeNull();
    expect(describeNetworkError(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBeNull();
    expect(describeNetworkError(null)).toBeNull();
  });

  it("never puts a url path, query or credential in what it reports", () => {
    const info = describeNetworkError(fetchFailed("ENOTFOUND", "api.example.com"), "https://user:pass@api.example.com/v1/x?api_key=SUPERSECRET");
    expect(JSON.stringify(info)).not.toMatch(/SUPERSECRET|pass|api_key|\/v1\/x/);
    expect(hostOf("https://user:pass@api.example.com/v1/x?api_key=SUPERSECRET")).toBe("api.example.com");
  });
});

describe("plainErrorMessage", () => {
  it("uses plain English for network failures and the message otherwise", () => {
    expect(plainErrorMessage(fetchFailed("ENOTFOUND", "openrouter.ai"))).toMatch(/Could not find OpenRouter/);
    expect(plainErrorMessage(new Error("Invalid invite code"))).toBe("Invalid invite code");
    expect(plainErrorMessage(undefined, "Login failed")).toBe("Login failed");
  });
});

describe("installFetchDiagnostics", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; delete (globalThis as Record<symbol, unknown>)[Symbol.for("careeros.fetchDiagnostics")]; vi.restoreAllMocks(); });

  it("rethrows a failed request as a NetworkError with the cause, logs host and code, and leaves HTTP errors alone", async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: unknown) => {
      calls.push(String(url));
      if (String(url).includes("down")) throw fetchFailed("ECONNREFUSED", "down.test");
      return new Response("nope", { status: 503 });
    }) as typeof fetch;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    installFetchDiagnostics("server");
    installFetchDiagnostics("server"); // idempotent: wraps once

    const err = await fetch("https://down.test/path?key=SECRET").catch(e => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect(err.message).toMatch(/down\.test .*refused/);
    expect(err.host).toBe("down.test");
    expect(err.code).toBe("ECONNREFUSED");
    // The original error stays attached, with its own cause underneath.
    expect(((err.cause as Error).cause as Error).message).toMatch(/ECONNREFUSED/);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toMatch(/host=down\.test code=ECONNREFUSED/);
    expect(String(log.mock.calls[0][0])).not.toMatch(/SECRET|path/);
    expect((await fetch("https://up.test/")).status).toBe(503);
    expect(calls).toHaveLength(2);
  });
});
