import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "../../../../lib/server/route-error";
import { getSession } from "../../../../lib/session";
import { takeSearches } from "../../../../lib/server/usage";
import { dedupeCards, parseApolloPerson, parseExaProfile, type ContactCard } from "../../../../lib/contact-cards";
import { hasOwnSearchKey, withOwnerSearchKeys, runContactSearch } from "../../../../lib/server/services/contact-search-service";

export const runtime = "nodejs";

export type { ContactCard };

export type ContactSearchRequest = {
  company: string;
  role: "hiring_manager" | "referral_candidate" | "ceo" | "executive" | "any";
  jobRole?: string;
  location?: string;
  numResults?: number;
  // Exa and Apollo keys are read server-side (saved settings, else the
  // environment). Keys sent from the browser are ignored.
};


const TITLE_KEYWORDS = {
  hiring_manager: (jobRole?: string) => {
    const role = jobRole ?? "Manager";
    return [
      `Head of ${role}`,
      `VP ${role}`,
      `Director ${role}`,
      `Senior Director ${role}`,
      `${role} Lead`,
      `Chief ${role} Officer`,
    ];
  },
  referral_candidate: (jobRole?: string) => {
    const role = jobRole ?? "Manager";
    return [
      role,
      `Senior ${role}`,
      `Associate ${role}`,
      `Principal`,
      `Consultant`,
      `Manager`,
    ];
  },
  ceo: () => ["CEO", "Chief Executive Officer", "Founder", "Co-Founder"],
  executive: () => ["CEO", "COO", "CTO", "CFO", "President", "EVP", "SVP"],
  any: (jobRole?: string) => [jobRole ?? "Manager", "Director", "VP"],
};

// Discovery only: this finds people; it never sends anything to anyone.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json() as ContactSearchRequest;
    const { company, role, jobRole, location, numResults = 10 } = body;
    if (!company) return NextResponse.json({ error: "Missing company" }, { status: 400 });

    if (!hasOwnSearchKey(session.email)) takeSearches(session.email, 1);
    const titles = (TITLE_KEYWORDS[role] ?? TITLE_KEYWORDS.any)(jobRole);
    const result = await runContactSearch<ContactCard>(
      { company, titles, location, numResults },
      withOwnerSearchKeys(session.email),
      {
        exa: r => parseExaProfile(r, company),
        apollo: p => parseApolloPerson(p, company),
        merge: cards => dedupeCards([...cards.filter(c => c.source === "apollo"), ...cards.filter(c => c.source === "exa")]),
      },
    );
    return NextResponse.json(result.body, { status: result.status });
  } catch (e: any) {
    return errorResponse(e, "/api/contacts/search", "Contact search failed");
  }
}
