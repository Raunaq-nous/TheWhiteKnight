# Server checks

Exact commands to verify this run's work live, on the server, from the app directory. The build sandbox had no provider keys and no access to openrouter.ai, Together or the job boards, so everything below needs a live check. Replace `https://<host>` with your deployment, `<email>` with your login email and `<slug>` with an application slug. Commands that need login use a session cookie: sign in in the browser, copy the `careeros_session` cookie value, then `export CAREEROS_COOKIE='careeros_session=<value>'`.

## 0. Deploy
```
git pull origin claude/analyze-repo-structure-pXSLI
npm ci
npm run build
# restart your process manager, e.g.
pm2 restart careeros   # or: systemctl restart careeros
```

## P0-1 Resume content and structure
```
npm run verify:resume -- <email> <slug> consulting
```
Expect: the top 5 JD requirements with the bullet covering each; the profile paragraph (three sentences, at most 95 words) with its rule check; bullets per employer (every role), sub-labels only where a role has 2+ selected bullets of each kind; each skill with the bullet id that evidences it; the measured page count (at most 2, A4) and page-two fill. (Updated by P4-1.)

## P0-2 Fresh-context evaluator gate
```
npm run verify:resume -- <email> <slug> consulting | sed -n '/INDEPENDENT REVIEW/,/GATES/p'
```
Expect: a PASS or FAIL verdict with every criterion; on FAIL, "regenerated once" and the findings. In the app, generate a cover letter and check the "INDEPENDENT REVIEW" panel under it, and in the resume builder.

## P0-3 Model gateway on OpenRouter
```
# 1. Every configured model id is real (OpenRouter list) and every Together model is serverless:
npm run check:models
# 2. Public health is liveness only (no model calls, no key details):
curl -s https://<host>/api/health
# 3. Live probes need login and are cached 10 minutes (?refresh=1 forces a new probe):
curl -s -H "Cookie: $CAREEROS_COOKIE" "https://<host>/api/health/models?refresh=1" | jq '.ok, .openrouter.unknownIds, .together.nonServerlessModels'
curl -s -o /dev/null -w "%{http_code}\n" https://<host>/api/health/models   # expect 401 without login
# 4. Which model served recent calls, and this month's spend per provider:
curl -s -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/gateway | jq '.resolved, .spend, (.recentCalls | map_values(.[0] | {provider, modelServed, ok}))'
```
If `check:models` reports an UNKNOWN ID, open Settings > Model gateway (admin) and replace it with the matching id from https://openrouter.ai/api/v1/models, or edit config/model-chains.json and redeploy.

## P1-1 Sourcing expansion
```
# 1. Every keyless source answers and maps (one public request each); saves raw captures:
npm run capture:fixtures -- --greenhouse=stripe --lever=<slug> --ashby=<slug> \
  --workday=https://<tenant>.wd<N>.myworkdayjobs.com/<site> --workable=<slug> --recruitee=<slug> \
  --personio=<slug> --teamtailor=<slug> --rippling=<slug>
# 2. Keys present and this month's budget use per keyed source (names only, never values):
curl -s -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/sources | jq '.sources'
# 3. ATS detector on a real company:
curl -s -H "Cookie: $CAREEROS_COOKIE" -H "Content-Type: application/json" -d '{"input":"stripe.com"}' https://<host>/api/companies/detect | jq '.detected, .detection'
# 4. One autopilot run, then read its per-source counts, ghost flags, alert-inbox results and skipped budgets:
curl -s -X POST -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/automation/run
curl -s -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/automation/runs | jq '.[0] | {bySource, jobsGhostFlagged, existingMarkedGone, alertEmailsRead, alertUnresolved, budgetSkipped, errors}'
```
Expect: no Exa source in an autopilot run's bySource; alert jobs resolved to company-direct URLs (or listed in alertUnresolved with the reason); /analytics shows the "Response and interview rates by source" table.
For the alert inbox, set Settings > Integrations > Job-alert inbox (IMAP host, port 993, user, app password, folder) first.

