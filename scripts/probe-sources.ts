// Prints, for each failing source, the EXACT request a scan sends and the
// first 500 characters of the response, so the next fix is based on what
// the servers actually return:
//   npm run probe:sources [-- <userEmail>]      (default: ADMIN_EMAIL)
// Workday (Salesforce): the first-page search a scan sends (search text from
// the profile's latest role, as automation builds it), then the empty-search
// fallback the collector tries after a 422. Remote OK and Jobicy: the
// request a scan sends. Then each collector's own result line (with its
// time). Read-only: no key is sent, nothing is saved, and source health is
// not changed (a probe never counts towards pausing a source).
import "../lib/server/gateway-store";
import { profileRepo, settingsRepo } from "../lib/server/repositories";
import { buildScanParams } from "../lib/server/services/automation-service";
import { parseWorkdayBoard, workdayRequest, workdaySearchText, workdayCollector } from "../lib/server/services/collectors/workday";
import { remoteOkCollector } from "../lib/server/services/collectors/remoteok";
import { jobicyCollector } from "../lib/server/services/collectors/jobicy";
import { DEFAULT_COMPANY_TARGETS } from "../lib/company-targets";
import { describeNetworkError, installFetchDiagnostics } from "../lib/net-error";

// The same fetch diagnostics the app installs: failures name their host and code.
installFetchDiagnostics("server");

type Req = { url: string; init: RequestInit & { headers: Record<string, string>; body?: string } };

async function probe(title: string, req: Req): Promise<void> {
  console.log(`\n=== ${title}`);
  console.log(`REQUEST  ${req.init.method ?? "GET"} ${req.url}`);
  for (const [k, v] of Object.entries(req.init.headers)) console.log(`  ${k}: ${v}`);
  if (req.init.body) console.log(`  body: ${req.init.body}`);
  try {
    const res = await fetch(req.url, { ...req.init, signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    console.log(`RESPONSE HTTP ${res.status} ${res.statusText}  content-type: ${res.headers.get("content-type") ?? "-"}  length: ${text.length}`);
    for (const h of ["server", "cf-ray", "x-cache", "retry-after", "location"]) if (res.headers.get(h)) console.log(`  ${h}: ${res.headers.get(h)}`);
    console.log(`  first 500 characters:\n${text.slice(0, 500)}`);
  } catch (e) {
    const net = describeNetworkError(e, req.url);
    console.log(`RESPONSE none: ${net ? `${net.plain} [${net.technical}]` : (e as Error).message}`);
  }
}

async function main(): Promise<void> {
  const email = (process.argv[2] ?? process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const profile = email ? profileRepo.get(email) : null;
  const query = profile ? buildScanParams(profile).query : "strategy manager";
  console.log(`probe:sources   account ${email || "(none)"}   scan query "${query}"${profile ? "" : " (sample: no profile found)"}`);

  const targets = email ? settingsRepo.getCompanyTargets(email) : DEFAULT_COMPANY_TARGETS;
  const salesforce = targets.find(t => /salesforce/i.test(t.name) && t.ats === "workday") ?? DEFAULT_COMPANY_TARGETS.find(t => /salesforce/i.test(t.name));
  const board = salesforce ? parseWorkdayBoard({ tenant: salesforce.atsTenant, careersUrl: salesforce.careersUrl }) : null;
  if (!salesforce || !board) console.log("\n=== Workday (Salesforce)\nno Salesforce Workday target with a parsable careers URL");
  else {
    const searchText = workdaySearchText(query);
    await probe(`Workday (Salesforce): first page, search text "${searchText}" (what a scan sends)`, workdayRequest(board, 0, searchText));
    await probe("Workday (Salesforce): first page, empty search (the collector's fallback after a 422)", workdayRequest(board, 0, ""));
    const r = await workdayCollector.collect({ tenant: salesforce.atsTenant, careersUrl: salesforce.careersUrl, companyName: salesforce.name, query, maxPages: 1 });
    console.log(`\nWorkday collector result: ${r.jobs.length} job(s)${r.error ? `; error: ${r.error}` : ""}`);
  }

  // Remote OK and Jobicy: the boards that timed out (20-second timeout, one retry in the collectors).
  const ua = { "User-Agent": "CareerOS/1.0 (personal job search tool)", Accept: "application/json" };
  await probe("Remote OK (what a scan sends)", { url: "https://remoteok.com/api", init: { method: "GET", headers: ua } });
  for (const [name, collector] of [["Remote OK", remoteOkCollector], ["Jobicy", jobicyCollector]] as const) {
    if (name === "Jobicy") await probe("Jobicy (what a scan sends)", { url: `https://jobicy.com/api/v2/remote-jobs?count=50&tag=${encodeURIComponent(query)}`, init: { method: "GET", headers: ua } });
    const started = Date.now();
    const r = await collector.collect({ query });
    console.log(`\n${name} collector result: ${r.jobs.length} job(s) in ${((Date.now() - started) / 1000).toFixed(1)}s${r.error ? `; error: ${r.error}` : ""}`);
  }
  console.log("\nThe Muse: removed (its public API now returns the site's HTML not-found page).");
}

main().catch(e => { console.error(`probe:sources crashed: ${(e as Error).message}`); process.exit(2); });
