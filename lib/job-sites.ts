// The places worth using for AI deployment, strategy and transformation
// roles, how the app reads each one, and how to apply there. "auto" is read by
// the scan; "alerts" means subscribe by email and the app reads the alert from
// your inbox (it never fetches the site); "manual" is opened by hand, because
// its terms bar automated reading or could not be confirmed (researched
// 2026-12-23). Client-safe.

export type JobSiteAccess = "auto" | "auto-with-key" | "alerts" | "manual";
export type JobSite = { name: string; url: string; access: JobSiteAccess; why: string; apply: string };

export const JOB_SITE_ACCESS_LABEL: Record<JobSiteAccess, string> = {
  auto: "Read automatically", "auto-with-key": "Automatic with a free key", alerts: "By email alert", manual: "Open by hand",
};

export const JOB_SITES: JobSite[] = [
  { name: "Company boards (Ashby, Greenhouse, Lever, Workday)", url: "/batch/", access: "auto", why: "OpenAI, Anthropic, Mistral, Palantir, Databricks, Sierra, ElevenLabs and others post here first.", apply: "The company's own form. Ask for the referral before you submit: most companies cannot add one later." },
  { name: "Hacker News: Who is hiring", url: "https://news.ycombinator.com/submitted?id=whoishiring", access: "auto", why: "Monthly thread; founders post forward-deployed and first strategy hires.", apply: "Email the address in the post. A short note with one demo link works better than a CV." },
  { name: "Google Jobs (via SerpApi or JSearch)", url: "https://serpapi.com/google-jobs-api", access: "auto-with-key", why: "The only automatic route to Google, Microsoft, Amazon, Meta and consulting firms, which have no open feed.", apply: "Follow the link to the employer's own form." },
  { name: "Google Careers", url: "https://www.google.com/about/careers/applications/jobs/results/?q=%22AI%22%20strategy", access: "manual", why: "Cloud AI, DeepMind strategy and transformation roles.", apply: "Google account form. Get a referral first; keep to a few well-matched roles." },
  { name: "Y Combinator: Work at a Startup", url: "https://www.workatastartup.com/jobs", access: "manual", why: "Early AI startups; you message founders directly.", apply: "Your YC profile plus a short note to the founder. Lead with a demo video." },
  { name: "a16z portfolio jobs", url: "https://jobs.a16z.com/jobs", access: "manual", why: "Well-funded AI companies in one search.", apply: "Links through to each company's board, which the scan can then follow." },
  { name: "General Catalyst portfolio jobs", url: "https://jobs.generalcatalyst.com/jobs", access: "manual", why: "Anthropic and other applied-AI companies.", apply: "Links through to each company's form." },
  { name: "Index Ventures portfolio jobs", url: "https://www.indexventures.com/startup-jobs", access: "manual", why: "Mistral, Anthropic, Hebbia and other European-backed AI companies.", apply: "Links through to each company's form." },
  { name: "Wellfound", url: "https://wellfound.com/jobs", access: "alerts", why: "Startups with pay shown up front.", apply: "Profile application with a note to the hiring team." },
  { name: "Bayt", url: "https://www.bayt.com/en/uae/jobs/", access: "alerts", why: "UAE and Saudi employers, government and family groups.", apply: "Bayt profile; also apply on the employer's site when there is one." },
  { name: "GulfTalent", url: "https://www.gulftalent.com/jobs", access: "alerts", why: "Senior Gulf roles.", apply: "GulfTalent profile." },
  { name: "iimjobs", url: "https://www.iimjobs.com", access: "alerts", why: "Senior strategy and transformation roles in India.", apply: "Profile application; recruiters read it directly." },
  { name: "Instahyre", url: "https://www.instahyre.com", access: "alerts", why: "Indian technology companies that approach you.", apply: "Accept or decline interest from employers." },
  { name: "Welcome to the Jungle", url: "https://www.welcometothejungle.com", access: "manual", why: "UK and Europe AI companies, with good matching.", apply: "On the site or the company's form." },
  { name: "Forward Deployed jobs", url: "https://fdedispatch.com/forward-deployed-engineer-jobs/", access: "manual", why: "A board only for forward-deployed and deployment roles.", apply: "Links to the employer." },
  { name: "80,000 Hours", url: "https://jobs.80000hours.org", access: "manual", why: "AI policy and strategy roles; few commercial ones.", apply: "Links to the employer." },
];
