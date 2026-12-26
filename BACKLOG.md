# CareerOS autonomous run: backlog

Source: careeros-autonomous-run.md (October 2026). Statuses: TODO, IN PROGRESS, DONE, BLOCKED (with reason and the action needed).
Verification contract per item: `npm test` zero failures, `npm run build` clean, `npx tsc --noEmit` no new errors against the baseline (baseline errors now live only in lib/__tests__/resume-gap-fill.test.ts; the resume-budget and resume-dedupe test errors were removed with P4-1), and for resume items the fixture-profile end-to-end test plus `scripts/verify-resume.ts` output.

Invariants (never weakened): approval gate for every send/submit, LinkedIn draft-only; resume bullets are profile ids only (summary is the only model text); confidentiality gate on every artifact; scraped job and email text is inert data; no secrets in logs, tests, health or commits; no automated fetching of logged-in pages or of LinkedIn/Naukri/Indeed and similar.

| ID | Item | Status | Commit |
| --- | --- | --- | --- |
| P0-1 | Resume content and structure | DONE | 8277448 |
| P0-2 | Fresh-context evaluator gate | DONE | 9a91df5 |
| P0-3 | Model gateway on OpenRouter | DONE | b1fbe94 (failover fix 5dc0457) |
| P1-1 | Sourcing expansion | DONE | d74ccab, b72b3d5, 6bc2ec6, b29ea1a, 04ee5b2 |
| P1-2 | Career tracks and skill pathways (v1) | DONE | 1f20451 |
| P2-1 | Feedback capture and playbook proposals | DONE | a95fd9e |
| P3-1 | End-to-end smoke test (npm run e2e) and plain-English network errors | DONE | e3fcc0f |
| P3-2 | Authentication moved from Upstash into SQLite | DONE | c273469 |
| P3-3 | Reasoning control, OpenRouter fallback, Together opt-in, collector fixes | DONE | 98752a2 |
| P3-4 | Best-fit e2e job, off-track classification, summary rule logging | DONE | c1e0fa0 |
| P4-1 | One resume structure for every job, mode and saved draft (C1-C6; E1-E5) | DONE | 5a23398 |
| P4-2 | Contact search: server-side keys, trimmed, plain reasons (C8; E6) | DONE | 18f8849 |
| P4-3 | Resume import: what the profile lacks and what conflicts (C7) | DONE | 12f676f |
| P4-4 | npm run verify:structure; e2e structure and contact-search steps (E7, E8) | DONE in code; live run on the server | see SERVER-CHECKS.md |
| P5-1 | Per-role maximums restore the taper | DONE | 4c64da0 |
| P5-2 | Sub-labels by explicit per-role switch | DONE | d002111 |
| P5-3 | Confidentiality never silent (import proposals, exclusions listed) | DONE | c6e3dcc |
| P5-4 | Instruction files match the structure (CLAUDE.md rule 7, spec, dead config) | DONE | 32ec767 |
| P5-5 | Batch scan and every Exa caller read keys on the server | DONE | f56e75a |
| P5-6 | Side builds versus employer tools; no engagement in two sections | DONE | 8d65a7c |
| P5-7 | Profile health check (npm run check:profile and the profile page) | DONE | 1c82287 |
| P5-8 | Confidentiality status names its term and item, or says ok | DONE | c6e3dcc |
| P5-9 | Reviewer judges Version A and Version B separately | DONE | 6ba9922 |
| P5-10 | verify:structure without a slug | DONE | 9f1a71d |
| P5-11 | probe:sources; a source pauses after 3 failed runs | DONE | 88bae37 |
| P6-1 | Drafts get the confidentiality substitution and gate; a term blocks staging | DONE | 09b69bd |
| P6-2 | Punctuation never excludes content (em dashes repaired everywhere) | DONE | d807a9e |
| P6-3 | Only confirmed side builds render in INDEPENDENT BUILDS | DONE | 81eda57 |
| P6-4 | No engagement twice, within a section or across sections | DONE | 284c8de |
| P6-5 | "Show on resume" per role; no role rendered without bullets | DONE | b94acdc |
| P6-6 | Years of experience verbatim from the profile; other figures fail | REVERTED by P7-1 (wrong diagnosis) | a80581a |
| P6-7 | LinkedIn intake cleaned before extraction; repair:linkedin | DONE | ddcb704 |
| P6-8 | Sources: Salesforce wd12, Workday verification, The Muse removed, retries, scheduled-only pausing | DONE | 430fbac |
| P6-9 | Health check: years, em dashes, empty roles, kind evidence | DONE | ff227d0 |
| P7-1 | Years framework restored: Part 3 table chosen per job, reason shown, per-application override | DONE | fa85613 |

## P0-1 Resume content and structure
Status: DONE

Rules 1-5 and 7-9 were already built in 2fe1c57 (verified against each rule; tests in lib/__tests__/resume-rebuild.test.ts):
1. Confidentiality: PX Pulse / Haus Nous / Haus-Nous as regex block terms, every spelling tested; substitution and the generation-time gate cover every field (summary, scope lines, bullets, skills, education, links).
2. No projects section on any archetype; generation and refine never read profile.projects.
3. Outcome-clause eligibility, JD relevance first with impact as tiebreak, per-employer relevance order, top-5 requirement extraction with a thin-JD flag.
4. Summary: 3 sentences / ~60 words, identity + years + position, concrete JD answers, banned and repeated-figure checks, one retry then repair; spec Part 8 updated.
5. Scope lines under the role title; sub-labels only where both categories exist; Aranca AI strategy pin for AI JDs; cost modelling engine eligible.
7. Recency taper with relevance threshold; export warns instead of padding.
8. Satellite and publications education lines.
9. Thousands-separator and headline-figure bolding.

Gap closed in this item: rule 6 now requires every listed skill to be evidenced by a SELECTED bullet (config skillEvidencePatterns, else word match). Unevidenced skills are dropped at generation and again after export's measure-and-fill (a dropped bullet may have been the only evidence). The evidence is stored on the resume (skillEvidence) and verify-resume prints each skill with its evidencing bullet id.

Verification: npm test 910 passed (2 opt-in skipped); RESUME_LIVE_EXPORT=1 real LibreOffice export test passed for a capital and an AI JD (2 pages, under-fill warning shown, confidentiality on DOCX and PDF passed); npm run build clean; tsc no new errors.

## P0-2 Fresh-context evaluator gate
Status: DONE

Existing: a one-pass adversarial resume audit (app/api/resume/audit, shown in the builder). It stays as the hiring-side score; the new gate is separate.
- lib/server/services/evaluator.ts: a separate model call on task "evaluator" (structured-task chain; AI_MODEL_EVALUATOR override) whose prompt contains only the finished artifact and the JD's top requirements, never the generation prompt.
- lib/evaluation.ts: default-FAIL rubric. Criteria: covers each top JD requirement; every listed skill is evidenced (resume); enough quantified outcomes for the length; no figure or engagement repeated; no fluff or banned phrases; confidentiality clean; summary within its limits (resume). A model criterion passes only with evidence quoted VERBATIM from the artifact, AND-ed with deterministic checks (coverage, skill evidence, quantified ratio, repeated figures/engagements, banned phrases, the confidentiality gate, summary rules). An omitted criterion or an evaluator error fails.
- withEvaluatorGate: on FAIL, regenerate once with the findings in the prompt; if it still fails, the findings travel with the artifact. An evaluator outage is not retried.
- Wired into: resume generation (/api/generate resume and the autopilot draft service), cover letters and outreach (outreach-hm, linkedin-dm, referral-dm, ceo-cold-email) on the application page, the contacts panel and autopilot / follow-up staging (verdict in the approval payload).
- Stored with the application (Application.evaluations[kind]) and shown in the resume builder, the resume panel, the draft output panel, the contacts panel and the approvals queue (app/evaluation-panel.tsx).
- verify-resume prints the verdict and every criterion.
- Tests: lib/__tests__/evaluator.test.ts with captured fixtures (fixtures/evaluator: pass, fail, fail-then-pass, fail-then-fail, outage, fresh context) plus a resume-path test in resume-rebuild.test.ts.

Assumption: drafts use the parsed JD key requirements (top 5) for coverage, without a second extraction call.

Verification: npm test 923 passed (2 opt-in skipped); npm run build clean; tsc no new errors.

## P0-3 Model gateway on OpenRouter
Status: DONE

