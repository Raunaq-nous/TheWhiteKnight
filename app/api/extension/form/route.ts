import { NextResponse, type NextRequest } from "next/server";
import { extensionRequest } from "../../../../lib/server/extension-request";
import { errorResponse } from "../../../../lib/server/route-error";
import { keepForm, KitError } from "../../../../lib/server/services/apply-kit-service";

export const runtime = "nodejs";

// The one thing the extension may leave here: the questions of a form the person has open. Never an answer or an approval.
export async function POST(req: NextRequest) {
  const r = extensionRequest(req);
  if (r instanceof NextResponse) return r;
  try {
    const body = await req.text();
    if (body.length > 400_000) return NextResponse.json({ error: "That form is too long" }, { status: 413 });
    return NextResponse.json(keepForm(r.email, r.ref, (JSON.parse(body) as { questions?: unknown }).questions));
  } catch (e) {
    if (e instanceof KitError) return NextResponse.json({ error: e.message }, { status: e.status });
    return errorResponse(e, "/api/extension/form", "The questions could not be read");
  }
}