## P1-2 Career tracks and skill pathways
```
# Demand, coverage and pathways per track (annotates unclassified applications by rules first):
curl -s -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/skills/demand | jq '.unclassified, (.tracks[] | {label, jobs, top: [.skills[:5][] | {skill, count, emerging, rating: .coverage.rating}]})'
# Refine 10 jobs with the model (structured chain):
curl -s -X POST -H "Cookie: $CAREEROS_COOKIE" -H "Content-Type: application/json" -d '{"modelLimit":10}' https://<host>/api/skills/demand | jq '.withModel'
```
In the app: open /skills, pick your tracks, check the demand ranking and coverage, draft a pathway for a gap with no seed (it shows DRAFT), accept it, tick its steps and proof, and confirm the "Offer as a profile bullet" flow blocks a forbidden term (try "PX Pulse") before adding.

## P2-1 Feedback capture and playbook
```
# Feedback events recorded so far (counts per kind, newest 100):
curl -s -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/feedback | jq '.counts, (.events[:5])'
# The playbook, pending proposals and recent feedback:
curl -s -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/playbook | jq '{version: .playbook.version, rules: [.playbook.rules[].text], pending: [.proposals[] | select(.status=="pending") | .text]}'
# Run the reflector once (structured chain); proposals come back PENDING:
curl -s -X POST -H "Cookie: $CAREEROS_COOKIE" -H "Content-Type: application/json" -d '{}' https://<host>/api/playbook/propose | jq
# Accept or reject one proposal, remove one rule:
curl -s -X POST -H "Cookie: $CAREEROS_COOKIE" -H "Content-Type: application/json" -d '{"proposalId":"<id>","decision":"accept"}' https://<host>/api/playbook/decide | jq '.playbook.version'
curl -s -X POST -H "Cookie: $CAREEROS_COOKIE" -H "Content-Type: application/json" -d '{"ruleId":"<id>"}' https://<host>/api/playbook/remove | jq '.playbook.version'
# Without a cookie every playbook route answers 401:
curl -s -o /dev/null -w "%{http_code}\n" https://<host>/api/playbook
```
In the app: reject one item on /approvals with a reason, uncheck a bullet in the resume builder and confirm, refine a cover letter, and move an application's status; each shows up under RECENT FEEDBACK on /playbook. Click "Propose rules from feedback", accept one proposal, regenerate a matching draft, and check the server log or the draft for the rule's effect. Remove the rule and confirm the version goes up by one. With a rule active, re-run `npm run verify:resume -- <email> <slug> consulting` to confirm the page-count and confidentiality gates still pass.

## P3-1 End-to-end smoke test and plain-English network errors
```
# The whole flow against the live database and real providers (the app must be running; model spend capped at $1):
npm run e2e                                  # account raunaq1509@gmail.com
npm run e2e -- someone@example.com           # another account (needs a saved profile)
E2E_BASE_URL=https://<host> npm run e2e      # default is http://127.0.0.1:$PORT (3000)
E2E_SPEND_CAP_USD=0.5 npm run e2e            # a lower cap
cat e2e-report.md                            # the same results, written for you (gitignored)
echo $?                                      # 0 only when all nine steps passed

# After a failure, the real cause of any failed outbound request is in the app log (host and error code, never a URL path or key):
pm2 logs careeros --lines 300 --nostream | grep -E "CareerOS net|failed \(network\)"
```
The nine steps: environment and keys, login (throwaway user, real route), intake (a live Anthropic Greenhouse job), scoring (shows the serving model), resume (two pages, reviewer verdict, forbidden terms, PDF and Word files), drafts (staged, nothing sent), sourcing (dry run, Exa not called), skills and playbook, clean-up. Each prints PASS or FAIL with the reason and the run continues after a failure.

Expect: the run takes a few minutes and costs a few cents; it leaves no application, approval, user or playbook proposal behind (step 9 says so); `pm2 logs` shows no email sent. A failed sign-in shows "Wrong email or password" on the login page. The dry run does read the keyed job sources (SerpAPI, JSearch and similar), so it uses a little of their monthly free quota.

