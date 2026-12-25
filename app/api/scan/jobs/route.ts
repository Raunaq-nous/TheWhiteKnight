import { NextRequest, NextResponse } from "next/server";
import { scanJobs, JobScanInput } from "../../../../lib/server/services/scan-service";
import { errorResponse } from "../../../../lib/server/route-error";
import { getSession } from "../../../../lib/session";
import { settingsRepo } from "../../../../lib/server/repositories";
import { providerKey, normaliseApiKey } from "../../../../lib/server/services/contact-search-service";

export const runtime = "nodejs";

/** A trimmed key from saved settings, else the environment; null when missing or malformed. */
function savedOrEnv(saved: unknown, envName: string): string | null {
  for (const raw of [saved, process.env[envName]]) {
    try { const k = normaliseApiKey(raw); if (k) return k; } catch { return null; }
  }
  return null;
}

// Keys are read here, server-side, from the person's saved integration
// settings (else the environment). Keys sent from the browser are ignored.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json() as JobScanInput;
    if (!body.query) return NextResponse.json({ error: "Missing query" }, { status: 400 });

    const saved = settingsRepo.getIntegrationSettings(session.email);
    const exa = providerKey("exa", saved);
    const input: JobScanInput = {
      ...body,
      forUser: session.email,
      exaApiKey: exa.key ?? undefined,
      adzunaAppId: savedOrEnv(saved.adzunaAppId, "ADZUNA_APP_ID") ?? undefined,
      adzunaAppKey: savedOrEnv(saved.adzunaAppKey, "ADZUNA_APP_KEY") ?? undefined,
    };
    const result = await scanJobs(input);
    return NextResponse.json(exa.problem ? { ...result, keyProblems: [`Exa: ${exa.problem}`] } : result);
  } catch (e: any) {
    return errorResponse(e, "/api/scan/jobs", "Job scan failed");
  }
}
