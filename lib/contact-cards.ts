// Turns people-search results into contact cards; someone not at the target company is dropped. Pure.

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

function normalizeCompany(s: string): string {
  return s.toLowerCase()
    .replace(/\binc\.?\b|\bllc\.?\b|\bltd\.?\b|\bcorp\.?\b|\bco\.?\b|\bplc\.?\b|\bgroup\b/g, "")
    .replace(/[^a-z0-9]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function companyMatches(found: string, target: string): boolean {
  if (!found) return false;
  const n = normalizeCompany(found);
  const t = normalizeCompany(target);
  // exact match or one contains the other (handles "Anthropic" vs "Anthropic PBC")
  return n === t || n.includes(t) || t.includes(n);
}

export function parseExaProfile(result: any, company: string): ContactCard | null {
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

export function parseApolloPerson(p: any, targetCompany: string): ContactCard | null {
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

export function dedupeCards(cards: ContactCard[]): ContactCard[] {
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

