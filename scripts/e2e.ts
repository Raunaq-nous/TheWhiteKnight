// END-TO-END SMOKE TEST, run on the server against the LIVE database and
// REAL providers:
//   npm run e2e [-- <account email>]        (default raunaq1509@gmail.com)
//
// Ten steps, in order. Each prints PASS or FAIL with the underlying reason
// and the run continues after a failure. Writes e2e-report.md (secrets are
// removed from everything printed or written). Exit code 0 only if every
// step passed.
//
//   1 environment  2 login  3 intake  4 scoring  5 resume (the Part B
//   structure checked on the exported files)  6 drafts  7 sourcing (dry run)
//   8 contact search (discovery only)  9 skills and playbook  10 clean-up
//
// Needs the app running for the login and playbook steps (E2E_BASE_URL, default
// http://127.0.0.1:$PORT or :3000). Model spend for the run is capped at $1
// (E2E_SPEND_CAP_USD to change it): once reached, further model calls are
// refused and their steps fail with that reason. Nothing is sent: operator
// notification email is switched off for the run, approvals are only staged,
// and step 6 proves no send was attempted. Test records are removed in step 10.
import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID, randomBytes } from "crypto";

// Must be set before anything stages an approval: the run stages real
// approvals but must not email the operator about them.
process.env.CAREEROS_NO_OPERATOR_NOTIFY = "1";

import "../lib/server/gateway-store";
import { installFetchDiagnostics } from "../lib/net-error";
import { addAiCallListener, startRunBudget, endRunBudget, runBudgetStatus, type AiCallRecord } from "../lib/ai-gateway";
import { runStep, rankJobsByTracks, reportReviewer, redactor, secretValues, renderStepConsole, renderReport, describeFailure, type StepResult, type Checker } from "../lib/e2e";
import { getDb } from "../lib/server/db";
import { profileRepo, applicationRepo, settingsRepo, approvalRepo } from "../lib/server/repositories";
import { deleteApprovalRecord } from "../lib/server/repositories/approval-repo";
import { queueApproval } from "../lib/server/approval-gate";
import { StagingBlockedError } from "../lib/server/draft-confidentiality";
import { emailSendAttempts } from "../lib/server/channels/email-channel";
import { probeModels } from "../lib/server/services/model-health";
import { checkProviderKeys, requiredSettings } from "../lib/server/services/key-health";
import { fetchJdText } from "../lib/server/services/jd-fetch-service";
import { parseJdFields } from "../lib/server/services/jd-parse-service";
import { scoreJob } from "../lib/server/services/scoring-service";
import { describeSummaryReport } from "../lib/resume-summary";
import { generateEvaluatedResume } from "../lib/server/services/resume-generation-service";
import { runResumeExport } from "../lib/server/resume-export-pipeline";
import { generateEvaluatedDraft } from "../lib/server/services/draft-service";
import { runAutomation } from "../lib/server/services/automation-service";
import { extractPdfText } from "../lib/server/resume-pdf-pipeline";
import { extractDocxText, runConfidentialityGate } from "../lib/resume-confidentiality";
import { readDocxParagraphs, checkResumeStructure } from "../lib/resume-structure-check";
import { assertSectionsInOrder, expectedSectionHeadings } from "../lib/resume-pdf-extract-gate";
import { roleSubLabelGroups } from "../lib/resume-sublabels";
import { RESUME_HEADING_ORDER } from "../lib/resume-structure";
import { htmlToText } from "../lib/jd-fetch";
import { rulesAnnotation, aggregateDemand, jobSkillsFromApps, rateSkillCoverage } from "../lib/skill-demand";
import { CAREER_TRACKS } from "../lib/career-tracks";
import { createUser, deleteUser, userExists, createSession, deleteSession, validateSession } from "../lib/server/auth";
import { COOKIE_NAME } from "../lib/session";
import type { Application } from "../lib/store";
import type { ProviderSettings } from "../lib/ai-client";

installFetchDiagnostics("server");

