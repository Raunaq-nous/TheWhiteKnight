// Settings for non-LLM integrations: contact discovery, email sending, job scanning.

import { getCache, updateCacheIntegrationSettings, wt_saveSettings } from "./data-cache";
import { showToast } from "./toast";

export type IntegrationSettings = {
  exaApiKey?: string;
  apolloApiKey?: string;
  rocketreachApiKey?: string;
  hunterApiKey?: string;
  resendApiKey?: string;
  senderEmail?: string;
  senderName?: string;
  adzunaAppId?: string;
  adzunaAppKey?: string;
  portfolioGithubToken?: string;
  // Job-alert inbox (IMAP), read-only. Stored like the other secrets: in the
  // user's own database, never in browser storage.
  imapHost?: string;
  imapPort?: number;
  imapSecure?: boolean;
  imapUser?: string;
  imapPassword?: string;
  imapFolder?: string;
};

export function getIntegrationSettings(): IntegrationSettings {
  return getCache().integrationSettings ?? {};
}

export async function saveIntegrationSettings(raw: IntegrationSettings): Promise<boolean> {
  // Keys are trimmed before they are stored (the server trims again and
  // refuses one with a space or line break inside it).
  const s = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])) as IntegrationSettings;
  updateCacheIntegrationSettings(s);
  try {
    await wt_saveSettings("integration_settings", s);
    return true;
  } catch (e: any) {
    console.error("[CareerOS] saveIntegrationSettings failed:", e);
    showToast(e?.message ?? "Failed to save integration settings", "error");
    return false;
  }
}

export const INTEGRATION_OPTIONS = [
  {
    id: "adzuna",
    label: "Adzuna Jobs API (Recommended for India / UAE / UK / US)",
    description: "Structured job listings from a real jobs aggregator. Supports India, UAE, UK, US, Singapore, Australia, and more. Requires both an App ID and App Key.",
    pricing: "Free: 1,000 calls/month",
    keyField: "adzunaAppKey" as const,
    keyPlaceholder: "App Key (your-adzuna-app-key)",
    secondaryKeyField: "adzunaAppId" as const,
    secondaryKeyPlaceholder: "App ID (your-adzuna-app-id)",
    keyLink: "https://developer.adzuna.com/signup",
    required: false,
  },
  {
    id: "exa",
    label: "Exa.ai (Neural Search for Portals + People)",
    description: "Neural search across LinkedIn, Naukri, BAYT, NaukriGulf, and company career pages. Useful when Adzuna doesn't cover the region.",
    pricing: "Free: 1,000 searches/month",
    keyField: "exaApiKey" as const,
    keyPlaceholder: "exa_...",
    keyLink: "https://dashboard.exa.ai/api-keys",
    required: false,
  },
  {
    id: "apollo",
    label: "Apollo.io (Contact Enrichment)",
    description: "Enriches a person's name + company → email, LinkedIn URL, role. Best free tier among all enrichment providers.",
    pricing: "Free: 50 mobile + unlimited email lookups/month",
    keyField: "apolloApiKey" as const,
    keyPlaceholder: "your-apollo-key",
    keyLink: "https://app.apollo.io/#/settings/integrations/api",
    required: false,
  },
  {
    id: "rocketreach",
    label: "RocketReach (Fallback Enrichment)",
    description: "Alternative contact enrichment if Apollo runs out of credits.",
    pricing: "Free: 5 lookups/month",
    keyField: "rocketreachApiKey" as const,
    keyPlaceholder: "your-rocketreach-key",
    keyLink: "https://rocketreach.co/api",
    required: false,
  },
  {
    id: "hunter",
    label: "Hunter.io (Email Verification)",
    description: "Verifies emails are deliverable before sending. Optional but recommended for cold email.",
    pricing: "Free: 25 verifications/month",
    keyField: "hunterApiKey" as const,
    keyPlaceholder: "your-hunter-key",
    keyLink: "https://hunter.io/api-keys",
    required: false,
  },
  {
    id: "resend",
    label: "Resend (Send Email)",
    description: "Required for one-click HM outreach and CEO cold email send. You'll need to verify your sender domain.",
    pricing: "Free: 3,000 emails/month, 100/day",
    keyField: "resendApiKey" as const,
    keyPlaceholder: "re_...",
    keyLink: "https://resend.com/api-keys",
    required: false,
  },
  {
    id: "portfolio",
    label: "Portfolio Sync (raunaq-portfolio GitHub token)",
    description: "Pulls builds/battles/education from your portfolio repo into your profile, and opens a PR (never commits to main) when you push a new project or gap-fill outcome back to it. A read-only fine-grained token (Contents: read) is enough for pulling; pushing also needs Contents: write and Pull requests: write on the same token.",
    pricing: "Free (GitHub fine-grained personal access token)",
    keyField: "portfolioGithubToken" as const,
    keyPlaceholder: "github_pat_...",
    keyLink: "https://github.com/settings/personal-access-tokens/new",
    required: false,
  },
] as const;
