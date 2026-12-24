import "server-only";
// Fetching an address a person typed. Other people can sign in now, so such a
// fetch must never reach this machine or its network: only http(s), only
// public hosts (the name AND the address it resolves to), every redirect
// checked again, and a size limit.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_BYTES = 6_000_000;
const MAX_REDIRECTS = 5;

export class BlockedAddressError extends Error {
  constructor(host: string) { super(`${host} is not a public web address`); this.name = "BlockedAddressError"; }
}

export function isPrivateIp(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/i, "");
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
  }
  const x = ip.toLowerCase();
  return x === "::" || x === "::1" || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith("ff") || x.startsWith("64:ff9b:") || x.startsWith("::ffff:");
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  const u = new URL(raw);
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new BlockedAddressError(raw);
  if (u.username || u.password) throw new BlockedAddressError(host);
  if (isIP(host) ? isPrivateIp(host) : !host.includes(".") || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(host)) throw new BlockedAddressError(host);
  if (!isIP(host)) {
    let found: { address: string }[] = [];
    // A name that does not resolve here fails in the fetch itself with its own reason.
    try { found = await lookup(host, { all: true }); } catch { return u; }
    if (found.some(a => isPrivateIp(a.address))) throw new BlockedAddressError(host);
  }
  return u;
}

/** fetch, for a public address only. */
export async function publicFetch(raw: string, init: RequestInit = {}, f: typeof fetch = fetch): Promise<Response> {
  await assertPublicUrl(raw);
  let url = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await f(url, { signal: AbortSignal.timeout(20_000), ...init, redirect: "manual" });
    const to = res.status >= 300 && res.status < 400 ? res.headers?.get("location") : null;
    if (!to) return res;
    url = (await assertPublicUrl(new URL(to, url).href)).href;
  }
  throw new Error("too many redirects");
}

export async function readPublicText(raw: string, init: RequestInit = {}, f: typeof fetch = fetch): Promise<{ ok: boolean; status: number; text: string; type: string }> {
  const res = await publicFetch(raw, init, f);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("the page is too large to read");
  const text = await res.text();
  return { ok: res.ok, status: res.status, text: text.slice(0, MAX_BYTES), type: res.headers.get("content-type") ?? "" };
}
