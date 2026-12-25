import { whoIsAsking } from "../../../../lib/server/who";
import { NextRequest, NextResponse } from "next/server";
import type { ProviderSettings } from "../../../../lib/ai-client";
import { attachBulletCategories } from "../../../../lib/server/bullet-classifier";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { portfolioToken, readRepoFile } from "../../../../lib/server/services/portfolio-catalog-service";
import { getSession } from "../../../../lib/session";
import { parseExportedArray, parseExportedObject } from "../../../../lib/portfolio-parser";
import { buildPortfolioCandidates } from "../../../../lib/portfolio-sync";
import { diffExtractionAgainstProfile } from "../../../../lib/profile-merge";
import { PORTFOLIO_REPO } from "../../../../lib/portfolio-config";
import type { Profile } from "../../../../lib/profile";
import { errorResponse } from "../../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 30;

// PULL: fetch builds.ts/battles.ts from the portfolio repo's main branch
// (public: no token needed),
// parse them deterministically (no code execution — lib/portfolio-parser.ts),
// map per the mapping table (lib/portfolio-sync.ts, including the "never
// overwrite an already-quantified field" guard), and diff against the
// current profile through the SAME non-destructive merge engine Features
// 1/3 already use. The client reviews the result with the existing
// ProfileMergeReview UI — nothing here applies anything.
export async function POST(req: NextRequest) {
  const ip = await whoIsAsking(req);
  const rl = checkRateLimit(`portfolio-pull:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, {
      status: 429,
      headers: { "Retry-After": String(rl.retryAfterSecs) },
    });
  }

  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { profile, providerSettings } = await req.json() as { profile: Profile; providerSettings?: ProviderSettings };
    if (!profile) return NextResponse.json({ error: "Missing profile" }, { status: 400 });
    // The repository is public: no token needed. One saved in Settings (or PORTFOLIO_GITHUB_TOKEN) is used, server-side, only if it is ever made private.
    const token = portfolioToken(session.email);

    const { paths } = PORTFOLIO_REPO;
    const [buildsText, battlesText] = await Promise.all([readRepoFile(PORTFOLIO_REPO, paths.builds, token), readRepoFile(PORTFOLIO_REPO, paths.battles, token)]);
    if (!buildsText || !battlesText) return NextResponse.json({ error: `The portfolio repository has no ${!buildsText ? paths.builds : paths.battles}.` }, { status: 502 });

    const builds = parseExportedArray(buildsText, "builds");
    const battles = parseExportedArray(battlesText, "battles");
    const education = parseExportedObject(battlesText, "education") ?? parseExportedArray(battlesText, "education");

    const candidates = buildPortfolioCandidates(builds, battles, education, profile);
    // Battles become experience bullets: classify each ONCE, now, so it is
    // stored with its category when accepted.
    const experience = await attachBulletCategories(candidates.experience, providerSettings);
    const items = diffExtractionAgainstProfile(
      { experience, education: candidates.education, projects: candidates.projects },
      profile,
    );

    return NextResponse.json({ items });
  } catch (e: any) {
    return errorResponse(e, "/api/portfolio/pull", "Portfolio pull failed");
  }
}
