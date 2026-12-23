import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { getCatalog } from "../../../../lib/server/services/portfolio-catalog-service";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 60;

// Every tool on the portfolio and SpurLabs sites, with its links and videos.
// ?refresh=1 re-reads both sites now; otherwise a copy older than six hours is.
export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const c = await getCatalog(session.email, { refresh: req.nextUrl.searchParams.get("refresh") === "1" });
    return NextResponse.json({ ...c, tools: c.tools.map(({ transcript, ...t }) => ({ ...t, hasTranscript: !!transcript })) });
  } catch (e) {
    return errorResponse(e, "/api/portfolio/catalog", "Could not read the portfolio");
  }
}
