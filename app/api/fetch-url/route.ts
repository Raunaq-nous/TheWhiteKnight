import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { takeSearches } from "../../../lib/server/usage";
import { settingsRepo } from "../../../lib/server/repositories";
import { exaKeyForRequest, providerKey } from "../../../lib/server/services/contact-search-service";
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

    const who = await getSession(), own = who ? providerKey("exa", settingsRepo.getIntegrationSettings(who.email)).key : null;
    // The page itself first: that costs nothing. Only when it cannot be read is the paid reader used, if there is an allowance for it.
    let result = await fetchJdText(url, own ? exaApiKey : undefined);
    if (!result.ok && exaApiKey && !own) {
      let may = true;
      if (who) try { takeSearches(who.email, 1); } catch { may = false; }
      if (may) result = await fetchJdText(url, exaApiKey);
    }
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ text: result.text, source: result.source, company: result.company, role: result.role, location: result.location });
  } catch (e: any) {
    return errorResponse(e, "/api/fetch-url", "URL fetch failed");
  }
}
