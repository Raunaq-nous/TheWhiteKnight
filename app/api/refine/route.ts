import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { REFINE_KINDS, RefineError, refineDraft, type RefineKind } from "../../../lib/server/services/refine-service";
import { errorResponse } from "../../../lib/server/route-error";
import type { ProviderSettings } from "../../../lib/ai-client";

export const runtime = "nodejs";
export const maxDuration = 120;

// Changes a draft as asked. Nothing is saved or sent here.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!checkRateLimit(`refine:${s.email}`, 60, 3600_000).allowed) return NextResponse.json({ error: "That is a lot of changes in one hour. Try again later." }, { status: 429 });
  try {
    const b = await req.json() as Record<string, unknown>, t = (k: string) => (typeof b[k] === "string" ? b[k] as string : "");
    const kind = (REFINE_KINDS as readonly string[]).includes(t("kind")) ? t("kind") as RefineKind : "document";
    return NextResponse.json(await refineDraft(s.email, { kind, text: t("text"), instruction: t("instruction"), appId: t("appId") || undefined, about: t("about") || undefined }, b.providerSettings as ProviderSettings | undefined));
  } catch (e) {
    if (e instanceof RefineError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/refine", "Could not make that change");
  }
}