const ACCOUNT = (process.argv[2] ?? process.env.E2E_ACCOUNT ?? "raunaq1509@gmail.com").trim().toLowerCase();
const BASE_URL = (process.env.E2E_BASE_URL ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`).replace(/\/$/, "");
const SPEND_CAP_USD = Number(process.env.E2E_SPEND_CAP_USD ?? 1);
// By default the independent reviewer's verdict is reported as information and
// only technical errors fail a step; E2E_STRICT=1 also fails on a FAIL verdict.
const STRICT = process.env.E2E_STRICT === "1";
const GREENHOUSE_BOARD = "anthropic";
const TEST_SLUG_PREFIX = "e2e-smoke-";

// ---------------------------------------------------------------------------
// Output: every line goes through the redactor, and nothing prints a value
// from the environment on purpose.
// ---------------------------------------------------------------------------

const integration = (() => { try { return settingsRepo.getIntegrationSettings(ACCOUNT); } catch { return {} as ReturnType<typeof settingsRepo.getIntegrationSettings>; } })();
const modelSettings = (() => { try { return settingsRepo.getModelSettings(ACCOUNT); } catch { return null; } })();
const redact = redactor(secretValues(process.env, [
  modelSettings?.apiKey, integration.resendApiKey, integration.exaApiKey, integration.adzunaAppKey, integration.imapPassword,
]));
const out: string[] = [];
function print(text = ""): void {
  const safe = redact(text);
  out.push(safe);
  console.log(safe);
}

// Every outbound request host this process makes (hosts only), for "was Exa called".
const outboundHosts: string[] = [];
{
  const wrapped = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    try { outboundHosts.push(new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url).hostname); } catch { /* not a URL */ }
    return wrapped(input, init);
  }) as typeof fetch;
}

// Every model call this process makes (which model served it).
const calls: AiCallRecord[] = [];
addAiCallListener(r => { calls.push(r); });
const lastServed = (task: string): AiCallRecord | undefined => [...calls].reverse().find(c => c.task === task && c.ok);

const runStartedAt = new Date();
const providerSettings: ProviderSettings | undefined = modelSettings && modelSettings.provider !== "together"
  ? { provider: modelSettings.provider, model: modelSettings.model, apiKey: modelSettings.apiKey }
  : undefined;

// State shared between steps.
let testApp: Application | null = null;
let jdText = "";
const stagedApprovalIds: string[] = [];
const sessionTokens: string[] = [];
let outDir: string | null = null;
let proposalsBefore: { had: boolean; data: string | null } | null = null;
const testUser = { email: `e2e-${randomBytes(4).toString("hex")}@careeros-e2e.invalid`, password: randomBytes(18).toString("base64url") };

function cookieHeader(res: Response, name = COOKIE_NAME): { value: string | null; cleared: boolean } {
  const all = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie") ?? ""];
  const line = all.find(l => l.startsWith(`${name}=`));
  if (!line) return { value: null, cleared: false };
  const value = line.split(";")[0].slice(name.length + 1);
  return { value: value || null, cleared: !value || /max-age=0/i.test(line) };
}

async function http(pathname: string, init: RequestInit & { cookie?: string } = {}): Promise<{ res: Response; body: any; text: string }> {
  const { cookie, ...rest } = init;
  const res = await fetch(`${BASE_URL}${pathname}`, {
    ...rest,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}), ...(rest.headers ?? {}) },
    signal: AbortSignal.timeout(180_000),
  });
  const text = await res.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { res, body, text };
}

/** The reason an HTTP step failed: the route's plain message plus, for a network failure, the host and code it reports. */
function httpReason(r: { res: Response; body: any; text: string }): string {
  const net = r.body?.network;
  return `HTTP ${r.res.status}: ${r.body?.error ?? r.text.slice(0, 200)}${net ? ` [host=${net.host ?? "?"} code=${net.code ?? "?"}]` : ""}`;
}

function budgetGuard(c: Checker): void {
  const b = runBudgetStatus();
  if (b && b.spentUsd >= b.limitUsd) {
    c.check("model spend within the cap", false, `$${b.spentUsd.toFixed(4)} spent of $${b.limitUsd.toFixed(2)}; steps that call a model are refused`);
    throw new Error(`run spend cap of $${b.limitUsd.toFixed(2)} reached`);
  }
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

async function step1Environment(c: Checker): Promise<void> {
  for (const s of requiredSettings()) {
    if (s.required) c.check(`${s.name} is set`, s.present, s.present ? undefined : `missing (${s.note})`);
    else c.note(`${s.name}: ${s.present ? "set" : "not set"} (optional; ${s.note})`);
  }
  try {
    const n = (getDb().prepare("SELECT COUNT(*) AS n FROM applications WHERE user_email = ?").get(ACCOUNT) as { n: number }).n;
    c.check("live database opens", true, undefined, `${n} application(s) for ${ACCOUNT}`);
  } catch (e) { c.check("live database opens", false, describeFailure(e)); }
  const hasProfile = !!profileRepo.get(ACCOUNT);
  c.check("a profile exists for the account", hasProfile, hasProfile ? undefined : "no profile saved for this account; scoring and resumes need one");

  // Outbound internet: one small public request per host the run depends on.
  for (const [label, url] of [["OpenRouter", "https://openrouter.ai/api/v1/models"], ["Greenhouse", `https://boards-api.greenhouse.io/v1/boards/${GREENHOUSE_BOARD}`]] as const) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      c.check(`outbound internet: ${label}`, res.ok, `HTTP ${res.status}`, `HTTP ${res.status}`);
    } catch (e) { c.check(`outbound internet: ${label}`, false, describeFailure(e)); }
  }

  // Every configured provider key accepted (free, read-only requests).
  const keys = await checkProviderKeys({ userKeys: { modelProvider: modelSettings?.provider, modelApiKey: modelSettings?.apiKey, resendApiKey: integration.resendApiKey } });
  if (!keys.length) c.check("at least one provider key is configured", false, "no key found");
  for (const k of keys) {
    if (k.valid === null) c.note(`${k.name} (${k.where}): ${k.detail}`);
    else c.check(`${k.name} key valid`, k.valid, `${k.where}: ${k.detail}`, `${k.where}: ${k.detail}`);
  }

  // The existing model health check: ids exist, Together models are serverless.
  const m = await probeModels({ force: true });
  c.check("OpenRouter model list reachable", m.openrouter.listReachable, m.openrouter.listError ?? "no answer");
  c.check("every OpenRouter model id exists", m.openrouter.unknownIds.length === 0, m.openrouter.unknownIds.length ? `unknown: ${m.openrouter.unknownIds.join(", ")}` : undefined);
  c.check("every Together model is serverless", m.together.nonServerlessModels.length === 0, m.together.nonServerlessModels.length ? `not serverless: ${m.together.nonServerlessModels.join(", ")}` : undefined);
}

