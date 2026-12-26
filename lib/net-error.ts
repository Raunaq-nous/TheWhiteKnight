// NETWORK FAILURES, EXPLAINED. Node's fetch fails with a bare
// "TypeError: fetch failed" and keeps the real cause (a DNS failure, a
// refused connection, a timeout, a certificate problem) on error.cause; the
// browser says "Failed to fetch". This module finds the real cause, names
// the host and error code, and says it in plain English.
//   - describeNetworkError: host, code and a plain message, or null when the
//     error is not a network failure.
//   - NetworkError: what a failed fetch is rethrown as, with the plain
//     message as its message and the real cause attached.
//   - installFetchDiagnostics: wraps globalThis.fetch once, logs the real
//     cause (host and code only, never a URL path, query or header) and
//     rethrows a NetworkError, so every caller, including ones that only
//     print error.message, shows something useful.
// Pure and client-safe.

export type NetErrorInfo = {
  host?: string;
  code?: string;
  syscall?: string;
  /** What actually went wrong, for logs. Contains no URL path, query or header. */
  technical: string;
  /** A sentence a person can act on. */
  plain: string;
};

const SERVICE_NAMES: [RegExp, string][] = [
  [/(^|\.)openrouter\.ai$/, "OpenRouter"],
  [/(^|\.)together\.(xyz|ai)$/, "Together AI"],
  [/(^|\.)greenhouse\.io$/, "Greenhouse"],
  [/(^|\.)jina\.ai$/, "Jina Reader"],
  [/(^|\.)exa\.ai$/, "Exa"],
  [/(^|\.)resend\.com$/, "Resend"],
  [/(^|\.)anthropic\.com$/, "Anthropic"],
  [/(^|\.)openai\.com$/, "OpenAI"],
  [/(^|\.)serpapi\.com$/, "SerpAPI"],
  [/(^|\.)github\.com$/, "GitHub"],
];