## P3-2 Authentication in SQLite (no Upstash)
Deploy, then create your account on the server (the password is typed without being shown):
```
cd /path/to/app            # the directory with package.json and private/
git pull origin claude/analyze-repo-structure-pXSLI
npm ci
npm run build
# ADMIN_EMAIL must be set in the server's .env (it is the admin's address):
grep -c '^ADMIN_EMAIL=.' .env
set -a; . ./.env; set +a   # so create-admin sees ADMIN_EMAIL and CAREEROS_DB_PATH, if you set them
npm run create-admin -- "$ADMIN_EMAIL"
pm2 restart careeros       # or: systemctl restart careeros
```
Verify (replace the host; nothing here needs Upstash):
```
curl -s -o /dev/null -w "%{http_code}\n" https://<host>/api/score                          # 401 without a session
curl -s -X POST -H "Content-Type: application/json" -d '{"email":"'"$ADMIN_EMAIL"'","password":"wrong-password"}' https://<host>/api/auth/login   # {"error":"Wrong email or password"}
sqlite3 private/careeros.db "select email, role, created_at from users; select count(*) from sessions;"   # your admin row, and live sessions
```
Then sign in at /login, make an invite in the app (Settings), and register a second user with it in a private window. To reset a forgotten password, run `npm run create-admin -- "$ADMIN_EMAIL"` again (it signs you out everywhere). The old `UPSTASH_REDIS_REST_*`, `KV_REST_API_*` and `SESSION_SECRET` settings are no longer read; remove them from `.env`. Accounts and invites that were in Upstash are not migrated (the database was archived); your data in SQLite is keyed by email, so signing up again with the same email shows it all.

## P3-3 Reasoning control, OpenRouter fallback, Together opt-in, collector fixes
Deploy as in section 0, then check the server's `.env`: remove any `AI_MODEL`, `AI_MODEL_<TASK>` or `AI_FALLBACK_MODELS` that names a model you have not confirmed is serverless on Together (the old setup script wrote `AI_MODEL=deepseek-ai/DeepSeek-V4-Pro`; with it set, the health check will fail and name it).
```
grep -nE '^(AI_MODEL|AI_MODEL_[A-Z_]+|AI_FALLBACK_MODELS)=' .env       # expect no output
npm run check:models                          # every id in every chain (incl. the new fallback chain) exists; Together only if configured
pm2 restart careeros                          # the one-time cleanup of saved model settings runs at start
pm2 logs careeros --lines 200 --nostream | grep "CareerOS migration"   # what it cleared (or "nothing to clear; done")
npm run e2e                                   # scoring, resume and drafts should now pass
# Per-call reasoning settings (effort, reserve, max_tokens, finish reason) for every OpenRouter call:
pm2 logs careeros --lines 400 --nostream | grep "reasoning=\["
# Which model served recent calls:
curl -s -H "Cookie: $CAREEROS_COOKIE" https://<host>/api/gateway | jq '.resolved, (.recentCalls | map_values(.[0] | {modelServed, ok}))'
```
Collectors (needs the real sites; the build sandbox could not reach either):
```
# Workday (Salesforce): expect jobs, and if it still fails the error now carries Workday's own message after "HTTP 422:"
curl -s -X POST -H "Content-Type: application/json" -H "Origin: https://salesforce.wd12.myworkdayjobs.com" -d '{"appliedFacets":{},"limit":20,"offset":0,"searchText":""}' https://salesforce.wd12.myworkdayjobs.com/wday/cxs/salesforce/External_Career_Site/jobs | jq '.total, (.jobPostings | length)'
# The Muse: pages start at 1
curl -s -o /dev/null -w "%{http_code}\n" "https://www.themuse.com/api/public/jobs?page=1&descending=true"   # expect 200
curl -s -o /dev/null -w "%{http_code}\n" "https://www.themuse.com/api/public/jobs?page=0&descending=true"   # if this is 404, that was the bug
npm run capture:fixtures -- --workday=https://salesforce.wd12.myworkdayjobs.com/en-US/External_Career_Site
```

## P3-4 Best-fit e2e job, off-track classification, summary rule logging
```
git pull origin claude/analyze-repo-structure-pXSLI && npm ci && npm run build && pm2 restart careeros
npm run e2e                  # step 3 now says which job it picked and why ("title matches Forward deployed engineer", with the next candidates)
E2E_STRICT=1 npm run e2e     # also fails steps 5 and 6 when the independent reviewer fails a draft
# Which summary rule the first draft broke (and what the retry did), in the generation log and per resume:
pm2 logs careeros --lines 400 --nostream | grep -E "summaryViolations=[1-9]"
npm run verify:resume -- <email> <slug>        # prints "rule check: first draft broke <rule> (<detail>); model retry ..." and "archetype=... (<why>)"
```
Off-track: ingest the Anthropic Account Executive posting (or any sales, recruiting or operations role) at /ingest. Expect an OFF-TRACK badge in the scoring panel (hover for why), on the job page and on the pipeline card; generating its resume should log `archetype=general (off_track: ...)`. A role that fits a track (a Forward Deployed Engineer) shows its track and no badge in lists. To override a wrong label, set the track by hand on the job page (the TRACK select).