- OpenRouter as an OpenAI-compatible provider (OPENROUTER_API_KEY, server env). Each call sends the task's chain as OpenRouter's native fallback list ("models"), with provider routing { data_collection: "deny" } and usage accounting on.
- Chains (config/model-chains.json): structured = GLM-5.3-Flash, DeepSeek V4.1 Flash, GLM-5.3; writing = GLM-5.3, Kimi K3, Claude Sonnet 5.5; vision = Qwen3.8-27B then the existing Together vision fallbacks. Tasks map to chains (structured: scoring, JD extraction, requirement map, resume selection, gap analysis, evaluator, skill extraction, profile extraction, form answers, company discovery, audit; writing: drafting, the summary rewrite, cover letters, outreach, pitches).
- ASSUMPTION / server check: the sandbox could not reach https://openrouter.ai/api/v1/models (egress proxy refused), so the ids are best-effort slugs kept in config: z-ai/glm-5.3-flash, deepseek/deepseek-v4.1-flash, z-ai/glm-5.3, moonshotai/kimi-k3, anthropic/claude-sonnet-5.5, qwen/qwen3.8-27b. `npm run check:models` validates every configured id against the live list (SERVER-CHECKS.md).
- Every chain is editable in Settings > Model gateway (admin only; stored server-wide because the keys are server-wide).
- Attempt order: a BYO Anthropic/OpenAI key (if the user chose one), then OpenRouter, then Together as the last fallback when TOGETHER_API_KEY exists, with the existing failover rules (401/402/403/429/5xx, 400/404 model_not_available/model_not_found) plus OpenRouter empty content.
- Call log: every call logs and records provider, requested chain, served model, prompt/completion/reasoning tokens and cost (ai_calls table, newest 5000 kept). Settings shows the recent calls per task and which model served each.
- Health: /api/health is public liveness only. Live probes moved to /api/health/models (login required, cached 10 minutes, ?refresh=1).
- Spend guard: monthly cap per paid provider (openrouter, together, anthropic, openai) in Settings; at the cap the provider is skipped and the call falls through; all capped gives a clear error. OpenRouter cost comes from its usage report; others are estimated from config prices.
- Fixed: follow-up and form-answer services cast every provider to "together" and dropped the user's key.
- Tests: lib/__tests__/ai-gateway.test.ts (chains, request shape, served-model record, no keys in logs, failover to Together, vision chain, spend guard, storage, health cache).

Verification: npm test 939 passed (2 opt-in skipped); npm run build clean; tsc no new errors.

