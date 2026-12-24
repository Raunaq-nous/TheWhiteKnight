import { NextResponse, type NextRequest } from "next/server";
import { extensionRequest } from "../../../../lib/server/extension-request";
import { approvedResume } from "../../../../lib/server/services/apply-kit-service";

export const runtime = "nodejs";

// Read only: the resume file the person approved for this form.
export async function GET(req: NextRequest) {
  const r = extensionRequest(req);
  if (r instanceof NextResponse) return r;
  const pdf = approvedResume(r.email, r.ref);
  return pdf ? new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } }) : NextResponse.json({ error: "No approved resume" }, { status: 404 });
}
