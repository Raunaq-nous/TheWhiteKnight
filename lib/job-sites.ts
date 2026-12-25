// The places worth using for AI deployment, strategy and transformation
// roles, how the app reads each one, and how to apply there. "auto" is read by
// the scan; "alerts" means subscribe by email and the app reads the alert from
// your inbox (it never fetches the site); "manual" is opened by hand, because
// its terms bar automated reading or could not be confirmed (researched
// 2026-12-23). Client-safe.

export type JobSiteAccess = "auto" | "auto-with-key" | "alerts" | "manual";
export type JobSite = { /** Who it is for; absent: the owner's AI search. */ who?: "early" | "design" | "everyone";  name: string; url: string; access: JobSiteAccess; why: string; apply: string };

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
  // For invited people. Known sites, opened by hand unless their alert emails are ones the app reads.
  { who: "early", name: "IISc, IIT Delhi, Madras, Kanpur, Kharagpur, Hyderabad and Guwahati, four IISERs and NIT Trichy", url: "/batch/", access: "auto", why: "Research posts from the institutes' own lists, with the last date to apply.", apply: "Each advert says how. Most need a finished degree." },
  { who: "early", name: "Internshala", url: "https://internshala.com/internships/", access: "manual", why: "Internships in India, with stipends shown.", apply: "Your Internshala profile, with a short answer for each one. Link a project, not just your CV." },
  { who: "early", name: "Unstop", url: "https://unstop.com/internships", access: "manual", why: "Internships and hiring challenges run by companies for Indian colleges.", apply: "Register for the challenge; doing well in it is the application." },
  { who: "early", name: "Y Combinator: internships", url: "https://www.workatastartup.com/internships", access: "manual", why: "Small teams where an intern ships real work.", apply: "One profile, then a note to the founders with something you built." },
  { who: "early", name: "IIT Bombay research jobs", url: "https://rnd.iitb.ac.in/jobs", access: "manual", why: "Project staff and research posts across departments.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "IIT Roorkee", url: "https://iitr.ac.in/Careers/", access: "manual", why: "Project posts, each as its own advert.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "IIT Gandhinagar", url: "https://iitgn.ac.in/careers/staff", access: "manual", why: "JRF and project posts with department and dates.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "IIIT Hyderabad", url: "https://www.iiit.ac.in/careers/", access: "manual", why: "Research and project posts; few give a last date, so check each.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "IIIT Delhi research posts", url: "https://www.iiitd.ac.in/careers/ra", access: "manual", why: "JRF and research assistant posts, each as its own advert.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "TIFR openings", url: "https://main.tifr.res.in/maincampus/careers.php", access: "manual", why: "Project and research posts at TIFR; its centres post separately.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "CSIR labs", url: "https://www.csir.res.in/en/career-opportunities/recruitment", access: "manual", why: "Some lab adverts; most labs post project posts on their own sites.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "NIT Warangal", url: "https://nitw.ac.in/", access: "manual", why: "JRF and project posts under Careers.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "early", name: "DRDO vacancies", url: "https://drdo.gov.in/drdo/en/offerings/vacancies", access: "manual", why: "JRF posts and paid internships at defence labs.", apply: "Follow the advert. Write to the professor first with one page on your work." },
  { who: "design", name: "Working Not Working", url: "https://workingnotworking.com", access: "manual", why: "Senior creative roles and freelance leads at studios and brands.", apply: "A portfolio profile; companies also approach you there." },
  { who: "design", name: "Dribbble jobs", url: "https://dribbble.com/jobs", access: "manual", why: "Product and brand design, many remote.", apply: "The company's own form, with your portfolio first." },
  { who: "design", name: "Behance jobs", url: "https://www.behance.net/joblist", access: "manual", why: "Brand, art direction and campaign work.", apply: "Your Behance profile; keep the three best projects at the top." },
  { who: "design", name: "If You Could Jobs", url: "https://ifyoucouldjobs.com", access: "manual", why: "Studios and agencies, strong in the UK and Europe.", apply: "A short note and portfolio to the studio." },
  { who: "design", name: "Studio websites", url: "https://www.google.com/search?q=design+studio+careers+india", access: "manual", why: "Most studios hire through a note to the founder, not a job post.", apply: "Write to the creative director about one piece of their work and one of yours." },
  { who: "everyone", name: "Wellfound", url: "https://wellfound.com/jobs", access: "alerts", why: "Startups, with pay shown up front.", apply: "Profile application with a note to the hiring team." },
  { who: "everyone", name: "Cutshort", url: "https://cutshort.io/jobs", access: "alerts", why: "Indian startups, matched to your profile.", apply: "Your Cutshort profile." },
  { who: "everyone", name: "Instahyre", url: "https://www.instahyre.com", access: "alerts", why: "Indian technology companies that approach you.", apply: "Accept or decline interest from employers." },
];

/** The sites worth showing this person. The owner keeps the AI list. */
export function jobSitesFor(p: { stage?: string; roleType?: string } | null | undefined): JobSite[] {
  if (!p?.stage) return JOB_SITES.filter(s => !s.who);
  const early = p.stage === "student" || p.stage === "early", design = p.roleType === "design" || p.roleType === "creative";
  return JOB_SITES.filter(s => s.who === "everyone" || (s.who === "early" && early) || (s.who === "design" && design));
}