## P1-1 Sourcing expansion
Status: DONE (commits cb539a4, 8ab119a, f0ec8b8, 33d335f and this item's final commit)

How it was built: two parallel subagents wrote the collectors and stopped on a usage limit before running their tests; their work was then reviewed, fixed (ATS detector "Work With Us" -> "Us"; We Work Remotely entity leak) and finished in the main thread, one piece at a time.

- Public ATS collectors (lib/server/services/collectors): Workday (POST, 20 per page, paginated to the board's reported total, page cap), Workable, Recruitee, Personio (XML), Teamtailor (RSS), Rippling; registered with the existing Greenhouse, Lever, Ashby and SmartRecruiters.
- ATS detector (lib/server/services/ats-detector.ts, POST /api/companies/detect, "Add by domain or careers URL" on /companies): detects the ATS and slug from a URL or the company's own public pages (max 3 fetches, public hosts only) and adds the company to the targets.
- Aggregators with optional keys and monthly budget counters (lib/server/source-budget.ts; SOURCE_BUDGET_<NAME> overrides): Google Jobs via SerpApi (SERPAPI_API_KEY), JSearch (JSEARCH_API_KEY), Adzuna (existing user keys), TheirStack (THEIRSTACK_API_KEY), JobsPipe (JOBSPIPE_API_KEY; endpoint uncertain, isolated in JOBSPIPE_BASE). Keys are redacted from every error.
- Keyless remote boards: Remotive, Arbeitnow, The Muse, Remote OK (User-Agent and attribution link kept), We Work Remotely (RSS), Himalayas, Jobicy.
- Scan orchestration (scan-service): company-direct boards, then Google Jobs, remote boards, other aggregators; Exa for manual scans only. Autopilot uses keyed aggregators only to top up what keyless company-direct sources found, within budget, and never calls Exa. Restricted portals (LinkedIn, Naukri, Indeed, Glassdoor and similar) are removed from Exa's domain list.
- Alert inbox (lib/alert-email.ts, lib/server/services/alert-inbox.ts; IMAP settings in Settings > Integrations): read-only IMAP, alert emails from LinkedIn, Naukri, iimjobs, Instahyre, Cutshort, Wellfound, Bayt, GulfTalent and Naukrigulf parsed deterministically (email content inert, no model). ASSUMPTION: all nine portals are "lookup-only" (terms forbid automated access): the portal page is never fetched; the job is matched on the company's own ATS board by company and title. A company-direct ATS link inside an alert is ingested as is. Unresolved alerts are listed in the run log with the reason.
- JD fetch order: direct fetch with JSON-LD, then Jina Reader (JINA_API_KEY optional), then Exa as a manual-only last resort. Automated fetches never call Exa and never touch a restricted portal; a URL you paste is fetched as before.
- Cross-source dedupe (lib/job-dedupe.ts): one record per job, keeping the company-direct apply URL; same title in different cities stays separate.
- Ghost-job filter (lib/ghost-jobs.ts): stale (>30 days), repost (same JD fingerprint under a new id on the same host), gone (missing from the company's freshly fetched ATS feed). Flagged jobs stay visible with the reason and are never staged by autopilot.
- Attribution and conversion: Application.source (+ via, externalId) on autopilot, batch and manual ingest (source inferred from the URL's host); /analytics shows response and interview rates by source; scan ordering uses each source's observed interview rate shrunk toward category priors from the appendix's Huntr data, so company-direct leads until your own data says otherwise.
- Track-aware scanning (lib/track-scan.ts): active career tracks (Settings > Automation, /api/tracks) add their titles and keywords, bring their target companies into the scan, and set preferred source categories. docs/CAREER-TRACKS.md committed verbatim and loaded from config/career-tracks.json.
- Fixtures: ALL collector and alert-email fixtures are reconstructed from documented shapes (no network in the sandbox). `npm run capture:fixtures` on the server makes one live request per keyless source, reports mapping, and saves raw captures to lib/__tests__/fixtures/collectors/live/.
- Tests: collectors-ats, ats-detector, collectors-aggregators, sourcing, scan-orchestration, jd-fetch-order, track-scan, automation-service (autopilot sourcing).

Verification: npm test 1157 passed (2 opt-in skipped); npm run build clean; tsc no new errors.

## P1-2 Career tracks and skill pathways (v1)
Status: DONE

- docs/CAREER-TRACKS.md committed verbatim from the appendix (in P1-1's final commit) and loaded from config/career-tracks.json: consulting_strategy, ai_deployment_strategy, forward_deployed_engineer, venture_capital, each with titles, keywords, must-have and emerging skills, evaluation formats, sourcing and seeded pathways (each pathway lists the skills it covers).
- Classification (lib/skill-demand.ts, lib/server/services/track-service.ts): every ingested JD gets a track and its resume archetype. Rules first (title match, then keywords); when two tracks are close, autopilot confirms with the structured model. Batch and manual ingest use rules; /skills annotates older applications by rules. Manual override on the application page (track select); a manually set track's archetype is used for the resume unless an archetype is chosen explicitly. ASSUMPTION: ai_deployment_strategy maps to the consulting resume archetype (engagement-delivery framing), forward_deployed_engineer to ai_ml_engineering, venture_capital to vc_investing.
- Skill demand: skills extracted per job by rules against config/skill-vocabulary.json (synonyms merge to one canonical name) and, in autopilot or via "Refine with model" on /skills (10 jobs per click), by the model on the structured chain, unioned and normalised. Stored per job (Application.skillDemand). Aggregated per track over a rolling 90 days with counts and shares; "emerging" when the last-30-day share is at least 1.5x the previous-60-day share and the skill appears in 2+ recent jobs.
- Coverage: strong / weak / none per demanded skill from bullet-level evidence, the requirement map's definitions applied deterministically (strong = a bullet evidences it with a number or scope marker; weak = only unquantified evidence; none = nothing), with the verbatim evidencing bullet.
- /skills page (app/skill-tracks.tsx above the existing skill builder): per active track (all four when none chosen), demand ranking, emerging flags, coverage with evidence, gaps, and a pathway per gap. Seeded pathways from the appendix; a gap without a seed gets a model-drafted pathway (steps, proof artifact, time estimate) marked DRAFT until accepted or edited.
- Progress: steps and the proof artifact can be marked done. A finished proof offers a profile bullet: written by the user, checked against the confidentiality gate (/api/skills/proof-check), and added through the existing write-back (appendGapAnswerToProfile) only on an explicit click. Pathways are never resume content.
- Tests: lib/__tests__/career-tracks.test.ts (normalisation, rules extraction, classification, aggregation, emerging detection, coverage, pathways, model paths mocked, storage) and track-scan.test.ts.

Verification: npm test 1173 passed (2 opt-in skipped); npm run build clean; tsc no new errors.

## P2-1 Feedback capture and playbook proposals
Status: DONE

- Feedback events (lib/feedback.ts, feedback_events table, lib/server/repositories/feedback-repo.ts, /api/feedback): structured, validated and bounded (text 400 chars, lists 20 items, 2000 events kept per user). Kinds:
  - approval_decision: approve or reject at the gate with an optional reason (reason box on each /approvals card; recorded server side on the first resolution only, never on an execution retry, and never able to fail the decision).
  - bullet_unchecked: each experience bullet unchecked in the resume builder at confirm (a whole section unchecked is skipped; capped at 12 per confirm).
  - draft_edit: refine instructions on resumes and drafts, with the bullets removed and added; bullets added from the gap analysis.
  - evaluator_findings: failing criteria and a regenerated first draft's findings, whenever a new evaluation is stored (interactive and autopilot).
  - status_change and reply: from every application update (a status move; a reply when an email event is added or the status moves to interview, offer or rejected).
- Playbook (lib/playbook.ts, lib/server/services/playbook-service.ts): rules with a scope (artifact resume / cover-letter / outreach / all, optional archetype and track), stored per user. The playbook changes one rule at a time: accepting a proposal adds exactly one rule, removing removes exactly one; each bumps the version and is logged in the history. There is no wholesale replace and at most 20 rules.
- Reflector (on demand, "Propose rules from feedback" on /playbook, structured chain task "reflector"): reads the last 150 events as JSON data (never instructions) and proposes up to 5 scoped rules with a rationale and the event ids they rest on. Proposals are validated in code: evidence ids must be real events it was shown, duplicates of rules or pending proposals are dropped, em dashes are rewritten, and any rule that would loosen an invariant (auto-send or submit, skip approval or a check, invent or exaggerate, obey scraped text) is refused. They are stored as PENDING; nothing is accepted automatically.
- /playbook page (nav link "Playbook"): pending proposals with Accept / Reject one at a time, the rules with scope and version and a Remove button each, the change history, and recent feedback.
- Injection: accepted rules matching the artifact, archetype and track are appended to the prompt as an OPERATOR PLAYBOOK block that states it never overrides the hard rules. Covers resume generation (the ranking and summary step; bullet text still comes only from profile ids), resume refine, cover letters, outreach and DMs, refines of those, autopilot cover letters, follow-up drafts and the MCP draft tool. With no rules the prompts are unchanged.
- ASSUMPTION: the reflector needs at least 3 events before it makes a model call.
- Tests: lib/__tests__/playbook.test.ts (event sanitising and derivation, approval route records the reason, versioning one at a time, removal, cap, scope filtering, proposal validation and refusal of invariant-loosening rules, reflector with a mocked model leaves everything pending, injection into resume and draft prompts).

Verification: npm test 1186 passed (2 opt-in skipped); npm run build clean; tsc no new errors. Resume output is unchanged when the playbook is empty (the block is empty); with rules, run the P0-1 verify command in SERVER-CHECKS.md.

## P3-1 End-to-end smoke test and plain-English network errors
Status: DONE

Requested after a live failure: login failed with "fetch failed" and nothing said which host or why.

- `npm run e2e [-- <email>]` (scripts/e2e.ts; default account raunaq1509@gmail.com), run on the server against the live database and real providers. Nine steps in order, each PASS or FAIL with the underlying reason, continuing after a failure; exit 0 only if all pass; writes e2e-report.md (gitignored):
  1. Environment: required setting names present (never values), outbound internet (OpenRouter, Greenhouse), every configured key accepted (new lib/server/services/key-health.ts: free read-only probes of OpenRouter, Together, Upstash, SerpAPI, Resend and a user's own Anthropic or OpenAI key; quota-costing keys are reported "configured, not probed"), plus the existing model health check (ids exist, Together serverless).
  2. Login: throwaway user created in Redis, wrong password refused, signed in through the real /api/auth/login, session accepted, signed out through /api/auth/logout, user deleted. A failure prints the host and error code.
  3. Intake: one live job from Anthropic's public Greenhouse board, fetched with the same code as pasting a URL on /ingest, fields parsed by the model (company, role, location checked), saved as a test application.
  4. Scoring: score, recommendation, and the model and provider that served the call.
  5. Resume: generated behind the reviewer gate, exported; checks two pages, the reviewer's verdict, no forbidden terms or em dashes in the Word and PDF text (re-checked independently of the export gates), and that both files exist and are valid.
  6. Drafts: cover letter and outreach draft staged as pending approvals; proves no send was attempted (a counter on the email channel), no email event, nothing approved or consumed.
  7. Sourcing: one autopilot scan in dry-run mode: counts per source; proves Exa was not called (no exa count and no request to an exa.ai host) and that nothing was saved or logged.
  8. Skills and playbook: track classification and skill demand for the test job (rules only, so none of your real applications is touched), then GET /api/playbook and POST /api/playbook/propose through the running app signed in as the account.
  9. Clean-up: test application, staged approvals, playbook proposals (restored to how they were) and any throwaway user are removed and verified gone.
- Spend cap: `startRunBudget` in lib/ai-gateway.ts adds up every call's cost in the process; once $1 (E2E_SPEND_CAP_USD) is reached further calls are refused with a RunBudgetError and their steps fail with that reason. The call that crosses the line completes, so the overshoot is at most one call. The playbook step's model call runs inside the app process, so it is gated before it starts and its cost is counted from the shared call log; the report shows the total.
- Secrets: values of any variable named like a key, token, secret or password, plus the keys saved in Settings, are removed from everything printed or written.
- No sending: the run sets CAREEROS_NO_OPERATOR_NOTIFY=1 (staging an approval normally emails the operator; this switch is honoured only by notify-operator.ts) and approvals are only staged.
- Dry run: `runAutomation(..., { dryRun: true })` scans, filters and counts; it does not read the alert inbox, fetch JDs, score, draft, save, stage, log, notify or mark anything gone, and it runs even when automation is disabled.
- Network errors (lib/net-error.ts, lib/server/route-error.ts): Node's "fetch failed" hides the real cause on error.cause. `describeNetworkError` finds the host and code (DNS, refused, timeout, reset, certificate) and says it in plain English; never a URL path, query or key. `installFetchDiagnostics` wraps fetch at server start (instrumentation.ts) and in the browser (client-net-shim), logging `[CareerOS net] request failed: host=... code=...` and rethrowing a NetworkError whose message is the plain sentence. All 29 route error handlers now use `errorResponse`, which logs the cause and answers 502 with `{ error, network: { host, code } }`; the login, register and admin-setup pages show it. The AI client retries a network failure like a 5xx and fails over to the next provider, naming the host.
- ASSUMPTION: the e2e runs the model-using steps in its own process (so the spend cap is enforced exactly) and uses HTTP only for login and the playbook routes, which need the running app. A run therefore fails steps 2 and 8 with a connection error (host and port shown) when the app is not running.
- Tests: lib/__tests__/net-error.test.ts, network-failures.test.ts (AI client failover and plain errors, run budget, login route 502 with host and code), e2e-smoke.test.ts (step runner, redaction, report, key check, no-send guards), and dry-run cases in automation-service.test.ts.

Verification: npm test 1215 passed (2 opt-in skipped); npm run build clean; tsc no new errors. The sandbox had no provider keys, no Greenhouse access and no running app, so a full live pass is for the server (SERVER-CHECKS.md). A run here against a scratch database printed every step's failure with its host and code, finished clean-up, wrote the report, and printed none of the fake secret values it was given.

## P3-2 Authentication moved from Upstash into SQLite
Status: DONE

Cause: the app's Upstash database was archived after 30+ days idle, so every sign-in failed with "fetch failed".

- lib/server/auth.ts: users (email, bcrypt hash, role, created), sessions (SHA-256 of a random 256-bit token, user, 30-day expiry) and invites (code, used, used by) are tables in careeros.db. Password hashing is unchanged (bcrypt, cost 12). Sign-in compares against a dummy hash for an unknown email, so "no such user" and "wrong password" look and time the same. The cookie is the same: httpOnly, SameSite=Lax, Secure in production, 30 days, but now holds only an opaque token; signing out deletes the session row, so a copied token dies too.
- The gate is now proxy.ts (renamed from middleware.ts, which Next 16 deprecates): Next 16 runs it on the Node runtime, so it validates the session against SQLite on every request (a forged or expired cookie is 401 on API routes and a redirect to /login on pages). Verified against a real `next start`.
- Removed: lib/kv.ts, the @upstash/redis dependency, UPSTASH_REDIS_REST_*, KV_REST_API_* and SESSION_SECRET (nothing signs a JWT any more) from code, .env.example, docker-compose, deploy scripts and docs. Login, register, logout, admin setup and invites make no outbound call (a test makes fetch throw and scans the source).
- `npm run create-admin -- <email>` (scripts/create-admin.ts): asks for the password twice without echo (works piped too), creates the admin or resets the password and signs the account out everywhere. When ADMIN_EMAIL is set, only that address is accepted. /api/admin/setup still works (SETUP_SECRET, ADMIN_EMAIL).
- Invites work as before (admin creates, one use each); registering is one transaction, so one invite creates one account and a refused sign-up does not burn it. New accounts are never admins.
- A failed sign-in always shows "Wrong email or password": wrong password, unknown email, even an internal error (its real cause goes to the server log). The login page shows that text for every failure.
- ASSUMPTION: accounts and invites that lived in Upstash are lost (it was archived), so there is no migration; the admin is recreated with create-admin. Application data is keyed by email, so it reappears for the same address.
- Tests: lib/__tests__/auth.test.ts (18): register with an invite, sign in (cookie flags, only the hash stored), sign out, expired and forged sessions, the gate, wrong password and unknown email, internal failure, admin create and reset, invites, setup route, the password prompt hides input, and no network call (fetch throws). The e2e smoke test and its key check no longer need Redis.

Verification: npm test 1233 passed (2 opt-in skipped); npm run build clean; tsc no new errors; a real `next start` check of create-admin, sign-in, protected route, forged cookie and sign-out.

## P3-3 Reasoning control, OpenRouter fallback, Together opt-in, collector fixes
Status: DONE

Cause, from the first live e2e run: GLM-5.3-Flash and GLM-5.3 on OpenRouter spent the whole max_tokens on reasoning (scoring 3000 of 3000, resume selection 6000 of 6000, drafting 2000 of 2000) and returned nothing; Together no longer serves Llama 3.3 70B serverless; a saved setting still named DeepSeek-V4-Pro; Workday answered 422 and The Muse 404.

- Reasoning (lib/ai-models.ts, lib/ai-client.ts): OpenRouter's model list reports `reasoning: { mandatory, supported_efforts }` per model; it is read and cached (6 hours; the old copy is kept if a refresh fails; a failed fetch is not retried for a minute). Each model of a chain now gets its own request and plan, instead of one request carrying the whole chain:
  - structured tasks: effort `none` where the model allows it and reasoning is not mandatory, otherwise the lowest supported effort; writing tasks: `low` (or the nearest supported);
  - max_tokens = the answer's budget + a reserve for what that effort can still use (none 0, minimal 1000, low 3000, medium 6000, high 12000...), within the model's limit and a 40,000 ceiling. GLM Flash scoring is now 3000 + 3000 = 6000 at effort low, not 3000 total at its default `max`;
  - empty content because reasoning used the budget: the same model is retried once with the next lower effort (or the same effort with a larger budget when none is lower); only if that is empty too does the chain move on;
  - every call logs `reasoning=[first|retry effort=... answer=... reserve=... max_tokens=... finish=... (why)]` (also on the call record).
  - Unknown model or unreachable list: no reasoning parameter is sent and a generous reserve is used.
- Together out of every default: a new `fallback` chain (config/model-chains.json, editable in Settings) holds a non-reasoning OpenRouter model, `meta-llama/llama-3.3-70b-instruct` (checked against the live model list: present, no reasoning support), tried after the task's chain fails. Together is used only for a model configured explicitly (`AI_MODEL`, `AI_MODEL_<TASK>`, `AI_FALLBACK_MODELS`, a model passed by the caller, or a Together model saved in provider settings) and the health check flags a non-serverless one by name. With nothing else configured at all, Together is still called with its default so the error says what is wrong. An unreachable host is not retried for every model: the call moves to the next provider.
- Migration (lib/server/model-settings-migration.ts, run from instrumentation.ts at start): clears a saved Together model setting that is known dedicated-only or that Together refuses on a live probe, logs each one cleared (`[CareerOS migration] cleared saved model setting for ...`), leaves a person's own Anthropic or OpenAI model and key alone, runs once (marker `model_settings_cleanup_v1`), and is not marked done if a probe was inconclusive (an outage or no Together key), so it tries again next start. That saved setting never changed any call (only the health check read it), which is why the health check no longer looks at saved settings.
- Health check and e2e step 1: only ids in a configured chain are checked against the OpenRouter list (now including `fallback`), and Together models only when configured explicitly. With none, no Together request is made.
- Config: the old `AI_MODEL=deepseek-ai/DeepSeek-V4-Pro` default is removed from .env.example, docker-compose, deploy scripts and docs (setup.sh used to write it into .env); the Together option in model settings is labelled as the gateway default.
- Workday 422 (lib/server/services/collectors/workday.ts): the scan query (every target title joined, with commas, quotes and OR) is cut to at most four plain words; a 422 on the first request is retried once with no search text; a 422 on a later page ends pagination and keeps what was found instead of discarding it or raising an error; requests carry the careers site's Origin and Referer; and a persisting failure now reports the start of Workday's own message (`Workday HTTP 422: ...`). ASSUMPTION: the sandbox could not reach salesforce.wd12.myworkdayjobs.com (egress blocked), so the cause could not be reproduced; the long search text is the most likely trigger and every plausible variant is handled and tested with mocks. SERVER-CHECKS.md has the exact request to confirm it live.
- The Muse 404: pages are numbered from 1 and the collector sent page=0. It now sends page=1 (still one request) and a 404 says which page was not found. ASSUMPTION: also unreachable from the sandbox; SERVER-CHECKS.md has the two curl calls that show it.
- Tests: ai-reasoning.test.ts (list parsing, plans, budgets, retry, per-request body, logging, cache), model-migration.test.ts, updated ai-gateway.test.ts and ai-client.test.ts for the new contract, Workday and Muse cases in collectors-ats.test.ts and collectors-aggregators.test.ts.

Verification: npm test 1268 passed (2 opt-in skipped); npm run build clean; tsc no new errors. Not verifiable here: live behaviour of the two collectors, and a live scoring, resume and draft run (no provider access); `npm run e2e` on the server is the check.

## P3-4 Best-fit e2e job, off-track classification, summary rule logging
Status: DONE

From the first full server e2e run: it picked an Account Executive sales role (the reviewer rightly failed the resume), that role was given the ai_ml_engineering archetype, an earlier infrastructure-operations role was classified consulting_strategy at confidence 0.4, and both resume generations logged summaryViolations=1.

1. e2e (scripts/e2e.ts, lib/e2e.ts): step 3 ranks the Anthropic board's postings by title against the career tracks (the app's own scoring: a track title match 5, each track keyword in the title 1; a title naming another function, such as sales or recruiting, never fits) and takes the top one, printing why and the next candidates. Steps 5 and 6 report the independent reviewer's verdict as information and fail only on a technical error (the reviewer could not run); `E2E_STRICT=1` also fails them on a FAIL verdict. Step 5 also prints the archetype with its basis and which summary rule broke.
2. Off-track (lib/track-fit.ts): the old classifier always returned the best-scoring track, and its confidence is only a share of the scores, so one track with a handful of generic hits ("operations", "infrastructure", "customer-facing", "procurement") scored 0.8 to 1.0. A job now fits a track only if its title matches a track title, or (no title match) at least 8 distinct track keywords appear; confidence is at least 0.5; the title is not another function (account executive, sales, recruiting, marketing and similar); and it is not tied with a track that wants a different resume. Otherwise the job is **off-track**: `track = { id: "off_track", archetype: "general", closest, why }`.
   - Labelled everywhere a job is saved or scored: rulesAnnotation (ingest, batch), classifyTrack (autopilot, with the model able to settle a close call or say none fits), and the score result (`track` and `trackNote` in /api/score and scoreJob). Shown as an OFF-TRACK badge (hover for why and the closest track) in the ingest scoring panel, on the job page, and on pipeline and application list cards; fitting jobs show nothing extra in lists.
   - Resume (lib/resume-archetype.ts, `detectResumeArchetypeDetailed`): explicit choice, then a manual track, then a keyword that names the work, then the track the job fits, then general. The profile's own specialism is no longer forced onto a job. The AI/ML engineering archetype no longer fires on a bare "AI" or "ML" in the company, sector or requirements (an AI company's sales role is full of them); that still works in the role title, and "machine learning", "software engineer" and similar phrases still count anywhere. The generation log and verify-resume say why: `archetype=general (off_track: ...)`.
3. Summary rules: `summaryViolations=1` counted the FIRST draft's violations, which the retry or the code repair then fixed, so the resume itself was fine, but it was not saying which rule. Now `describeSummaryReport` names the rule(s), the detail, what the model retry did and whether code had to repair it, in the generation log (`summaryViolations=1 [first draft broke repeated_figure (...); model retry passed]`), in verify-resume and in e2e step 5. Rules: max_sentences, max_words, filler_phrase, banned_phrase, repeated_figure, jd_copy. The generator was breaking its own rules because the prompt said "any phrase from the banned lists" and "NEVER a figure that appears in any bullet" without printing either: the model could not know them. The prompt (and the retry prompt) now print the checker's exact banned phrases and the numbers the bullets already carry, and say only the years claim may contain a number. ASSUMPTION: the sandbox has no model access, so which rule the two server generations broke could not be read; the next run's log names it, and the guardrails target the two rules a model cannot obey blind (banned phrases and repeated figures). If it is jd_copy or max_words the new log line will show that.
- Tests: off-track.test.ts (the sales role and the infra-ops role are off-track; real fits still fit; assignments, rulesAnnotation, classifyTrack with and without the model; archetype detection order and the AI/ML narrowing), summary-rules.test.ts, and ranking, reviewer and E2E_STRICT cases in e2e-smoke.test.ts. The resume-archetype test that said the profile's specialism fills in for an unmatched job now says such a job is general, and the prompt snapshot changed by exactly the two summary guardrail lines.

Verification: npm test 1290 passed (2 opt-in skipped); npm run build clean; tsc no new errors. Not verifiable here: the live board's titles and the model's summaries; `npm run e2e` on the server is the check.


## P4-1 One resume structure for every job, mode and saved draft
Status: DONE (5a23398). Supersedes P0-1 rules 2, 3 (eligibility), 4 (60 words), 5 (scope lines), 6 (2x6 skills), 7 (taper) and 8, and every one-page rule.

One render plan (lib/resume-structure.ts) for DOCX, preview, markdown and the gates: header (name; location | phone | email; Portfolio bold and first, LinkedIn, GitHub), PROFILE (three sentences, at most 95 words), EXPERIENCE (every role newest first, "Company | Title" / "Dates | Location", sub-labels CONSULTING ENGAGEMENTS / AI BUILDS only with 2+ selected bullets of each), INDEPENDENT BUILDS (3+), SECTOR EXPERIENCE (new profile field), SKILLS AND CERTIFICATIONS, EDUCATION AND PUBLICATIONS. A4, at most two pages in every mode. The model only ranks bullet ids, writes the profile paragraph and orders builds, sectors and skills. Floors from config resumeFloors; the two-page reduction order is shared by generation and the real-PDF measure-and-fill. Bullets are exact profile text (no truncation, compression or substitution; a failing bullet is left out). Old drafts re-render via restructureContent with no migration. The requirement map matches by bullet id with three outcomes (C6).

Found while verifying: the PDF text extraction joined every text item with spaces, so headings never read back as lines; it now breaks lines like pdf-parse's own renderer and the heading gate matches whole lines. The line estimate was recalibrated against real A4 renders (146 estimated lines rendered to 3 pages; 140 is the new fit).

Verification: npm test (golden DOCX test in all six modes, detected modes and an old draft; E2-E5); RESUME_LIVE_EXPORT=1 real LibreOffice export in all six modes: 2 A4 pages, Part B headings in order (also checked with pdftotext), confidentiality gate on DOCX and PDF text passed; build clean; tsc baseline only.

## P4-2 Contact search
Status: DONE (18f8849). Keys read server-side (saved settings, else EXA_API_KEY / APOLLO_API_KEY), never from the browser; trimmed on save and read; a key with a space or line break inside is refused. One plain reason per provider and a [CareerOS net] log line; 200 only when a provider ran. Tests: lib/__tests__/contact-search.test.ts.

## P4-3 Resume import (C7)
Status: DONE (12f676f). Profile page, "Import your latest resume": extracted in full as written, then a list of what the profile lacks and what conflicts (titles, dates, locations, company names, build wording), each approved or rejected; only approved items are written; warnings for sections with no profile data. Tests: lib/__tests__/profile-resume-import.test.ts.

## P4-4 verify:structure and e2e (E7, E8)
Status: DONE in code. `npm run verify:structure -- <email> <slug>` runs all six modes with real models (spend cap $0.50), exports DOCX and PDF and prints one PASS/FAIL line per mode; it exits non-zero on any FAIL. Run here against a seeded database it printed one FAIL line per mode ("TOGETHER_API_KEY is not set") and exited 1: this sandbox has no model keys and no live database, so the real PASS run is the server check. The e2e smoke test now has ten steps: step 5 runs the E1 structure assertions on the exported files and a new step 8 reports which contact-search provider ran and how many profiles it found, or the exact reason it could not run.

## P5 Follow-up after the first live run (ca3f28d)
Status: DONE in code (items 1-11; commits in the table). Live checks are the server commands in SERVER-CHECKS.md section P5.

- Item 8, root cause: the "BLOCKED —" with no term was the em dash rule printing its own term. Generation ran the gate on unrepaired text while the export repairs em dashes before its gate, so the two disagreed. Generation now judges the text as the export does; an em dash is reported as a repair with its item, and BLOCKED always names every term and item.
- Item 6: the live profile's projects mix side builds with employer tools; with no kind set, each is proposed (employer tool when it matches an experience bullet or names an employer) and flagged for confirmation on the profile page. Only side builds render as INDEPENDENT BUILDS. The structure check now fails on any engagement in two sections.
- Not reproducible here: the 6 role lines for 5 employers and the doubled satellite line come from the live profile's data; npm run check:profile lists every role and every duplicate, with a one-click fix on the profile page.
- Workday (Salesforce) 422 and The Muse 404: not fixed blind. npm run probe:sources prints the exact requests and responses; until fixed, each pauses after 3 failed runs instead of logging the same error every scan.

Verification: npm test 1238 passed (9 opt-in skipped); RESUME_LIVE_EXPORT=1 real LibreOffice exports in all six modes plus the live-shaped profile and the verify:structure run path, 80 passed, every PDF 2 A4 pages with the Part B headings in order (pdftotext), no em dashes, no employer tool as a build; npm run build clean; tsc only the 4 baseline errors in resume-gap-fill.test.ts.

## P6 Fixes from the live runs at 0390e89
Status: DONE in code (commits in the table). Live checks: SERVER-CHECKS.md section P6.

Root causes found:
- Item 6, "8 years": config yearsByArchetype overrode the profile's years with "8" for AI/product and startup targets. Removed; the profile field is used verbatim.
- Item 2, builds left out for an em dash: the resume's "may this item appear" check used the full gate, in which the em dash is a forbidden term. It now runs on the repaired text, and every rendered item is repaired.
- Item 1, "Haus Nous" in a cover letter: drafts had no substitution or gate before review or staging. Now every draft is screened, and approvalRepo.create (the one place anything is staged, MCP tools included) refuses a draft with a term.

Verification: npm test 1272 passed (9 opt-in skipped); RESUME_LIVE_EXPORT=1 real LibreOffice exports (all six modes, the live-shaped profile, the verify:structure path) 89 passed, every PDF 2 A4 pages with the headings in Part B order, no em dash, no forbidden term, "10+ years"; npm run build clean; tsc only the 4 baseline errors in resume-gap-fill.test.ts.

## P7-1 Years-of-experience framework restored
Status: DONE (fa85613). Round 3 item 6 (a80581a) removed the per-target table on a wrong diagnosis: "8 years" on an AI role is the framework working as designed. The table is back in config and spec Part 3, exactly as before a80581a. The figure is chosen per job by code (override, then a JD stating 6-8 years, then the table row from the career track and archetype, then the profile field, then the legacy 7+), shown with its reason on the job page, and the summary rule checks the paragraph against it. Verification: npm test 1278 passed; real LibreOffice exports 89 passed, consulting-mode PDF "10+ years", AI-mode PDF "8 years"; build clean; tsc baseline only.

## P8 Portfolio connection, AI roles, people and outreach
Status: DONE in code. Live model and Exa runs are server checks (SERVER-CHECKS.md section P8).

- P8-1 Employer rules (f039f15). The remote history had the current employer's name replaced by a neutral label everywhere, matching code included. The profile keeps the real name, so the label's rules (bullet floors, tool placement, location) stopped applying and the placement gate rejected that role's AI bullets. lib/employer-alias.ts maps the label to the profile's current role, only in the profile the rules were written for. Six tests the replacement had broken now check what they originally did.
- P8-2 Portfolio catalogue (a46fdb3). lib/portfolio-catalog.ts reads the portfolio and SpurLabs repositories' own data files (public, no token): 55 tools, 54 with a video on 2026-12-23. Re-read every six hours; the last good copy survives a failed read. Tools whose name or link holds a forbidden term, code links that do not open, and this app's own repository are never offered for a message. Page: /portfolio.
- P8-3 AI roles (427970b). The Ashby collector read a field that does not exist, so those jobs had no location; 25 boards answered 404 and were reported as no jobs. 11 repointed, 14 without a public board marked custom, 23 AI companies added (all checked live), Hacker News added. Search by title at no model cost, then score and save the chosen ones. lib/job-sites.ts lists the other sites, how each is read and how to apply. Google, Microsoft, Amazon and Meta have no open feed whose terms allow reading: Google Jobs (SerpApi or JSearch key) or by hand.
- P8-4 People and outreach. Per job: likely hiring manager and up to three referrals ranked by shared employer, school, work and place, each with a reason seen in the public profile. A company problem is used only when its quote is found in its source by code. Messages may carry only the allowed links and must carry the video. Drafts only; the person sends.
- ASSUMPTION: Exa returns enough profile text to see past employers and schools; when it does not, the set says so and gives LinkedIn searches to open by hand.
- P8-5, from the first server run: "Remote" in the profile matched every country's remote roles ("Remote - US"), and one role posted twice was listed twice. Both fixed; --save now takes one role per company first.
- P8-6, from the first live outreach run (Mistral) and the person's direction:
  - People from the CURRENT employer are never offered as contacts, managers included, and outreach and pitches carry neither its name nor the work there (lib/outreach-profile.ts). Hiring managers come first (up to three), then a founder, then up to two referrals through past employers or schools.
  - Titles were missing because Exa replaced the "linkedin profile" category with "people". The new one returns work history, so a contact is kept only when still at the company.
  - Problems now come from lib/problem-research.ts: eight searches, up to five more to confirm or kill, then a judge that starts from no on six tests; evidence must include a quote found in a page outside the job description. When nothing passes, nothing is written.
  - The pitch button is now a one-page founder pitch on one finding, with a demo to build that is never claimed to exist.
  - Every message is checked against its facts; what is unsupported is listed as "Fix before sending". The live draft had claimed "ten years deploying AI".
  - ASSUMPTION: the search lenses come from two companies researched by hand on 2026-12-24.

## P9 The app for more than one person (step 1 of 4)
Status: DONE in code. Live AI runs are server checks (SERVER-CHECKS.md section P9).

- An account made with an invite follows its own setup: `profile.stage` is set on every such profile and never on the owner's (lib/server/personal.ts). With a stage, none of the owner's years table, sub-labels, career tracks, score buckets or AI-role search apply. Without one, everything is as before (all owner tests and the 89 real exports unchanged).
- Career plan (lib/career-plan.ts): stage, 2 to 4 kinds of role with titles, places. Proposed from the profile and answers, agreed by the person, then used for board matching, buckets and scheduled scans. Works from the profile alone if the model is down.
- Getting started (/start): resume, LinkedIn's own PDF export, portfolio PDF, website, GitHub or free text. Facts are copied; a line not found in the document is set aside, not saved. LinkedIn, Behance, Dribbble and Instagram pages are never fetched.
- Portfolio per person (lib/portfolio-sources.ts): only the admin account has the two built-in sites.
- Resume layouts: students get education and projects first; designers get SELECTED WORK. A "design" archetype was added.
- Outreach: titles for engineering, design and product managers; a campus recruiter for students.
- Safety: user-typed addresses are fetched only if public, each redirect checked (lib/server/public-fetch.ts); daily AI and search allowance per invited person (USER_DAILY_AI_USD, USER_DAILY_SEARCHES); the owner's search key is shared, the sending key never; delete-my-account removes every row; the owner is no longer emailed about other people's approvals.
- Found on the way: proxy.ts turned the scheduler away (no login cookie), so /api/cron/* always answered 401. Fixed; the daily run now covers everyone.
- Known limit, measured 2026-12-24: of 7,816 live postings on the default boards, 225 are early career and none of those is in India; design leadership is thin. A Google Jobs key (SERPAPI_API_KEY or JSEARCH_API_KEY), the companies in each plan, and the listed sites are the way round it.
- ASSUMPTION: inviting someone means their data sits on the owner's server; the app says so on /start and in Settings.

Later, asked for by the owner: build a portfolio website for someone who has none. Next steps: 2 the daily list (scan and score at volume, tailored drafts, company limits), 3 apply (form-filling extension, Gmail sending), 4 results.

## P10 The daily list (step 2 of 4)
Status: DONE in code. Live AI runs are server checks (SERVER-CHECKS.md section P10).

- Each morning, for each person: read the boards for their own search, score every local role never scored before (up to 200 for the owner, 60 for an invited person; a daily budget stops it: DAILY_LIST_USD, default $1.50, for the owner), choose up to five, write a resume for each, and for the first ones research the company, find the people and draft the messages. lib/server/services/daily-list-service.ts; page /today.
- Drafts only: the service cannot import the approval executor, the send service or the form actuator (tested). The person applies and sends.
- Scores are kept 45 days, so nothing is paid for twice; a good job held back can come up another day while it is still posted.
- Company limits (lib/company-limits.ts): OpenAI 5 in 180 days and Google 3 in 30, as they state; our own 3 in 30 for the rest; two a day from one company. `appliedAt` is stamped when a job is marked applied.
- The owner's scheduled scan searched on the current job title; it now uses the AI roles and drops anything else.
- The scheduler's call returns at once and the work goes on; a day when the AI was down is tried again at the next call.
- Found while checking: a change to a job the server added after the page loaded was silently dropped in the browser. Fixed in lib/data-cache.ts.

## P11 The new front end on the current app, ready for the first tester
Status: DONE in code. The first run with the real AI is a server check.

- `main` held the climbing-wall front end on top of the May version of the app (browser storage, no approvals, no daily list). Its look was brought onto this branch; `main` itself must not be deployed. Not brought over: `studio/`, `demo/`, and the README and AGENTS edits.
- Design: `app/globals.css`, `app/components.tsx` (four places, one question per page), `app/wall.tsx`, pictures in `public/wall/`. Panels that `main` never had (outreach, resume builder, model settings, and others) take the new paint through the names at the end of `globals.css`.
- Kept: the inbox can only stage an email for approval (the new design had "Send now"); real DOCX/PDF export; evidence, confidentiality and years checks.
- Found and fixed: signing in did not reload saved data, so a returning person was sent back to setup; the sign-in pictures were blocked by the login gate; an invited person saw the owner's career tracks, profile health and portfolio sync; an empty first list now says why and where to look.
- Next.js 16.5.3 and other flagged packages. Still flagged: domutils, through mailparser, used only when someone connects a job-alert inbox.
- The four old type errors are fixed; `tsc --noEmit` is now clean and the build enforces it.

## P12 Applying (step 3 of 4)
Status: parts 1 and 2 DONE and part 3 DONE for Greenhouse (approved 2026-12-24). Ashby DONE the same day. Gmail DONE 2026-12-25. Next: Lever. Measured 2026-12-24 on live boards: 198 matching jobs in India, UAE, Singapore and London, all on three systems: Ashby 120, Greenhouse 69, Lever 9 (only boards the app can read are counted). 40 Greenhouse forms had 640 questions: about half short text, a third multiple choice, 5% essays.

1. Answer sheet. One page per person with the facts forms ask for (work permission per country, notice, pay, relocation, links), typed once by the person. Never guessed; no demographic or legal answer is ever suggested by AI.
2. Application kit per job. Greenhouse questions are read in advance (public API); each is answered from the sheet, or drafted from the profile for essays, or marked "you answer this". The resume PDF is attached to the kit. The person approves the kit once. An "AI policy" question is shown to the person, never answered for them; a company that asks for no AI help gets no AI drafts.
3. Browser extension (Chrome, desktop). On the job's own form it fills the approved kit and attaches the resume, marks what it could not fill, and stops. It has no code that presses Submit. The person submits; the extension then offers "I have applied". Order: Greenhouse, Ashby, Lever.
4. Email from the person's own Gmail, one approval per message, at most 10 new people a day. The first version makes a Gmail draft.

Done when: 10 real applications on each of Greenhouse and Ashby are filled with every required field right or marked, and none is submitted by the software.

Built for Greenhouse:
- `lib/answer-sheet.ts`: the sheet, and the rules that decide who answers. Law, consent, identity, security and AI-rule questions are always the person's: never answered, drafted, stored or remembered. Work permission is answered only when the job's country is clear and the sheet names countries.
- `lib/server/services/apply-kit-service.ts`: reads the questions from Greenhouse's public API, drafts essays from the profile (figures not found there are flagged), and records the person's approval of exactly what they saw. Any later change withdraws it. Approval makes the resume PDF through the normal export with all its checks.
- `extension/` (Chrome, Edge, Brave): fills approved answers by field name and stops. No code to submit (tested). Its code can only read approved kits, lasts 90 days and is stored as a hash. "I have sent it" opens the job in the app, where the person confirms.
- Checked with the real extension on eight live forms, sending blocked: 74 of 74 approved answers filled correctly. NOT yet checked: the resume upload finishing, because Greenhouse uploads the file as soon as it is attached and that was blocked in the test.
- Also fixed: the older form-answer writer read profile fields that do not exist, so it never saw the work history.

Built for Ashby:
- Ashby publishes no questions, and its robots.txt rules out its internal addresses. So the extension reads the questions from the form the person has open and leaves them with their own server (`POST /api/extension/form`, the one thing the extension may write: questions only, for a job already on the wall). The person prepares and approves in the app, goes back to the form and presses Fill it in.
- Ashby saves each answer and the resume with the company as they are filled in, BEFORE Submit. The approval box and the extension's panel both say so. Greenhouse uploads the resume when it is attached; that is said too.
- "The country you currently reside in" is answered for where the person lives, not where the job is.
- Checked on six live forms, sending blocked: 42 of 42 approved answers right (ElevenLabs takes only a country, so it gets "India"). Eight Greenhouse forms again: 79 of 79. The resume upload finishing is still a server check; a failed upload is now reported, never counted.
- Invites have their own page: People, Invite someone (owner only).

Built for Gmail:
- Two ways, neither sends: "Open in Gmail" opens the person's own Gmail with the message filled in and needs no connection; "Save to my Gmail drafts" uses an app password (Settings, Your Gmail) and can attach the checked resume. `lib/server/services/gmail-service.ts` can add a draft and nothing else: no sending, no reading (tested). Not Google sign-in: that needs a Google Cloud project per installation.
- The app password is encrypted with a key kept in `.mail-key` beside the database (mode 600), never returned by any route and in no export. Back up the database without that file. Moving to another server without it means connecting again.
- Each message passes the confidentiality gate, is written down, and at most 10 new people a day are taken. "I have sent it" sets a reminder for five days later.
- An approved email becomes a Gmail draft when no sending service (Resend) is set up. Before this it failed.
- Found and fixed: the approval screen never showed the message being approved; follow-up drafts could be approved but led nowhere; emails staged from the inbox went out with the subject "Hi" and "Subject: ..." in the body.
- Checked against a stand-in mail server, not real Gmail: connecting a real account is a server check.

## P13 What is working (step 4 of 4)
Status: DONE in code 2026-12-25. It needs real applications before it says much.

- Kept from now on: every stage change with its date (`history`), every message the person says they sent with its answer (`outreach`). Older stage changes are read from the feedback log. The app reads no mail, so /analytics asks "Any news?" about jobs after 7 days and messages after 3, at most six at a time.
- `lib/results.ts` counts only jobs really applied to, gives 14 days (messages 7) before calling it silence, and compares: with or without a message, fit score, source, daily list, resume kind, speed, message kind, problem research. A finding needs 8 finished on each side and Fisher's exact test at 0.01, shared over the groups. In 700 simulated histories with no real effect the page showed one in 1 to 3 of 100; a real 30% against 6% was found about 2 times in 3 at 100 applications.
- Fixed: archived jobs that were never applied to counted as "responses", also in how scans rank sources. `lib/analytics.ts` and its test were removed; `results.test.ts` covers the same ground under the corrected rule. Moving a job back before "applied" now frees the company's limit.


## P14 A job search that finds something for everyone
Status: DONE in code 2026-12-25, from the first tester's feedback (74 jobs, none remote, none near them).

- Causes found by measuring: of 7,800 postings on our boards 135 were starting-level engineering roles, none in India or remote; titles without "intern" were dropped; what a source said about remote was thrown away; Himalayas was read only for its newest 20 jobs; another city in the same country counted as out of reach; postings whose text could not be read used up the day's scoring.
- `lib/work-kinds.ts`: internship, long internship, part-time, research, first job, freelance; asked in setup, usual ones by stage for older plans. Where: here, remote open to you, your country, remote but check, would have to move.
- New sources: open fresher and internship lists on GitHub (`collectors/early-lists.ts`; skipped when not updated for 6 days; links to LinkedIn, Indeed and similar dropped), 49 checked company boards (`lib/early-boards.ts`), Himalayas search by kind and country.
- Live check, Bangalore computer science student: 65 in Bangalore, 95 remote, 56 elsewhere in India, internships first.
- Today shows "Also open for you" (postings to open by hand) and "Closest matches" when few are good enough.
- Stays manual because their terms forbid reading: Internshala, Wellfound, Cutshort, Hirist, Freelancer. Unstop and Y Combinator's job site: terms not confirmed, so links only.
- Open: licence files are missing on FresherFlow, InternScan and speedyapply; ask their makers before this is ever sold. jobs.ac.uk and IndiaBioscience feeds (research) are worth adding once their terms are read.

## P15 Opportunities
Status: DONE in code 2026-12-25.

- /grow (Find jobs, Opportunities): 136 programmes in `data/opportunities.json` across 12 fields and 4 stages, plus live lists read once a day (ML Contests, CCF paper deadlines, confs.tech, Codeforces, CTFtime). Rules choose; the model writes why, may move a poor one to the end, and can never add one.
- "Help me start": an idea from the person's own work, a first week of steps, a first draft only where one is needed (never a contest entry). Drafts pass the confidentiality gate. Reminder a week before a deadline.
- The catalogue came from search results, not from reading every official page: 47 entries could not be confirmed and say so outside their season. Dates need a look each quarter. Devpost, Unstop and Algora are links only.

## P16 The new look from main (891c684)
Status: DONE in code 2026-12-25.

- Merged only what changed on `main` since the last port (15023a3): Today as the home page, the wall moved to /jobs, Play, Learn, Wins, Welcome, the second look (chess), the carabiner logo and icons. `main` itself must still not be deployed. Not brought over: `demo/`, README.
- Changed on the way: the book, plays, wins and goal are kept in the person's account (`lib/growth-store.ts`, `lib/server/growth.ts`), not the browser, so every device shows the same; export, import and delete cover them. Play and Learn use the signed-in person's own profile and allowance.
- The welcome page said data stays in the browser; its answers now say what is true here. Invite links open /welcome.
- Our own pages have places in the new menu: Opportunities under Learn; Today's picks, To approve and How it is going under Jobs.
- To bring later changes over: diff `main` from 891c684, never the whole branch.

## P17 Research posts at Indian institutes
Status: DONE in code 2026-12-25.

- `collectors/institutes.ts` reads seven public lists twice a day: IIT Delhi, Madras, Kanpur, Kharagpur, Hyderabad, Guwahati, IISER Thiruvananthapuram (71 open on the day). Matched by field; closing dates shown; a post that needs a finished degree is marked for a student, one that needs a PhD is not shown to them. Staff contact numbers are never kept.
- Links only: Patna (robots rules), Gandhinagar and Dhanbad (refuse automated visits), Ropar (its list does not load), Bombay and Roorkee (no public list), DRDO (terms).
- 19 summer programmes added to Opportunities; none could be opened to confirm, and they say so.
- Next: IISc, IIITs, TIFR, ISI, NCBS, CSIR labs, NITs.

## P18 Panels over the page, and a full test as every kind of user
Status: DONE in code 2026-12-25, from the owner's screenshot (resume builder see-through on a phone).

- Cause: when `main` was merged (P16), the shared colour names landed in a `:root` inside one look, where they never apply, and the chess look never had them. 13 names were empty across up to 22 files. They now live in `app/looks/both.css` for every look. `looks.test.ts` fails if a screen uses a name a look lacks, or a full-screen panel is not `.cover` (solid).
- Tested as the owner, a student and a senior designer, and as two new people from invite to first list: 28 pages with every tab and fold open, in both looks, day and night, 360 to 1280 wide; then about 50 actions each, with real DOCX and PDF files. AI replies were stand-ins.
- Also found and fixed: the resume scorer marked our own headings as major faults on every resume and never looked at the experience section; approving a follow-up or a prepared job always failed; an approved email that could not be sent vanished from the list; the resume preview was cut off on phones; messages from the writing buttons appeared off screen on phones; a message that could not start still used up 13 of the day's searches; the kinds-of-work buttons broke words in setup.
- Rule kept: nothing is sent without a yes. An approval that was not carried out can now be taken back; one that was cannot.

## P19 One message box, filled in and ready to send
Status: DONE in code 2026-12-25, from the owner's test on a phone.

- `app/message-box.tsx` replaces every place a message was shown: Reach a person, contact search, Today, inbox, approvals, Projects to help. From, To, Subject and the words are shown and can be edited; one press opens it filled in.
- Cause of the empty mail on phones: Gmail's web address ignores the message there. `openerFor` uses the mail app on Android, the Gmail app on an iPhone, Gmail's page on a computer. A phone's mail app chooses its own From, so the box says which to check.
- No address known: To stays empty and says so. LinkedIn cannot be filled in by an app: the message is copied and their profile opens.
- The app still sends nothing.

## P20 "What should change?" everywhere
Status: DONE in code 2026-12-25.

- `app/edit-box.tsx` and `POST /api/refine` for messages, letters, starter drafts; the resume keeps its own path and now has the box in its preview too. Undo everywhere. A fact typed in the request may be used; any other new number, a confidential name or the current employer is flagged.

## P21 Projects to help, and more institutes
Status: DONE in code 2026-12-25. Matching has not run with the real AI yet.

- /help (People, Projects to help): `open-help-sources.ts` reads OpenAlex papers that link to open code, the Research Software Directory, JOSS, GitHub search and Open Source Design. Rules check a project is alive, licensed and takes work from outside; the model matches it to the person and must quote the person's own words. It never says a project asked for help unless a published request is linked.
- Only general words leave the server. No email address is kept; a contact person's published one is looked up for one message at a time.
- Not used: the Digital Public Goods registry (robots rules). Thin: law, policy, strategy.
- Optional keys: GITHUB_TOKEN (read-only, three times faster) and OPENALEX_API_KEY (free).
- Institutes added: IISc, IISER Pune, Mohali and Kolkata, NIT Trichy (12 in all, 80 open on the day). Links only: IIIT Hyderabad and Delhi, TIFR, CSIR labs, NIT Warangal.

## P22 Send now
Status: DONE in code 2026-12-25. Not tried against real Gmail (the build sandbox cannot reach it).

- With Gmail connected, one press sends the one message on the screen from the person's own Gmail. The press is recorded as an approval and used up by it (`gmail-send.ts` > `executeApproval` > `gmail-deliver.ts`). A test asserts nothing else can reach it: no MCP tool, no daily run, no extension.
- The same message cannot be sent twice; 40 a day; a flagged message needs "I have checked these"; a failed one is never left waiting to go out later.
- LinkedIn stays by hand.

## P23 Ready for a first group
Status: DONE in code 2026-12-25.

- Separation checked on the running app: every route, two people against each other and the owner, 541 requests, nothing returned or changed. Fixed: an old version's data left in a browser was given to whoever signed in there next; everyone could see total AI spending; anyone could call the owner's website push and model checks.
- Accounts: slowed password guessing, change password, one-time reset links from the owner (People, Invite someone), a list of who joined with their AI cost.
- Limits count per person, not per internet address (a college shares one). Page reading and company research on the owner's search key count towards the day.
- Job search: 5 people at once used 37 s of processor before, 15 s now; boards are shared for 20 minutes; searches take turns. Same matches (93,600 comparisons). Others wait 9 ms (typical) meanwhile.
- Daily backup, checked, 14 kept, beside the database. Off-server copies are the host's snapshots.
- `npm run check:server` says what to fix.
- Measured: 120 MB idle, 820 to 840 MB at the busiest, 190 MB more while a PDF is made, 1 GB for a build.
- Later, when there are many people: a queue for the daily run (it goes one person at a time), copies kept elsewhere, encryption of saved keys other than Gmail's.

## P24 Launching with marketing
Status: DONE in code 2026-12-25. How long a list takes with the real AI is still to be read from the server.

- The front page has a waiting list for people without an invite. The owner lets in the next 1, 5 or 10 (People, Invite someone) and sends each invite; the app sends nothing by itself. Addresses are used for that only, and go when the person joins or is removed.
- Passwords are worked out beside the app's thread (same bcrypt form, old ones still work). Before, 15 sign-ups in one second stopped the app for 5 seconds.
- Job lists take turns, LISTS_AT_ONCE (default 3); a person waiting goes before the nightly run, which now also serves three people at a time. Today says how many are ahead.
- `check:server` now says how long real lists took, how many people a night can serve, and the real AI cost of a person per day.
- Measured on one processor: front page 380 to 620 a second; signed-in pages about 240 a second. Twelve lists asked for at once: everyone else's pages 7 ms in the middle, 485 ms at the slowest, 813 MB at most.
- Corrected on the join page: it said profiles stay in the browser. They are on the server.
- Next if it grows past one machine: PostgreSQL and a separate worker for lists. Not needed for the first few hundred people.

## P25 Plans that pay for themselves
Status: DONE in code 2026-12-25. Not tried against real Razorpay (the sandbox cannot reach it): test mode first.

- Free: no AI, no paid search, so no cost. Setup, the job search, the wall, contacts and opportunities work without them (walked in a browser: zero AI calls). Plus 499 rupees, Pro 1,499, each 30 days, paid once, never renewed by itself. `lib/plans.ts` holds prices and limits; a test fails if a fully used plan would cost more than 85% of its price at 100 rupees to the dollar.
- Plans are switched on by the owner under People, Invite someone. Before that nothing changes. The owner can give 30 days.
- Money: `lib/server/billing`. A pass is given only when Razorpay itself says the full price was captured for our order; signatures checked; once per order; refunds end the pass; test keys work for the owner only; card details never reach the app.
- Pages: Plans, Terms, Privacy, Refunds, Contact. They use the SELLER settings, and payments stay closed until those are set. A lawyer has not read them.
- Sources that do not allow, or do not clearly allow, paid use are off for customers (docs/research/source-terms.md). The biggest loss is finding people (Exa, Apollo): get Exa's yes first.
- Boards that ask for it are named and linked.
- Open: hard rule 1 (user data only on the user's own machine) does not fit a paid shared service. The owner decides whether to change the rule.

## P26 Prices for the rest of the world
Status: DONE in code 2026-12-25. Not tried against real Dodo Payments (the sandbox cannot reach it): test mode first.

- Plus 19 and Pro 49 US dollars for 30 days, tax inside. Similar tools: about 24 to 40 a month for one paid tier, 45 to 99 for a top tier (third-party pages, late 2026).
- Dodo Payments is the seller outside India: it takes cards worldwide and handles sales tax. Reported to accept individuals in India with a PAN; whether it accepts this product is for them to say.
- `lib/server/billing/dodo.ts`, formats from their npm package. Before each sale the price at Dodo is read; if it is not exactly ours with tax included, nothing is sold. A plan is given only for our own visit, our own product, paid. Full refunds and lost disputes end it.
- The Plans page guesses the country from the device's clock and lets the buyer change it. Someone abroad cannot use the rupee price: Razorpay takes only Indian payments for an individual.
- Refunds are now 14 days for everyone (the European rule). Privacy and terms cover people in Europe. A lawyer should read them; selling to Europe may need a representative there.
- Jobs outside India checked with the customer sources only: London 64 local and 65 remote of 250, Berlin 9 and 60, New York (a designer) 6 and 25 of 41.

## P27 Old jobs come off
Status: DONE in code 2026-12-25. The owner runs it once on the server (`npm run clean:jobs -- --yes`); after that it runs every night.
- 31 days after the last date to apply that the posting names, else 31 days after it was saved. Never a job that was applied to, interviewed for, rejected, or about which someone was written to. `lib/job-age.ts`.
- Moved, not destroyed: Jobs, As a list, at the bottom, for 90 days. Pending approvals and inbox items of a removed job are closed. The daily list does not choose it again.

## P28 Invited by hand is free
Status: DONE in code 2026-12-25.
- A link the owner makes gives Plus for free, 30 days at a time with Plus limits (at most 2.40 dollars of AI each), until "Stop free access". A switch makes a link where they choose a plan. Waiting-list invites follow the plans. People who had joined before are guests.

## P29 Solve their problem first
Status: DONE in code 2026-12-25. Not run with the real AI yet.
- On each job: the problem, with the posting's words; three roadblocks, each with the person's answer, marked "You have done this" (only with their own words behind it) or "What you would try"; a small tool of 4 to 16 hours that acts the problem out, with steps and what to study (opens in the book); the message.
- The message says "I would build", "I am building" or "I built" by what the person marked, checked by rule. Technical, product and research messages end by asking for a referral or, failing that, one good problem to work on. Built tools can be added to the profile and show under Learn.
- The older email to a hiring manager and the founder pitch use the same roadblocks and ending when a job has them.
- It works from the posting, so it needs no paid search. Open: the app plans the tool; it does not make it.

## P30 Glitch hunt
Status: DONE in code 2026-12-26. Two fresh reviewers and a test that breaks things on purpose (AI down, empty or nonsense answers, lost connection, signed out elsewhere, double clicks). `lib/__tests__/glitches.test.ts` keeps each fixed.
- Outreach: the founder pitch's private notes are cut off before the message box; a corrected address is used everywhere and blocks approving the old one; warnings stay until their words are gone and come back with them; the same warnings show in the inbox; nothing typed is lost while the AI changes a draft; Send now closes an approval so it cannot go out twice; "nothing was sent" is said only when that is certain.
- Without people search or web research (guests and customers): add a person by hand, LinkedIn links, and every message button works from the posting.
- One reminder per job, saying whom you wrote to; "I have applied" on Today makes one too.
- Plans: a guest who pays gets the paid days first and keeps them; free months cannot pile up; a used-up plan bought again works at once; a paused plan keeps what it used; Razorpay payments that were approved but not collected are collected (add the event payment.authorized).
- Old jobs: Indian and other date forms, extended deadlines, and jobs kept when a date cannot be read.
- A deleted account stops its running work and leaves nothing. A wrong backup file changes nothing; a copy now holds everything but allowances, sign-ins and the mailbox.
- AI faults and sign-outs are said in plain words; one lost request no longer takes the page away.
- Known, small: people who came from the waiting list before 26 December are guests until the owner changes it.

## P31 Where to aim
Status: DONE in code 2026-12-26. Not run with the real AI yet. Ideas from a published job-search handbook (all rights reserved): at first only its method was used. On 2026-12-26 the owner said they hold the publisher's written permission; see P32.
- Jobs, Where to aim (`/aim/`, `lib/aim.ts`, `aim-service.ts`): one page on what the person is good for (each AI-written proof needs their own words behind it); two or three kinds of company with a fit rating and the best ways in; companies by name (A, B, C, where it stands, what changed there, who can open the door); a few left out with a fair reason (gossip is refused); versions; one page to copy or print.
- A suggested company stays only if it was seen hiring or its website answers. Never the current employer.
- Messages written by rule, without AI cost: what do you think of this list (the list goes with it), recruiter, a talk before there is a job, thank you, introduction, one useful link. Missing parts are warnings until filled in.
- People: what each can do, talks with what was learned and promised, who introduced whom, the next date, and "This week". After a talk the list changes and a thank you is ready.
- The podcast and newsletter came in P32. The publisher's own services stay out.

## P32 Be known, and the rest of the handbook
Status: DONE in code 2026-12-26. No AI is used on this page, so it costs nothing to run.
- Permission: the owner says they hold Umbrex's written permission (keep a copy; the file was not seen here). Short adapted examples are in `lib/aim-examples.ts`, credited where shown. This repository is public: the book, its full text and the publisher's logo never go in it.
- People, Be known (`/known/`, `lib/known.ts`, `known-service.ts`). A useful link: only people who said yes, in Bcc, with "reply stop" always in it; it opens in the person's own Gmail and they press send. The app sends nothing.
- Recorded talks: is it for you, one narrow subject, the same questions, invitation, thank you, and who each guest led to.
- Events: who to meet, who was met, a follow-up within two days.
- "This week" on People shows what is due from all three. Someone the note reached lately does not count as drifting.
- Where to aim: credited examples, common reasons to write, a news link per company, advice for each way in, what to say in the call, "is my page clear?", and lines in the profile that say a duty and not a result (pointed out, never changed).