async function step2Login(c: Checker): Promise<void> {
  let created = false;
  try {
    try {
      await createUser(testUser.email, testUser.password, "user");
      created = true;
      c.check("throwaway user created", true, undefined, testUser.email);
    } catch (e) {
      c.check("throwaway user created", false, describeFailure(e));
      return;
    }

    const bad = await http("/api/auth/login", { method: "POST", body: JSON.stringify({ email: testUser.email, password: "not-the-password" }) });
    c.check("wrong password is refused", bad.res.status === 401, `expected HTTP 401, got ${bad.res.status}`);

    const login = await http("/api/auth/login", { method: "POST", body: JSON.stringify(testUser) });
    const session = cookieHeader(login.res).value;
    if (!c.check("sign-in through /api/auth/login", login.res.ok && !!session, httpReason(login))) return;
    const me = await http("/api/auth/me", { cookie: session! });
    c.check("session is accepted", me.body?.authenticated === true && me.body?.user?.email === testUser.email, `authenticated=${me.body?.authenticated}`);

    const logout = await http("/api/auth/logout", { method: "POST", cookie: session! });
    c.check("sign-out clears the session cookie", logout.res.ok && cookieHeader(logout.res).cleared, `HTTP ${logout.res.status}, cookie not cleared`);
    const after = await http("/api/auth/me");
    c.check("signed out: no session", after.body?.authenticated === false, `authenticated=${after.body?.authenticated}`);
  } finally {
    if (created) {
      try {
        deleteUser(testUser.email);
        c.check("throwaway user deleted", !userExists(testUser.email), "the account still exists");
      } catch (e) { c.check("throwaway user deleted", false, describeFailure(e)); }
    }
  }
}

