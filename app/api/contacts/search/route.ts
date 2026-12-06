import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "../../../../lib/server/route-error";
import { getSession } from "../../../../lib/session";
import { settingsRepo } from "../../../../lib/server/repositories";
import { runContactSearch } from "../../../../lib/server/services/contact-search-service";

export const runtime = "nodejs";

export type ContactSearchRequest = {
  company: string;
  role: "hiring_manager" | "referral_candidate" | "ceo" | "executive" | "any";
  jobRole?: string;
  location?: string;
  numResults?: number;
  // Exa and Apollo keys are read server-side (saved settings, else the
  // environment). Keys sent from the browser are ignored.
};

export type ContactCard = {
  name: string;
  title?: string;
  company: string;
  linkedinUrl?: string;
  email?: string;
  location?: string;
  source: "exa" | "apollo";
  confidence: "high" | "medium" | "low";
  snippet?: string;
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

function normalizeCompany(s: string): string {
  return s.toLowerCase()
    .replace(/\binc\.?\b|\bllc\.?\b|\bltd\.?\b|\bcorp\.?\b|\bco\.?\b|\bplc\.?\b|\bgroup\b/g, "")
    .replace(/[^a-z0-9]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function companyMatches(found: string, target: string): boolean {
  if (!found) return false;
  const n = normalizeCompany(found);
  const t = normalizeCompany(target);
  // exact match or one contains the other (handles "Anthropic" vs "Anthropic PBC")
  return n === t || n.includes(t) || t.includes(n);
}

function parseExaProfile(result: any, company: string): ContactCard | null {
  // LinkedIn title format: "First Last - Title at Company | LinkedIn"
  const title = result.title ?? "";
  const dashSplit = title.split(/\s+[-–—|]\s+/);
  const namePart = dashSplit[0]?.trim() ?? "";
  if (!namePart) return null;
  const restPart = dashSplit.slice(1).join(" - ").replace(/\s*\|\s*LinkedIn\s*$/i, "").trim();

  const atIndex = restPart.toLowerCase().lastIndexOf(" at ");
  let inferredTitle = restPart;
  let inferredCompany = "";
  if (atIndex > 0) {
    inferredTitle = restPart.slice(0, atIndex).trim();
    inferredCompany = restPart.slice(atIndex + 4).trim();
  }

  // Reject if company doesn't match
  if (inferredCompany && !companyMatches(inferredCompany, company)) return null;

  // Also check snippet/highlights for company mention as secondary signal
  const text = (result.highlights?.[0] ?? result.text ?? "").toLowerCase();
  const hasCompanyMention = text.includes(normalizeCompany(company));
  if (!inferredCompany && !hasCompanyMention) return null;

  return {
    name: namePart,
    title: inferredTitle || undefined,
    company,
    linkedinUrl: result.url,
    location: result.author,
    source: "exa",
    confidence: inferredCompany ? "medium" : "low",
    snippet: result.highlights?.[0] ?? result.text?.slice(0, 200),
  };
}

function parseApolloPerson(p: any, targetCompany: string): ContactCard | null {
  const name = p.name ?? `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim();
  if (!name) return null;
  const orgName = p.organization?.name ?? p.organization_name ?? "";
  // Filter out people not at the target company
  if (orgName && !companyMatches(orgName, targetCompany)) return null;
  return {
    name,
    title: p.title,
    company: orgName || targetCompany,
    linkedinUrl: p.linkedin_url,
    email: p.email && !p.email.includes("email_not_unlocked") ? p.email : undefined,
    location: [p.city, p.state, p.country].filter(Boolean).join(", "),
    source: "apollo",
    confidence: p.email && !p.email.includes("email_not_unlocked") ? "high" : "medium",
  };
}

function dedupe(cards: ContactCard[]): ContactCard[] {
  const seen = new Set<string>();
  const out: ContactCard[] = [];
  for (const c of cards) {
    const key = c.linkedinUrl ?? c.email ?? `${c.name}|${c.company}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

// Discovery only: this finds people; it never sends anything to anyone.
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json() as ContactSearchRequest;
    const { company, role, jobRole, location, numResults = 10 } = body;
    if (!company) return NextResponse.json({ error: "Missing company" }, { status: 400 });

    const titles = (TITLE_KEYWORDS[role] ?? TITLE_KEYWORDS.any)(jobRole);
    const result = await runContactSearch<ContactCard>(
      { company, titles, location, numResults },
      settingsRepo.getIntegrationSettings(session.email),
      {
        exa: r => parseExaProfile(r, company),
        apollo: p => parseApolloPerson(p, company),
        merge: cards => dedupe([...cards.filter(c => c.source === "apollo"), ...cards.filter(c => c.source === "exa")]),
      },
    );
    return NextResponse.json(result.body, { status: result.status });
  } catch (e: any) {
    return errorResponse(e, "/api/contacts/search", "Contact search failed");
  }
}