## P4 One resume structure, contact search, resume import
Deploy:
```
su - careeros -c 'cd /home/careeros/app && git fetch origin claude/analyze-repo-structure-pXSLI && git reset --hard origin/claude/analyze-repo-structure-pXSLI && git log -1 --format="deployed %h %s" && rm -rf .next && npm install && npm run build && (pm2 delete careeros; pm2 start npm --name careeros -- start) && pm2 save'
```
E7, the structure in all six modes with real models (spend cap $0.50):
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run verify:structure -- raunaq1509@gmail.com <slug>'
```
Expect six lines, each `headings PROFILE>EXPERIENCE>BUILDS>SECTORS>SKILLS+CERTS>EDUCATION+PUBS  pages 2 ... PASS` (a section your profile has no data for is absent, never reordered), sub-labels at Global Strategy Consultancy only, and exit code 0. A section missing because the profile lacks it: use "Import your latest resume" on the profile page, or add Sector experience on the profile Skills tab.

E8, the end-to-end smoke test (ten steps):
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run e2e 2>&1 | grep -v "^\[CareerOS AI\]"'
```
Expect step 5 to pass the structure checks (heading order, role lines, sub-labels, 3+ builds, Certifications line, PROFILE, exact bullet text, PDF headings in order, at most two pages) and step 8 to say which contact-search provider ran and how many profiles it found, or the exact reason it could not (couldn't reach Exa / the key was rejected / the plan doesn't include API access / out of credit / rate limited / not set up). Never "fetch failed".

## P5 Follow-up after the first live run
Deploy:
```
su - careeros -c 'cd /home/careeros/app && git fetch origin claude/analyze-repo-structure-pXSLI && git reset --hard origin/claude/analyze-repo-structure-pXSLI && git log -1 --format="deployed %h %s" && rm -rf .next && npm install && npm run build && (pm2 delete careeros; pm2 start npm --name careeros -- start) && pm2 save'
```
Profile check (read-only):
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run check:profile -- raunaq1509@gmail.com'
```
Expect every role (company | title | dates; a sixth role, e.g. a second entry for one employer, is flagged), every project with its proposed kind to confirm, duplicate lines (the satellite line), repeated phrases ("high-stakes investment decisions"), missing sector data, and forbidden terms with the proposed substitute. Apply fixes on the profile page (Profile health panel; project kinds on Edit > Projects).

Verify (no slug: the 3 most recent applications in their detected mode, then all six modes for the most recent):
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run verify:structure -- raunaq1509@gmail.com'
```
Expect per run: headings in Part B order, pages <= 2, role lines (company | title | dates), build names (side builds only, at most 5), "cross-section duplicates: none", confidentiality "ok" (or BLOCKED naming the term and item), PASS; exit code 0.

