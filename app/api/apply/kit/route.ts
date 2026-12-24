import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { applicationRepo } from "../../../../lib/server/repositories";
import { approveKit, buildKit, formKept, getKit, getSheet, KitError, kitDigest, refFor, setAnswer } from "../../../../lib/server/services/apply-kit-service";
import { formUrl, type ApplyKit } from "../../../../lib/apply-kit";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 180;

const view = (kit: ApplyKit | null) => ({ kit, digest: kit ? kitDigest(kit) : null });

export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const app = applicationRepo.getById(s.email, req.nextUrl.searchParams.get("app") ?? "");
  if (!app) return NextResponse.json({ error: "That job is not on your wall." }, { status: 404 });
  const ref = refFor(s.email, app);
  return NextResponse.json({ ...view(getKit(s.email, app.id)), supported: !!ref, openFirst: ref?.system === "ashby" && !formKept(s.email, app.id) ? formUrl(ref) : null, sheetStarted: getSheet(s.email).started });
}

// {action:"build"} reads the form and prepares answers; "answer" saves the person's own; "approve" approves what they saw.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const b = await req.json() as { action?: string; app?: string; id?: string; answer?: string | string[]; remember?: boolean; digest?: string };
    const app = String(b.app ?? "");
    if (b.action === "answer") return NextResponse.json(view(setAnswer(s.email, app, String(b.id ?? ""), b.answer ?? "", !!b.remember)));
    const rl = checkRateLimit(`kit:${s.email}`, 40, 3600_000);
    if (!rl.allowed) return NextResponse.json({ error: "Too many forms prepared in the last hour. Try again later." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSecs) } });
    if (b.action === "build") return NextResponse.json(view(await buildKit(s.email, app)));
    if (b.action === "approve") return NextResponse.json(view(await approveKit(s.email, app, String(b.digest ?? ""))));
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    if (e instanceof KitError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/apply/kit", "Could not prepare the form");
  }
}
