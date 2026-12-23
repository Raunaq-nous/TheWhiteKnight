import "server-only";

/** A company board that did not answer with postings. 404 = the company has no board at that name (it moved); never reported as "0 jobs". */
export function boardError(ats: string, tenant: string, status: number | undefined): string {
  return status === 404 ? `no ${ats} board called "${tenant}" (it may have moved)` : `${ats} answered HTTP ${status ?? "error"} for "${tenant}"`;
}

// A GET with a timeout and ONE retry: for keyless boards that sometimes time
// out (Remote OK, Jobicy). Retries after a network error or timeout, or a
// 5xx/429 answer; a 4xx is returned at once.
export const BOARD_TIMEOUT_MS = 20_000;

export async function fetchWithRetry(url: string, init: RequestInit, opts: { timeoutMs?: number; retries?: number; retryDelayMs?: number } = {}): Promise<Response> {
  const timeoutMs = opts.timeoutMs ?? BOARD_TIMEOUT_MS;
  const retries = opts.retries ?? 1;
  const delay = opts.retryDelayMs ?? (process.env.VITEST ? 0 : 1_000);
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0 && delay > 0) await new Promise(r => setTimeout(r, delay));
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if ((res.status >= 500 || res.status === 429) && attempt < retries) { lastError = new Error(`HTTP ${res.status}`); continue; }
      return res;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}
