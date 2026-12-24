import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { getCatalog, getSources, saveSources } from "../../../../lib/server/services/portfolio-catalog-service";
import { isOwner } from "../../../../lib/server/usage";
import { closedSite, githubUser, websiteUrl } from "../../../../lib/portfolio-sources";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 120;

const view = (email: string) => { const s = getSources(email); return { builtIn: !!s.builtIn, website: s.website ?? "", github: s.github ?? "", pdfName: s.pdfName ?? "", owner: isOwner(email) }; };

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ sources: view(session.email) });
}

// Saves where the signed-in person's work is, then reads it.
export async function PUT(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const b = await req.json() as { website?: string; github?: string; pdfText?: string; pdfName?: string; removePdf?: boolean };
    const now = getSources(session.email);
    const next = { ...now };
    if (b.website !== undefined) {
      const url = websiteUrl(b.website);
      if (b.website.trim() && !url) return NextResponse.json({ error: "That website address does not look right." }, { status: 400 });
      if (url && closedSite(url)) return NextResponse.json({ error: `${closedSite(url)} does not let software read its pages. Give your own website, or upload a PDF.` }, { status: 400 });
      next.website = url ?? undefined;
    }
    if (b.github !== undefined) {
      if (b.github.trim() && !githubUser(b.github)) return NextResponse.json({ error: "That does not look like a GitHub user name." }, { status: 400 });
      next.github = githubUser(b.github) ?? undefined;
    }
    if (b.removePdf) { next.pdfText = undefined; next.pdfName = undefined; }
    if (typeof b.pdfText === "string" && b.pdfText.trim()) { next.pdfText = b.pdfText.slice(0, 60_000); next.pdfName = (b.pdfName ?? "Portfolio").slice(0, 120); }
    saveSources(session.email, next);
    const c = await getCatalog(session.email, { refresh: true });
    return NextResponse.json({ sources: view(session.email), tools: c.tools.length, problems: c.problems });
  } catch (e) {
    return errorResponse(e, "/api/portfolio/sources", "Could not read your portfolio");
  }
}