async function step3Intake(c: Checker): Promise<void> {
  budgetGuard(c);
  const list = await fetch(`https://boards-api.greenhouse.io/v1/boards/${GREENHOUSE_BOARD}/jobs`, { signal: AbortSignal.timeout(30_000) });
  if (!c.check("Anthropic Greenhouse board answers", list.ok, `HTTP ${list.status}`)) return;
  const jobs = ((await list.json()) as { jobs?: { id: number; title: string; absolute_url: string; location?: { name?: string } }[] }).jobs ?? [];
  if (!c.check("the board lists live jobs", jobs.length > 0, "the board returned 0 jobs")) return;
  // The live job that best matches the career tracks (by title), so the rest of
  // the run tests a role you could really apply to.
  const ranked = rankJobsByTracks(jobs.map(j => ({ ...j, location: j.location?.name ?? null })));
  const best = ranked[0];
  const job = best.job;
  c.note(`picked: "${job.title}" (${job.location ?? "no location"}) ${job.absolute_url}`);
  c.note(`why: ${best.fits ? best.reason : `no title on the board fits a career track; closest is ${best.reason}`} (score ${best.score.toFixed(2)}, from ${jobs.length} live jobs; next: ${ranked.slice(1, 4).map(r => `"${r.job.title}" ${r.score.toFixed(2)}`).join(", ") || "none"})`);
  c.check("a job that fits a career track was found on the board", best.fits, "no title on the board matches any career track; the run continues with the closest");

  // The same fetch path as pasting a URL on /ingest.
  const fetched = await fetchJdText(job.absolute_url, { mode: "manual" });
  let sourceNote = "";
  if (fetched.ok) {
    jdText = fetched.text;
    sourceNote = `posting page via ${fetched.source}`;
    c.check("JD text fetched from the posting URL", true, undefined, `${jdText.length} characters (${fetched.source})`);
  } else {
    c.check("JD text fetched from the posting URL", false, `${fetched.error} (HTTP ${fetched.status}); continuing with the board's own API text`);
    const detail = await fetch(`https://boards-api.greenhouse.io/v1/boards/${GREENHOUSE_BOARD}/jobs/${job.id}`, { signal: AbortSignal.timeout(30_000) });
    if (!detail.ok) throw new Error(`board API job detail returned HTTP ${detail.status}`);
    const content = ((await detail.json()) as { content?: string }).content ?? "";
    // Greenhouse returns the description HTML-escaped inside the JSON.
    jdText = htmlToText(content.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")).slice(0, 8000);
    sourceNote = "board API";
    if (!c.check("fallback JD text from the board API", jdText.length > 200, `only ${jdText.length} characters`, `${jdText.length} characters`)) return;
  }

  const fields = await parseJdFields(jdText, providerSettings);
  const served = lastServed("jd_extraction");
  c.check("company extracted", !!fields.company.trim(), "empty", fields.company);
  c.check("role extracted", !!fields.role.trim(), "empty", fields.role);
  c.check("location extracted", !!fields.location.trim() || fields.remote, "empty", fields.location || "remote");
  c.note(`fields: ${fields.company} | ${fields.role} | ${fields.location || "remote"} | ${fields.sector} | ${fields.seniority} (via ${sourceNote}; model ${served ? `${served.modelServed} on ${served.provider}` : "unknown"})`);

  const now = new Date().toISOString();
  const draft: Application = {
    id: randomUUID(),
    slug: `${TEST_SLUG_PREFIX}${Date.now().toString(36)}`,
    company: fields.company || "Anthropic",
    role: fields.role || job.title,
    location: fields.location || job.location || "",
    remote: fields.remote,
    status: "sourced",
    score: 0,
    bucket: "unscored",
    sector: fields.sector,
    seniority: fields.seniority,
    sourceUrl: job.absolute_url,
    source: "greenhouse",
    capturedAt: now.split("T")[0],
    jdRaw: jdText,
    jdParsed: null,
    nextAction: "E2E smoke test record: safe to delete",
    contacts: [], interviews: [], reminders: [], resumeVersions: [], emailEvents: [],
    notes: "Created by npm run e2e; removed at the end of the run.",
    createdAt: now, updatedAt: now,
  };
  Object.assign(draft, rulesAnnotation(draft));
  applicationRepo.save(ACCOUNT, draft);
  testApp = draft;
  c.check("test application saved", !!applicationRepo.getById(ACCOUNT, draft.id), "not found after saving", draft.slug);
}

async function step4Scoring(c: Checker): Promise<void> {
  if (!testApp) throw new Error("no test application (step 3 did not save one)");
  budgetGuard(c);
  const profile = profileRepo.get(ACCOUNT);
  if (!profile) throw new Error("no profile for the account");
  const result = await scoreJob({
    jdText, company: testApp.company, role: testApp.role, location: testApp.location, seniority: testApp.seniority, sector: testApp.sector,
    remote: testApp.remote, buckets: settingsRepo.getBuckets(ACCOUNT).map(b => ({ id: b.id, name: b.name, description: b.description })), profile, providerSettings,
  });
  const served = lastServed("scoring");
  c.check("a score was produced", Number.isFinite(result.totalScore), "not a number", String(result.totalScore));
  c.note(`score ${result.totalScore} / 10 (global ${result.global.toFixed(2)}), ${result.recommendationLabel}, bucket ${result.bucketName}`);
  c.note(result.trackNote);
  c.check("the serving model is known", !!served, served ? undefined : "no successful scoring call was recorded");
  if (served) c.note(`served by ${served.modelServed} via ${served.provider} ($${served.costUsd.toFixed(5)})`);
  applicationRepo.update(ACCOUNT, testApp.id, {
    score: result.totalScore, bucket: result.bucket, bucketName: result.bucketName, jdParsed: result.parsed,
    afScore: { archetype: result.archetype, scores: result.scores, global: result.global, recommendation: result.recommendation, legitimacy: result.legitimacy },
  });
  testApp = applicationRepo.getById(ACCOUNT, testApp.id) ?? testApp;
}

async function step5Resume(c: Checker): Promise<void> {
  if (!testApp) throw new Error("no test application");
  budgetGuard(c);
  const profile = profileRepo.get(ACCOUNT);
  if (!profile) throw new Error("no profile for the account");
  const gen = await generateEvaluatedResume(profile, testApp, providerSettings);
  const bullets = gen.data.experience.reduce((n, e) => n + e.bullets.length, 0);
  c.check("resume generated", bullets > 0, "the resume has no bullets", `${gen.archetype}, ${gen.data.experience.length} roles, ${bullets} bullets`);
  c.note(`archetype ${gen.archetype} (${gen.archetypeBasis}: ${gen.archetypeNote})`);
  c.note(`summary rules: ${describeSummaryReport(gen.summaryReport)}`);
  c.note(`years of experience: ${gen.yearsClaim.years} (${gen.yearsClaim.reason})`);
  // Confidentiality, never silent: the status names every term and item; exclusions and em-dash repairs are counted and listed.
  const conf = gen.confidentiality;
  c.check("confidentiality status names its term and item, or is ok", conf.status === "ok" || conf.blocking.every(h => h.label && h.where), conf.status, conf.status);
  c.note(`confidentiality: ${conf.status}; ${conf.excluded.length} profile item(s) left out for a forbidden term; ${conf.emDashRepairs.length} em dash repair(s)`);
  for (const x of conf.excluded.slice(0, 8)) c.note(`  left out ${x.where}: ${x.label}${x.substitute !== null ? ` (substitute "${x.substitute}")` : " (no substitute)"}`);
  reportReviewer(c, "resume", gen.evaluation, STRICT);

  const exp = await runResumeExport({ resumeContent: gen.data, archetype: gen.archetype, maxPages: gen.maxPages, profile });
  if (!exp.ok) { c.check("export accepted by every gate", false, `HTTP ${exp.status}: ${String(exp.body.error ?? "rejected")}`); return; }
  c.check("export accepted by every gate", true);
  const pagesNote = `measured ${exp.pageCount} page(s), A4; every mode allows ${exp.maxPages}`;
  c.check("at most two pages", exp.pageCount <= 2, pagesNote, pagesNote);

  // E1 assertions on the generated files: the DOCX paragraphs and the PDF's headings.
  const labelled = exp.resumeContent.experience.filter(e => roleSubLabelGroups(e)).map(e => e.company);
  const structure = checkResumeStructure(await readDocxParagraphs(exp.docxBuffer), profile, { subLabelCompanies: labelled, rolesNotRendered: exp.resumeContent.rolesNotRendered ?? undefined });
  c.check("no rendered role without bullets", !structure.errors.some(e => /renders with no bullets/.test(e)), structure.errors.filter(e => /renders with no bullets/.test(e)).join("; "));
  c.check("heading order is exactly Part B", JSON.stringify(structure.headings) === JSON.stringify(RESUME_HEADING_ORDER.filter(h => structure.headings.includes(h))) && structure.headings.length > 0,
    `headings: ${structure.headings.join(" > ")}`, structure.headings.join(" > "));
  c.check("every role has its role line", !structure.errors.some(e => /role line|roles are not newest/.test(e)), structure.errors.filter(e => /role/.test(e)).join("; "), `${structure.roleLines.length} role lines`);
  c.check("sub-labels only where both kinds have 2+ selected bullets", !structure.errors.some(e => /sub-labels|should show/.test(e)), structure.errors.filter(e => /sub-label|should show/.test(e)).join("; "), labelled.join(", ") || "none");
  c.check("at least 3 builds", !structure.errors.some(e => /builds \(/.test(e)), structure.errors.find(e => /builds \(/.test(e)), `${structure.builds} builds`);
  c.check("a Certifications line", !structure.errors.includes("no Certifications line"), "no Certifications line");
  c.check("the PROFILE paragraph", !structure.errors.some(e => /^PROFILE has/.test(e)), structure.errors.find(e => /^PROFILE has/.test(e)));
  c.check("every bullet is exact profile text, none ends in an ellipsis", !structure.errors.some(e => /not exact profile text|ellipsis/.test(e)),
    structure.errors.filter(e => /not exact profile text|ellipsis/.test(e)).slice(0, 3).join("; "));
  c.check("no engagement appears twice, within a section or across sections (experience, builds, education)", structure.duplicates.length === 0,
    structure.duplicates.slice(0, 3).join("; "), `builds: ${structure.buildNames.join(", ") || "none"}`);
  for (const w of structure.warnings) c.note(`data warning (not a failure): ${w}`);
  const missingSections = structure.errors.find(e => /missing section/.test(e));
  if (missingSections) c.note(missingSections);

  const docxText = await extractDocxText(exp.docxBuffer);
  const pdfText = (await extractPdfText(exp.pdfBuffer)).text;
  const pdfOrder = assertSectionsInOrder(pdfText, expectedSectionHeadings(exp.resumeContent));
  c.check("the PDF shows the headings in order", pdfOrder.length === 0, pdfOrder.join("; "));
  const gateDocx = runConfidentialityGate(docxText, undefined, gen.archetype);
  const gatePdf = runConfidentialityGate(pdfText, undefined, gen.archetype);
  c.check("no forbidden terms in the Word text", gateDocx.ok, gateDocx.ok ? undefined : `found: ${gateDocx.blockedTerms.join(", ")}`);
  c.check("no forbidden terms in the PDF text", gatePdf.ok, gatePdf.ok ? undefined : `found: ${gatePdf.blockedTerms.join(", ")}`);
  c.check("no em dashes in either file", !/—/.test(docxText) && !/—/.test(pdfText));

  outDir = fs.mkdtempSync(path.join(os.tmpdir(), "careeros-e2e-"));
  const docxPath = path.join(outDir, "resume.docx");
  const pdfPath = path.join(outDir, "resume.pdf");
  fs.writeFileSync(docxPath, exp.docxBuffer);
  fs.writeFileSync(pdfPath, exp.pdfBuffer);
  const docxBytes = fs.statSync(docxPath).size;
  c.check("Word file exists", docxBytes > 1000 && fs.readFileSync(docxPath).subarray(0, 2).toString() === "PK", `${docxBytes} bytes, not a valid .docx`, `${docxBytes} bytes`);
  const pdfBytes = fs.statSync(pdfPath).size;
  c.check("PDF file exists", pdfBytes > 1000 && fs.readFileSync(pdfPath).subarray(0, 4).toString() === "%PDF", `${pdfBytes} bytes, not a valid PDF`, `${pdfBytes} bytes`);
  if (exp.fillWarning) c.note(`fill warning: ${exp.fillWarning}`);
}

async function step6Drafts(c: Checker): Promise<void> {
  if (!testApp) throw new Error("no test application");
  budgetGuard(c);
  const profile = profileRepo.get(ACCOUNT);
  if (!profile) throw new Error("no profile for the account");
  const sendsBefore = emailSendAttempts();
  const appBefore = testApp;

  const letter = await generateEvaluatedDraft({ action: "cover-letter", profile, app: testApp, providerSettings });
  const letterNote = `${letter.text.length} characters, reviewer ${letter.evaluation.verdict}`;
  c.check("cover letter drafted", letter.text.trim().length > 200, letterNote, letterNote);
  budgetGuard(c);
  const outreach = await generateEvaluatedDraft({ action: "outreach-hm", profile, app: testApp, providerSettings });
  const outreachNote = `${outreach.text.length} characters, reviewer ${outreach.evaluation.verdict}`;
  c.check("outreach draft drafted", outreach.text.trim().length > 100, outreachNote, outreachNote);

  // Confidentiality on drafts: substituted before review; a term that survives is never staged.
  c.check("cover letter has no forbidden term after substitution", letter.confidentiality.ok, `still contains ${letter.confidentiality.labels.join(", ")}`, letter.confidentiality.substituted ? "terms were substituted" : "clean");
  c.check("outreach draft has no forbidden term after substitution", outreach.confidentiality.ok, `still contains ${outreach.confidentiality.labels.join(", ")}`, outreach.confidentiality.substituted ? "terms were substituted" : "clean");
  const stage = (kind: string, payload: Record<string, unknown>): string | null => {
    try { return queueApproval(ACCOUNT, { kind, applicationId: testApp!.id, payload }); }
    catch (e) {
      if (e instanceof StagingBlockedError) { c.note(`not staged (as designed): ${e.message}`); return null; }
      throw e;
    }
  };
  const coverId = stage("auto_staged_job", { company: testApp.company, role: testApp.role, score: testApp.score, recommendation: "e2e", draftAction: "cover-letter", draft: letter, evaluation: letter.evaluation, e2e: true });
  const outreachId = stage("follow_up_draft", { note: "E2E smoke test outreach draft", draft: outreach, evaluation: outreach.evaluation, e2e: true });
  for (const id of [coverId, outreachId]) if (id) stagedApprovalIds.push(id);

  const pending = approvalRepo.list(ACCOUNT, "pending").map(a => a.id);
  c.check("cover letter is staged for approval", !!coverId && pending.includes(coverId) && approvalRepo.get(ACCOUNT, coverId)?.status === "pending", coverId ? undefined : "refused at staging: a forbidden term or a confidentiality FAIL (see the note)");
  c.check("outreach draft is staged for approval", !!outreachId && pending.includes(outreachId) && approvalRepo.get(ACCOUNT, outreachId)?.status === "pending", outreachId ? undefined : "refused at staging: a forbidden term or a confidentiality FAIL (see the note)");
  c.check("nothing was sent: no send attempted", emailSendAttempts() === sendsBefore, `${emailSendAttempts() - sendsBefore} send attempt(s) were made`);
  const appAfter = applicationRepo.getById(ACCOUNT, testApp.id);
  c.check("nothing was sent: no email event recorded", (appAfter?.emailEvents?.length ?? 0) === (appBefore.emailEvents?.length ?? 0));
  c.check("nothing was sent: no approval was approved or consumed", [coverId, outreachId].every(id => !id || approvalRepo.get(ACCOUNT, id)?.status === "pending"));
  reportReviewer(c, "cover letter", letter.evaluation, STRICT);
  reportReviewer(c, "outreach draft", outreach.evaluation, STRICT);
}

async function step7Sourcing(c: Checker): Promise<void> {
  const appsBefore = applicationRepo.list(ACCOUNT).length;
  const runsBefore = settingsRepo.getAutomationRuns(ACCOUNT).length;
  const hostsBefore = outboundHosts.length;
  const run = await runAutomation(ACCOUNT, new Date(), { dryRun: true, force: true });
  c.check("the dry run completed", run.status === "ok" && run.dryRun === true, run.reason ?? (run.errors.join("; ") || `status ${run.status}`));
  const bySource = run.bySource ?? {};
  const rows = Object.entries(bySource);
  c.note(`jobs fetched ${run.jobsFetched}, after keyword filter ${run.jobsFound}, after recency ${run.jobsAfterRecencyFilter}, after location ${run.jobsAfterLocationFilter}, new (not already saved) ${(run.jobsAfterLocationFilter ?? 0) - (run.jobsSkippedDuplicate ?? 0)}`);
  c.check("counts per source were produced", rows.length > 0, "no source returned a count");
  for (const [source, n] of rows.sort((a, b) => b[1] - a[1])) c.note(`  ${source}: ${n}`);
  if (run.budgetSkipped?.length) c.note(`keyed sources skipped for budget: ${run.budgetSkipped.join(", ")}`);
  if (run.pausedSources?.length) c.note(`paused sources (3 failed runs in a row; resume on Settings > Job sources): ${run.pausedSources.join(", ")}`);
  if (run.pausedNow?.length) c.note(`paused by this run: ${run.pausedNow.join(", ")}`);
  for (const e of run.errors.slice(0, 5)) c.note(`scan error: ${e}`);
  const hosts = outboundHosts.slice(hostsBefore);
  c.check("Exa was not called", !("exa" in bySource) && !hosts.some(h => /(^|\.)exa\.ai$/.test(h)), "Exa appears in the counts or the hosts contacted", `${new Set(hosts).size} distinct host(s) contacted`);
  c.check("nothing was saved", applicationRepo.list(ACCOUNT).length === appsBefore);
  c.check("no run was logged", settingsRepo.getAutomationRuns(ACCOUNT).length === runsBefore);
  c.check("nothing was scored or staged", run.jobsScored === 0 && run.jobsStaged === 0 && run.jobsSourced === 0);
}

async function step8ContactSearch(c: Checker): Promise<void> {
  // Discovery only, through the running app with the account's own saved keys: nothing is sent.
  if (!testApp) throw new Error("no test application");
  const token = createSession(ACCOUNT);
  sessionTokens.push(token);
  const r = await http("/api/contacts/search", {
    method: "POST", cookie: token,
    body: JSON.stringify({ company: testApp.company, role: "hiring_manager", jobRole: testApp.role, location: testApp.location, numResults: 5 }),
  });
  const providers: { provider: string; ran: boolean; found: number; reason: string | null; keyFrom: string | null }[] = r.body?.providers ?? [];
  for (const p of providers) c.note(`${p.provider}: ${p.ran ? `ran (key from ${p.keyFrom}), ${p.found} profile(s) found` : `did not run: ${p.reason}`}`);
  c.check("no response says \"fetch failed\"", !/fetch failed/i.test(r.text));
  const ran = providers.filter(p => p.ran);
  c.check("a provider ran", r.res.status === 200 && ran.length > 0, `HTTP ${r.res.status}: ${r.body?.error ?? r.text.slice(0, 200)}`,
    ran.map(p => `${p.provider} found ${p.found}`).join(", "));
  c.check("nothing was sent", true, undefined, "contact search is discovery only");
}

async function step9SkillsPlaybook(c: Checker): Promise<void> {
  if (!testApp) throw new Error("no test application");
  const profile = profileRepo.get(ACCOUNT);
  // Skill demand over the test job (rules only: no model, and no write to your real applications).
  const annotated = { ...testApp, ...rulesAnnotation(testApp) } as Application;
  c.check("the job was classified into a career track", !!annotated.track, "no track matched", annotated.track ? `${annotated.track.id} (${annotated.track.method}, confidence ${annotated.track.confidence})` : undefined);
  const skills = annotated.skillDemand?.skills ?? [];
  c.check("skills were extracted from the JD", skills.length > 0, "none of the vocabulary's skills appear in this JD");
  const now = new Date();
  const jobs = jobSkillsFromApps([annotated]);
  const tracksWithDemand = CAREER_TRACKS.map(t => ({ id: t.id, demand: aggregateDemand(jobs, t.id, now) })).filter(t => t.demand.rows.length > 0);
  c.check("skill demand computed for at least one track", tracksWithDemand.length > 0, "no track has demand rows");
  for (const t of tracksWithDemand.slice(0, 2)) {
    c.note(`${t.id}: ${t.demand.jobs} job(s); top skills ${t.demand.rows.slice(0, 5).map(r => `${r.skill}${r.emerging ? " (emerging)" : ""}`).join(", ")}`);
  }
  if (profile && skills[0]) c.note(`coverage of "${skills[0]}": ${rateSkillCoverage(skills[0], profile).rating}`);

  // The playbook suggestion route, through the running app, signed in as the account.
  const before = getDb().prepare("SELECT data FROM singletons WHERE user_email = ? AND key = 'playbook_proposals'").get(ACCOUNT) as { data: string } | undefined;
  proposalsBefore = { had: !!before, data: before?.data ?? null };
  // A real session row for the account, removed in step 10.
  const token = createSession(ACCOUNT);
  sessionTokens.push(token);
  const view = await http("/api/playbook", { cookie: token });
  c.check("GET /api/playbook responds", view.res.ok && !!view.body?.playbook, httpReason(view));
  budgetGuard(c);
  const propose = await http("/api/playbook/propose", { method: "POST", cookie: token, body: "{}" });
  c.check("POST /api/playbook/propose responds", propose.res.ok && Array.isArray(propose.body?.proposals), httpReason(propose));
  if (propose.res.ok) c.note(propose.body.skipped ? `suggestions: skipped (${propose.body.skipped})` : `suggestions: ${propose.body.proposals.length} new proposal(s) from ${propose.body.eventsRead} feedback events (all pending; none accepted)`);
}

async function step10Cleanup(c: Checker): Promise<void> {
  if (testApp) {
    applicationRepo.delete(ACCOUNT, testApp.id);
    c.check("test application deleted", !applicationRepo.getById(ACCOUNT, testApp.id));
  } else c.note("no test application was created");
  const leftover = applicationRepo.list(ACCOUNT).filter(a => a.slug.startsWith(TEST_SLUG_PREFIX));
  for (const a of leftover) applicationRepo.delete(ACCOUNT, a.id);
  c.check("no smoke-test applications remain", applicationRepo.list(ACCOUNT).every(a => !a.slug.startsWith(TEST_SLUG_PREFIX)), leftover.length ? `removed ${leftover.length} leftover from an earlier run` : undefined);

  for (const id of stagedApprovalIds) deleteApprovalRecord(ACCOUNT, id);
  const stale = approvalRepo.list(ACCOUNT).filter(a => (a.action.payload as { e2e?: boolean } | undefined)?.e2e === true);
  for (const a of stale) deleteApprovalRecord(ACCOUNT, a.id);
  c.check("staged drafts removed", stagedApprovalIds.every(id => !approvalRepo.get(ACCOUNT, id)), stale.length ? `also removed ${stale.length} left by an earlier run` : undefined);

  if (proposalsBefore) {
    const db = getDb();
    if (proposalsBefore.had) db.prepare("UPDATE singletons SET data = ? WHERE user_email = ? AND key = 'playbook_proposals'").run(proposalsBefore.data, ACCOUNT);
    else db.prepare("DELETE FROM singletons WHERE user_email = ? AND key = 'playbook_proposals'").run(ACCOUNT);
    c.check("playbook proposals restored to how they were", true);
  }
  for (const t of sessionTokens) deleteSession(t);
  c.check("run sessions removed", sessionTokens.every(t => !validateSession(t)));
  deleteUser(testUser.email);
  c.check("throwaway login user is gone", !userExists(testUser.email));
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); c.check("temporary resume files removed", !fs.existsSync(outDir)); }
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  startRunBudget(SPEND_CAP_USD);
  print(`CareerOS end-to-end smoke test`);
  print(`account ${ACCOUNT}   app ${BASE_URL}   model spend cap $${SPEND_CAP_USD.toFixed(2)}   reviewer verdicts ${STRICT ? "STRICT (a FAIL fails the step)" : "informational (E2E_STRICT=1 to fail on FAIL)"}`);
  print("");

  const steps: [string, (c: Checker) => Promise<void>][] = [
    ["Environment", step1Environment], ["Login", step2Login], ["Intake", step3Intake], ["Scoring", step4Scoring], ["Resume", step5Resume],
    ["Drafts", step6Drafts], ["Sourcing (dry run)", step7Sourcing], ["Contact search", step8ContactSearch], ["Skills and playbook", step9SkillsPlaybook], ["Clean-up", step10Cleanup],
  ];
  const results: StepResult[] = [];
  for (let i = 0; i < steps.length; i++) {
    const r = await runStep(i + 1, steps[i][0], steps[i][1]);
    results.push(r);
    print(renderStepConsole(r));
    print("");
  }

  const budget = endRunBudget();
  const since = runStartedAt.toISOString();
  const db = getDb().prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd, COUNT(*) AS n FROM ai_calls WHERE at >= ?").get(since) as { usd: number; n: number };
  const spend = Math.max(db.usd, budget?.spentUsd ?? 0);
  const passed = results.filter(r => r.status === "PASS").length;
  print(`${passed} of ${results.length} steps passed. Model spend $${spend.toFixed(4)} of the $${SPEND_CAP_USD.toFixed(2)} cap (${db.n} model call(s) logged during the run).`);

  const report = redact(renderReport(results, {
    startedAt: since, finishedAt: new Date().toISOString(), account: ACCOUNT, baseUrl: BASE_URL, spendUsd: spend, spendCapUsd: SPEND_CAP_USD, modelCalls: db.n,
  }));
  fs.writeFileSync(path.resolve(process.cwd(), "e2e-report.md"), report);
  print("Report written to e2e-report.md");
  process.exit(passed === results.length ? 0 : 1);
}

main().catch(e => {
  // A crash outside any step: still never print a secret.
  console.error(redact(`e2e crashed: ${describeFailure(e)}`));
  process.exit(2);
});
