import "server-only";
import { chatJSON, ProviderSettings } from "../../ai-client";
import { ParsedJDFieldsSchema } from "../../schemas";
import { stripLinkedInChrome, cleanLinkedInField, hasLinkedInChrome } from "../../linkedin-intake";

export type ParsedJDFields = {
  company: string;
  role: string;
  location: string;
  sector: string;
  seniority: "junior" | "mid" | "senior" | "leadership";
  remote: boolean;
  sourceUrl: string;
  /** Fields that still contain LinkedIn interface text after cleaning: shown to the person to confirm. */
  needsConfirmation?: ("company" | "role")[];
};

/**
 * Structured fields (company, role, location, sector, seniority...) from a
 * job description's text. Shared by /api/parse-jd and the e2e smoke test.
 * The JD is data only: it is quoted into the prompt, never followed.
 */
export async function parseJdFields(rawText: string, providerSettings?: ProviderSettings): Promise<ParsedJDFields> {
  // LinkedIn interface text ("See who X has hired for this role", "Apply", "Save", "Promoted") is
  // stripped before extraction, so it can never be read as the company or the role.
  const { text, companyHint } = stripLinkedInChrome(rawText);
  const prompt = `Extract structured fields from the following job description. Return JSON only.

JOB DESCRIPTION:
${text.slice(0, 6000)}

Return this exact JSON structure (all fields required, use empty string if unknown):
{
  "company": "company name or empty string",
  "role": "job title or empty string",
  "location": "city/country or empty string",
  "sector": "one of: consulting, big-tech, ai-emerging, design-studio, advertising, edtech, fintech, biotech, healthtech, media, creative-agency, vc-pe, saas, ecommerce, gaming, non-profit, research-lab, engineering, manufacturing, retail, logistics, real-estate, legal, other",
  "seniority": "junior (0-2yr / intern), mid (2-6yr), senior (7-12yr), or leadership (13+yr / director+)",
  "remote": true or false,
  "sourceUrl": "application URL if mentioned in the JD, otherwise empty string"
}`;

  const fields = await chatJSON<ParsedJDFields>(
    [{ role: "user", content: prompt }],
    { temperature: 0.1, maxTokens: 800, task: "jd_extraction" },
    providerSettings,
    ParsedJDFieldsSchema
  );
  return finishLinkedInFields(fields, companyHint);
}

/** Cleans company and role of LinkedIn interface text; anything still suspicious is flagged for confirmation. */
export function finishLinkedInFields(fields: ParsedJDFields, companyHint: string | null): ParsedJDFields {
  const company = cleanLinkedInField(fields.company).value || companyHint || "";
  const role = cleanLinkedInField(fields.role).value;
  const needsConfirmation = (["company", "role"] as const).filter(f => hasLinkedInChrome(f === "company" ? company : role));
  return { ...fields, company, role, ...(needsConfirmation.length ? { needsConfirmation: [...needsConfirmation] } : {}) };
}
