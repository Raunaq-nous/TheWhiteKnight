import { NextResponse, type NextRequest } from "next/server";
import { extensionRequest } from "../../../../lib/server/extension-request";
import { fillPlan } from "../../../../lib/server/services/apply-kit-service";

export const runtime = "nodejs";

// Read only: the approved answers for the form the person has open.
export async function GET(req: NextRequest) {
  const r = extensionRequest(req);
  return r instanceof NextResponse ? r : NextResponse.json({ plan: fillPlan(r.email, r.ref) }, { headers: { "Cache-Control": "no-store" } });
}
