import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { takeSearches } from "../../../lib/server/usage";
import { settingsRepo } from "../../../lib/server/repositories";
import { exaKeyForRequest, providerKey } from "../../../lib/server/services/contact-search-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const { company, role, sector } = await req.json() as {
      company: string;
      role: string;
      sector?: string;
    };
    // The Exa key is read server-side; a key in the request body is ignored.
    const exaApiKey = await exaKeyForRequest();

    if (!company) {
      return NextResponse.json({ error: "Missing company" }, { status: 400 });
    }

    if (!exaApiKey) {
      return NextResponse.json({ research: "" });
    }

    const who = await getSession();
    if (who && !providerKey("exa", settingsRepo.getIntegrationSettings(who.email)).key) takeSearches(who.email, 2);

    const queries = [
      `${company} business strategy challenges 2024 2025`,
      `${company} ${sector ?? ""} problems growth competition`,
      `${company} news recent developments`,
    ].filter(Boolean);

    const snippets: string[] = [];

    for (const query of queries.slice(0, 2)) {
      try {
        const searchRes = await fetch("https://api.exa.ai/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": exaApiKey,
          },
          body: JSON.stringify({
            query,
            numResults: 3,
            contents: { text: { maxCharacters: 800 } },
            type: "neural",
          }),
        });

        if (!searchRes.ok) continue;

        const data = await searchRes.json();
        const results: Array<{ title?: string; url?: string; text?: string }> = data?.results ?? [];

        for (const r of results) {
          if (r.text?.trim()) {
            snippets.push(`SOURCE: ${r.title ?? r.url ?? "unknown"}\n${r.text.trim().slice(0, 600)}`);
          }
        }
      } catch {
        // individual query failure — continue
      }
    }

    if (snippets.length === 0) {
      return NextResponse.json({ research: "" });
    }

    const research = snippets.slice(0, 4).join("\n\n---\n\n");
    return NextResponse.json({ research });
  } catch (e: any) {
    return errorResponse(e, "/api/research-company", "Research failed");
  }
}
