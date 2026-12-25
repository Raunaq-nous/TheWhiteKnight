import "server-only";
import { NextResponse } from "next/server";
import { describeNetworkError, plainErrorMessage } from "../net-error";

/**
 * The response for a failed route. Logs the real cause (for a network
 * failure: host and error code), and answers with a plain-English message
 * instead of "fetch failed". A network failure is a 502 and carries
 * { network: { host, code } } so a script or the app can show what failed.
 */
export function errorResponse(e: unknown, route: string, fallback: string, status = 500): NextResponse {
  const net = describeNetworkError(e);
  if (net) {
    console.error(`[CareerOS] ${route} failed (network): ${net.technical}`);
    return NextResponse.json({ error: net.plain, network: { host: net.host ?? null, code: net.code ?? null } }, { status: 502 });
  }
  // A limit is not a fault: 402 tells the app to show the way to the plans.
  if (e instanceof Error && e.name === "AllowanceError") return NextResponse.json({ error: e.message }, { status: (e as Error & { status?: number }).status ?? 429 });
  const message = plainErrorMessage(e, fallback);
  console.error(`[CareerOS] ${route} failed: ${message.slice(0, 300)}`);
  return NextResponse.json({ error: message || fallback }, { status });
}