const DNS_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "EAI_FAIL", "EAI_NODATA", "EAI_NONAME"]);
const TIMEOUT_CODES = new Set(["ETIMEDOUT", "ESOCKETTIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);
const RESET_CODES = new Set(["ECONNRESET", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_CLOSED", "ECONNABORTED", "UND_ERR_ABORTED"]);
const REFUSED_CODES = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "ENETDOWN", "EADDRNOTAVAIL"]);
const NET_CODES = new Set([...DNS_CODES, ...TIMEOUT_CODES, ...RESET_CODES, ...REFUSED_CODES, "UND_ERR_INVALID_ARG_NOT_NET"]);
const BROWSER_MESSAGES = /^(failed to fetch|load failed|networkerror when attempting to fetch resource\.?|network request failed)$/i;

type ErrLike = { name?: string; message?: string; code?: unknown; errno?: unknown; syscall?: unknown; hostname?: unknown; host?: unknown; address?: unknown; cause?: unknown; errors?: unknown };

/** The error and everything under .cause / .errors, outermost first (bounded). */
function chain(err: unknown): ErrLike[] {
  const out: ErrLike[] = [];
  const seen = new Set<unknown>();
  const walk = (e: unknown, depth: number) => {
    if (!e || typeof e !== "object" || seen.has(e) || depth > 5) return;
    seen.add(e);
    out.push(e as ErrLike);
    walk((e as ErrLike).cause, depth + 1);
    const inner = (e as ErrLike).errors;
    if (Array.isArray(inner)) for (const i of inner.slice(0, 4)) walk(i, depth + 1);
  };
  walk(err, 0);
  return out;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** The hostname only: no scheme, credentials, path or query. */
export function hostOf(url: unknown): string | undefined {
  try {
    if (typeof url === "string") return new URL(url).hostname || undefined;
    if (url instanceof URL) return url.hostname || undefined;
    const u = (url as { url?: unknown } | null)?.url;
    if (typeof u === "string") return new URL(u).hostname || undefined;
  } catch { /* not a URL */ }
  return undefined;
}

function serviceLabel(host: string | undefined): string {
  if (!host) return "the remote service";
  const hit = SERVICE_NAMES.find(([re]) => re.test(host));
  return hit ? `${hit[1]} (${host})` : host;
}

export function describeNetworkError(err: unknown, url?: unknown): NetErrorInfo | null {
  if (err instanceof NetworkError) return { host: err.host, code: err.code, syscall: err.syscall, technical: err.technical, plain: err.message };
  if (!err || typeof err !== "object") return null;
  const links = chain(err);
  const top = links[0];
  if (top.name === "AbortError") return null; // a caller's own abort, not a network failure

  let code: string | undefined;
  let syscall: string | undefined;
  let host: string | undefined = hostOf(url);
  for (const l of links) {
    const c = str(l.code);
    if (!code && c && (NET_CODES.has(c) || /^(CERT_|ERR_TLS|ERR_SSL|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|UND_ERR_)/.test(c))) code = c;
    syscall = syscall ?? str(l.syscall);
    host = host ?? str(l.hostname) ?? str(l.host);
  }
  const timedOut = links.some(l => l.name === "TimeoutError");
  const bareFetchFailed = links.some(l => /^fetch failed$/i.test(l.message ?? "")) && links.length > 0;
  const browserMessage = BROWSER_MESSAGES.test((top.message ?? "").trim());
  if (!code && !timedOut && !bareFetchFailed && !browserMessage) return null;

  const where = serviceLabel(host);
  let plain: string;
  if (code && DNS_CODES.has(code)) plain = `Could not find ${where}. The server has no working DNS or internet access, or the address is wrong.`;
  else if (code && REFUSED_CODES.has(code)) plain = `${where} refused the connection or cannot be reached from this server.`;
  else if (timedOut || (code && TIMEOUT_CODES.has(code))) plain = `${where} did not answer in time. It may be down or blocked from this server.`;
  else if (code && RESET_CODES.has(code)) plain = `The connection to ${where} was cut off part-way. Try again.`;
  else if (code && /^(CERT_|ERR_TLS|ERR_SSL|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_)/.test(code)) plain = `The secure connection to ${where} failed its certificate check (a proxy, or the server clock, may be wrong).`;
  else if (browserMessage) plain = "Could not reach the CareerOS server. Check that it is running and that your connection is up.";
  else plain = `Could not reach ${where}${code ? ` (${code})` : ""}. Check the server's internet access.`;

  const causeMsg = links.slice(1).map(l => str(l.message)).find(Boolean);
  const technical = `${host ? `host=${host} ` : ""}${code ? `code=${code} ` : ""}${syscall ? `syscall=${syscall} ` : ""}${timedOut ? "timeout " : ""}${causeMsg ? `cause="${causeMsg.slice(0, 160)}"` : ""}`.trim() || "network failure";
  return { host, code, syscall, technical, plain };
}

export class NetworkError extends Error {
  readonly host?: string;
  readonly code?: string;
  readonly syscall?: string;
  readonly technical: string;
  constructor(info: NetErrorInfo, cause?: unknown) {
    super(info.plain, cause === undefined ? undefined : { cause });
    this.name = "NetworkError";
    this.host = info.host;
    this.code = info.code;
    this.syscall = info.syscall;
    this.technical = info.technical;
  }
}

/** A message safe to show in the app: plain English for a network failure, else the error's own message. */
const AI_FAILED = /^(OpenRouter|Together|Anthropic|OpenAI)[^:]{0,30}error \(?(429|5\d\d)/i;
const AI_UNREADABLE = /is not valid JSON|^Unexpected (token|end|non-whitespace)|Unterminated string|^AI response failed schema validation/i;

export function plainErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  const net = describeNetworkError(err);
  if (net) return net.plain;
  const said = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (AI_FAILED.test(said)) return "The AI could not answer just now. Nothing you wrote is lost. Try again in a minute.";
  if (AI_UNREADABLE.test(said)) return "The AI's answer could not be used. Try again.";
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return fallback;
}

const FLAG = Symbol.for("careeros.fetchDiagnostics");

/**
 * Wraps globalThis.fetch once. A failed request is logged with its host and
 * error code (server only; never the path, query, headers or body) and
 * rethrown as a NetworkError. HTTP error statuses are untouched.
 */
export function installFetchDiagnostics(scope: "server" | "client"): void {
  const g = globalThis as unknown as Record<symbol, unknown> & { fetch?: typeof fetch };
  if (g[FLAG] || typeof g.fetch !== "function") return;
  const original = g.fetch.bind(globalThis);
  g[FLAG] = true;
  g.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      return await original(input, init);
    } catch (e) {
      const info = describeNetworkError(e, input);
      if (!info) throw e;
      if (scope === "server") console.error(`[CareerOS net] request failed: ${info.technical}`);
      throw new NetworkError(info, e);
    }
  }) as typeof fetch;
}
