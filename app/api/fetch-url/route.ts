import { NextRequest, NextResponse } from "next/server";
import { exaKeyForRequest } from "../../../lib/server/services/contact-search-service";
import { fetchJdText } from "../../../lib/server/services/jd-fetch-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    // The Exa key is read server-side; a key in the request body is ignored.
    const { url } = await req.json() as { url: string };
    const exaApiKey = (await exaKeyForRequest()) ?? undefined;

    if (!url) {
      return NextResponse.json({ error: "Missing url" }, { status: 400 });
    }

    const result = await fetchJdText(url, exaApiKey);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ text: result.text, source: result.source, company: result.company, role: result.role, location: result.location });
  } catch (e: any) {
    return errorResponse(e, "/api/fetch-url", "URL fetch failed");
  }
}
