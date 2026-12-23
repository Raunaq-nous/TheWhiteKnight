import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { lastAiRoleSearch, runAiRoleSearch, saveAiRoles, withPipeline } from "../../../../lib/server/services/ai-role-search";
import { errorResponse } from "../../../../lib/server/route-error";
import type { ProviderSettings } from "../../../../lib/ai-client";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ search: lastAiRoleSearch(session.email) });
}

// {action:"find"} reads the company boards; {action:"save", urls} scores the chosen roles and adds them to the pipeline.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const rl = checkRateLimit(`ai-roles:${session.email}`, 10, 60_000);
    if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSecs) } });
    const body = await req.json() as { action?: string; urls?: unknown; providerSettings?: ProviderSettings };
    if (body.action === "find") return NextResponse.json({ search: withPipeline(session.email, await runAiRoleSearch(session.email)) });
    if (body.action === "save") {
      const urls = Array.isArray(body.urls) ? body.urls.filter((u): u is string => typeof u === "string") : [];
      if (!urls.length) return NextResponse.json({ error: "Choose at least one role" }, { status: 400 });
      return NextResponse.json({ results: await saveAiRoles(session.email, urls, body.providerSettings), search: lastAiRoleSearch(session.email) });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return errorResponse(e, "/api/jobs/ai-roles", "AI role search failed");
  }
}