Test:
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run e2e 2>&1 | grep -v "^\[CareerOS AI\]"'
```
Expect step 5 to pass the structure checks, including "no engagement appears in more than one section" and the confidentiality status line; step 8 contact search as before; step 7 lists paused sources once.

Sources:
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run probe:sources'
```
Expect the exact request and the first 500 characters of the response for Workday (Salesforce) (the scan's search, then the empty-search fallback) and The Muse, then each collector's result line. Paste the output for the next fix. Paused sources show on Settings > Job sources with a RESUME button.

## P6 Fixes from the live runs at 0390e89
Deploy:
```
su - careeros -c 'cd /home/careeros/app && git fetch origin claude/analyze-repo-structure-pXSLI && git reset --hard origin/claude/analyze-repo-structure-pXSLI && git log -1 --format="deployed %h %s" && rm -rf .next && npm install && npm run build && (pm2 delete careeros; pm2 start npm --name careeros -- start) && pm2 save'
```
Profile check (read-only):
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run check:profile -- raunaq1509@gmail.com'
```
Expect: every project with its proposed kind AND the evidence (confirm the side builds on Edit > Projects: only confirmed side builds render), Delbomblr Inc flagged as a role with no bullets, items with em dashes, and the years field if empty.

Verify:
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run verify:structure -- raunaq1509@gmail.com'
```
Expect per run: "10+ years" in the profile paragraph (from your profile field), builds only from confirmed side builds ("data warnings" if fewer than 3 are confirmed: not a failure), "duplicates (within and across sections): none", no role line without bullets (Delbomblr listed as "not rendered"), confidentiality ok, PASS.

Test:
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run e2e 2>&1 | grep -v "^\[CareerOS AI\]"'
```
Expect step 6: "cover letter has no forbidden term after substitution" PASS (or a refusal naming the term: never a staged draft with one).

Sources:
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run probe:sources'
```
Expect Workday (Salesforce) on salesforce.wd12.myworkdayjobs.com, and Remote OK and Jobicy each with their time. The Muse is gone. A probe never counts towards pausing.

One-off LinkedIn repair (lists first; applies only the numbers you approve):
```
su - careeros -c 'cd /home/careeros/app && npm run repair:linkedin -- raunaq1509@gmail.com'
su - careeros -c 'cd /home/careeros/app && npm run repair:linkedin -- raunaq1509@gmail.com --apply 1'
```

## P8 Portfolio, AI roles, people and outreach
Deploy as in section P6. The account is ADMIN_EMAIL from .env.
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run check:portfolio -- --links'
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run find:ai-roles'
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run find:ai-roles -- --save 3'
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a && npm run check:outreach'
```
Expect: 55 or more tools with their videos (one known broken link: the old live address of this app, set in the portfolio's own builds.ts); over 50 boards read with roles in your locations first; three jobs scored and added; then researched problems (or the reasons none was good enough), hiring managers, a founder, referrals and two draft messages. Nobody from the current employer may appear. check:outreach saves and sends nothing.

## P9 More than one person
Deploy as in section P6. Then the daily run (needs CRON_SECRET in .env):
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a; curl -s -m 600 -X POST -H "x-cron-secret: $CRON_SECRET" http://localhost:3000/api/cron/automation | cut -c1-600'
```
Expect `"ok":true` and `"people"` equal to the number of accounts. Before this version it always answered 401.
Invite someone: Settings, GENERATE INVITE, send the link. They land on /start.

## P10 The daily list
Deploy as in section P6, then open Today and press RUN IT NOW (10 to 20 minutes), or start it as the scheduler does and watch the log:
```
su - careeros -c 'cd /home/careeros/app && set -a && . ./.env && set +a; curl -s -X POST -H "x-cron-secret: $CRON_SECRET" http://localhost:3000/api/cron/automation; echo; pm2 logs careeros --lines 400 --nostream 2>&1 | grep "daily run" | tail -3'
```
Expect `{"ok":true,"started":true}`; when it ends, the log has "daily run finished" with counts for each person.

## P12 Applying on Greenhouse
1. You, Answers: fill in the sheet, save, download the extension, load it in Chrome, make a code and paste it.
2. Open a Greenhouse job on the wall, Application form, Prepare the form, check, Approve, Open the form, Fill it in.
3. Look at: the resume showing as attached, the phone country, every drop-down, and the list of what is left. Then submit or close the page; closing sends no application.
For Ashby: download the extension again (version 1.1), replace the folder and press Reload in chrome://extensions. Open an Ashby job from the wall, Application form, Open the form, Prepare my answers. Ashby saves answers with the company as they are filled in.

## P12 Gmail
1. Today, an "Email to ..." draft, Open in Gmail: Gmail opens with address, subject and words filled in.
2. Settings, Your Gmail: make an app password, connect, then Save to my Gmail drafts with the resume attached, and look in Drafts.

## P13 What is working
Open The wall, How it is going. The number applied should match the jobs you really applied to; archived ones you never applied to are not in it.

## P14 Job search, P15 Opportunities
1. As the student: Today, Run it now. There should be jobs in their city, remote ones, and "Also open for you".
2. Find jobs, Search for many: each line says where it is and which site it came from.
3. Find jobs, Opportunities: reasons should name real things from the profile. Press Help me start on one and read the plan and draft critically.

## P16 New look, P17 Institutes
1. Sign in on the phone and a computer: write a win on one, reload the other, it is there.
2. Phone icon: Android updates it by itself in a day or so; on an iPhone remove the icon and add it again (Share, Add to Home Screen).
3. Find it under Jobs, Search for many: IIT posts say "Closes" and "Needs a finished degree". If an institute shows an error there, its site may refuse the server; tell us which.

## P18 Panels and approvals
1. Phone: a job, Build it step by step. The panel is solid and the page behind does not move. Then Read it and download: the whole page fits.
2. Jobs, To approve: older items that failed before may appear again as "You approved this, but it did not go out". Try again, or press Reject.

## P19 to P21
1. Phone: Today, an email draft, Open in Gmail, ready to send. The mail app opens with To, Subject and the words. If another app opens, choose Gmail and "Always".
2. Type a change in "What should change?", press Change it, then Undo.
3. People, Projects to help, Find projects. Read three suggestions critically: is the quoted line yours, and would the help be real? Tell us which are off.
4. Optional, faster: a GitHub token with no permissions, as GITHUB_TOKEN in the server's .env, then restart.

## P22 and P23 Before inviting people
1. As the app's user, in the app directory: `npm run backup && npm run check:server`. Fix every line that says FIX.
2. Settings, Model gateway: set a monthly limit for OpenRouter.
3. Turn on snapshots or backups at the hosting company: the app's own copies are on the same disk.
4. Settings, Your Gmail: connect it, then send one email to yourself with Send now. It must be in your Gmail Sent folder.
5. To go back to a backup: stop the app (`pm2 stop careeros`), keep the present file by renaming careeros.db, careeros.db-wal and careeros.db-shm, copy the chosen file from `backups/` to careeros.db, start the app. Everyone signs in again.

## P24 Before a public post
1. Open the site in a private window: the front page asks for an email. Leave one, then find it under People, Invite someone, and press Let in 1.
2. After two or three nights: `npm run check:server`. The Job lists line says how many people one night serves; let in no more than half of that.

## P25 Paid plans
1. In the server's .env: SELLER_NAME, SELLER_EMAIL, SELLER_ADDRESS, SELLER_PHONE, NEXT_PUBLIC_APP_URL, and the three RAZORPAY settings with test keys. Restart. Never paste keys into a chat.
2. Razorpay dashboard, Webhooks: address `https://<host>/api/billing/webhook`, the same secret as RAZORPAY_WEBHOOK_SECRET, events payment.authorized, payment.captured, order.paid, refund.processed. Turn on automatic capture.
3. Signed in as the owner, Plans: pay with a Razorpay test card or test UPI. "Paid. You have Plus" must appear. Refund it in the dashboard: after a minute the plan is gone.
4. Put the live keys in, restart, pay once for real from a second account, and refund it.
5. People, Invite someone: Turn plans on. `npm run check:server` says "Plans: on" and "Payments: live".

## P26 Payments from outside India
1. Dodo Payments dashboard, test mode: two one-time products, Plus 19.00 USD and Pro 49.00 USD, both "tax inclusive", no discount. Put the two product ids, an API key and the webhook secret in the server's .env as DODO_PRODUCT_PLUS, DODO_PRODUCT_PRO, DODO_API_KEY, DODO_WEBHOOK_SECRET, with DODO_MODE=test. Restart.
2. Webhook address `https://<host>/api/billing/dodo`, events payment.succeeded, refund.succeeded, dispute.lost, dispute.accepted.
3. `npm run check:server`: "Payments outside India: test mode, and the prices match".
4. As the owner: Plans, Anywhere else, pay with a Dodo test card. You come back to "Paid. Your plan is on." Refund it in the dashboard: the plan ends.
5. After approval: make the same products in live mode, use the live ids, key and secret, DODO_MODE=live, restart, check:server again.

## P27 to P29
1. `npm run clean:jobs` shows how many jobs would go for each person; `npm run clean:jobs -- --yes` does it, after a backup. Then Jobs, As a list: the removed ones are at the bottom.
2. People, Invite someone: your tester shows "free as your guest".
3. A job you know well: Solve their problem first. Is the problem really theirs? Are the roadblocks ones you would expect? Is every "You have done this" true? Tell us which are not.
