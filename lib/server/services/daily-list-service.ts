import "server-only";
// THE DAILY LIST, for one person: score the roles found for them that were
// never scored before, choose the few worth a real application
// (lib/daily-list.ts), and draft what each needs: a resume for every pick,
// and for the first ones a researched problem, the people, and a message to
// each. Drafts only. Nothing is staged, sent or submitted here: this file
// must never import the approval executor or the send service.

import type { ProviderSettings } from "../../ai-client";
import { isDeleted } from "../auth";
import { removedRecords } from "./clean-jobs";
import { cleanDaily, defaultDaily, LEDGER_DAYS, pickBest, worthApplying, type DailyDraft, type DailyPick, type DailyRun, type DailySettings, type Scored } from "../../daily-list";
import { resumeContentToMarkdown } from "../../resume-structure";
import type { ContactProfile } from "../../prompts";
import type { Application } from "../../store";
import { applicationRepo, notificationRepo, settingsRepo } from "../repositories";
import { savedPlan } from "../personal";
import { AllowanceError, aiLeft, aiSpentToday, isOwner, limitsOf, takeSearches } from "../usage";
import { getUserSingleton, setUserSingleton } from "../user-singletons";
import { isDuplicateJob } from "./automation-service";
import { lastAiRoleSearch, roleText, runAiRoleSearch, saveRole, scoreRole, searchForScoring, type ScoreOutput } from "./ai-role-search";
import { withOwnerSearchKeys } from "./contact-search-service";
import { generateEvaluatedDraft } from "./draft-service";
import { makeOutreachBrief } from "./outreach-brief-service";
import { buildPeopleSet } from "./people-set-service";
import { playbookForGeneration } from "./playbook-service";
import { generateEvaluatedResume } from "./resume-generation-service";

const CONCURRENCY = 4;
const FAILURES_TO_STOP = 6;
/** Below this many jobs within reach, the list looks further away as well. */
const THIN = 25;
const CLOSEST = 6;
const SEARCH_MAX_AGE_MS = 6 * 3600_000;
/** Of the day's money, how much may go on scoring: the rest is for the drafts. */
const SCORING_SHARE = 0.6;
const SEARCHES_PER_JOB = 23;

const usd = () => { const n = Number(process.env.DAILY_LIST_USD); return process.env.DAILY_LIST_USD?.trim() && Number.isFinite(n) && n >= 0 ? n : 1.5; };
export const dailyBudget = (email: string) => (isOwner(email) ? usd() : Math.min(limitsOf(email).aiDay, aiSpentToday(email) + aiLeft(email)));

export function getDailySettings(email: string): DailySettings { return cleanDaily(getUserSingleton<DailySettings>(email, "daily_settings"), defaultDaily(isOwner(email))); }
export function saveDailySettings(email: string, s: Partial<DailySettings>): DailySettings { const next = cleanDaily(s, getDailySettings(email)); setUserSingleton(email, "daily_settings", next); return next; }

const LEDGER = "daily_scores", WORTH = "daily_worth", RUN = "daily_run";
export function scoreLedger(email: string): Record<string, Scored> { return getUserSingleton<Record<string, Scored>>(email, LEDGER) ?? {}; }

const running = ((globalThis as { __careeros_daily?: Set<string> }).__careeros_daily ??= new Set<string>());
export const isRunning = (email: string) => running.has(email);
/** The last run. One that never finished and is not going now was cut off, by a restart for example; its scores are kept. */
export function lastRun(email: string): DailyRun | null {
  const r = getUserSingleton<DailyRun>(email, RUN);
  return r && !r.finishedAt && !isRunning(email) ? { ...r, stage: "stopped before it finished; what was scored is kept" } : r;
}

export type DailyDeps = {
  search: typeof runAiRoleSearch; score: typeof scoreRole; text: typeof roleText; resume: typeof generateEvaluatedResume;
  brief: typeof makeOutreachBrief; people: typeof buildPeopleSet; draft: typeof generateEvaluatedDraft;
};
const REAL: DailyDeps = { search: runAiRoleSearch, score: scoreRole, text: roleText, resume: generateEvaluatedResume, brief: makeOutreachBrief, people: buildPeopleSet, draft: generateEvaluatedDraft };

// Lists take turns: a few at a time, so a day when many people join does not start hundreds of AI calls at
// once. Someone waiting on their screen goes ahead of the nightly run.
export const listsAtOnce = () => { const n = Math.floor(Number(process.env.LISTS_AT_ONCE)); return n >= 1 && n <= 10 ? n : 3; };
type Turn = { email: string; person: boolean; go: () => void };
const turns = ((globalThis as { __careeros_turns?: { going: number; waiting: Turn[] } }).__careeros_turns ??= { going: 0, waiting: [] });
async function myTurn(email: string, person: boolean): Promise<void> {
  if (turns.going < listsAtOnce()) { turns.going++; return; }
  await new Promise<void>(go => { const t = { email, person, go }, at = person ? turns.waiting.findIndex(w => !w.person) : -1; if (at < 0) turns.waiting.push(t); else turns.waiting.splice(at, 0, t); });
}
function turnOver(): void { const next = turns.waiting.shift(); if (next) next.go(); else turns.going--; }
/** How many lists go before this person's; null when theirs is not waiting. */
export function listsAhead(email: string): number | null { const i = turns.waiting.findIndex(w => w.email === email); return i < 0 ? null : i + 1; }

export async function runDailyList(email: string, opts: { force?: boolean; now?: Date } = {}, deps: DailyDeps = REAL): Promise<DailyRun | null> {
  const now = opts.now ?? new Date(), date = now.toISOString().slice(0, 10);
  const settings = getDailySettings(email);
  const before = getUserSingleton<DailyRun>(email, RUN);
  if (isRunning(email)) return lastRun(email);
  if (!opts.force && (!settings.on || (before?.date === date && before.finishedAt && !before.error))) return null;
  if (!isOwner(email) && !savedPlan(email)?.confirmed) return null;

  running.add(email);
  await myTurn(email, !!opts.force);
  const run: DailyRun = { date, startedAt: now.toISOString(), finishedAt: null, stage: "reading the job boards", read: 0, matching: 0, local: 0, scored: 0, alreadyScored: 0, left: 0, worth: 0, picked: 0, held: [], notes: [] };
  const step = (stage: string) => { if (isDeleted(email)) throw new Error("the account was deleted"); run.stage = stage; setUserSingleton(email, RUN, run); };
  try {
    step(run.stage);
    const last = lastAiRoleSearch(email);
    // A search made before remote work and kinds were understood is done again.
    const dated = !!last && !isOwner(email) && last.roles.every(r => !r.reach);
    if (!last || dated || now.getTime() - new Date(last.ranAt).getTime() > SEARCH_MAX_AGE_MS) await deps.search(email);
    const ready = searchForScoring(email);
    const m = settingsRepo.getModelSettings(email);
    const provider: ProviderSettings | undefined = m.provider !== "together" ? { provider: m.provider, model: m.model, apiKey: m.apiKey } : undefined;
    run.read = ready.search.boards.reduce((n, b) => n + b.postings, 0);
    run.matching = ready.search.roles.length;

    // ── Score what is new ──
    const oldest = now.getTime() - LEDGER_DAYS * 86_400_000;
    const ledger = Object.fromEntries(Object.entries(scoreLedger(email)).filter(([, s]) => new Date(s.at).getTime() > oldest));
    const worth = getUserSingleton<Record<string, ScoreOutput>>(email, WORTH) ?? {};
    // Nobody gets an empty list: first where they would work and remote jobs open to them, then their own
    // country and remote jobs worth asking about; only when that is thin, jobs they would have to move for.
    const reachable = ready.search.roles.filter(r => r.inPlace || r.reach === "country" || r.reach === "remote-ask");
    const local = reachable.length >= THIN ? reachable : [...reachable, ...ready.search.roles.filter(r => !reachable.includes(r)).slice(0, THIN - reachable.length)];
    const apps = applicationRepo.list(email);
    const gone = removedRecords(email), open = local.filter(r => !isDuplicateJob(apps, r) && !isDuplicateJob(gone, r));
    const fresh = open.filter(r => !ledger[r.url]);
    run.local = local.length; run.alreadyScored = open.length - fresh.length;
    // A posting that cannot be read does not use up the day: the next one takes its place, up to a limit on reading.
    const queue = fresh.slice(0, settings.score * 3);
    let going = 0;
    const cap = dailyBudget(email) * SCORING_SHARE;
    let failures = 0, stop = "";
    step(`scoring ${Math.min(queue.length, settings.score)} jobs`);
    const keep = () => { setUserSingleton(email, LEDGER, ledger); setUserSingleton(email, WORTH, Object.fromEntries(Object.entries(worth).filter(([u]) => ledger[u]))); };
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (!stop && run.scored + going < settings.score) {
        const role = queue.shift();
        if (!role) return;
        if (aiSpentToday(email, now) >= cap) { stop = limitsOf(email).plan?.id === "free" ? "scoring and drafts are part of a paid plan (see Plans, under You). The jobs found for you are under Search for many" : !cap && !isOwner(email) ? "you have used the AI in your plan for now (see Plans, under You)" : `the day's budget for scoring ($${cap.toFixed(2)}) was reached`; queue.unshift(role); return; }
        going++;
        const jd = await deps.text(ready, role).catch(() => "");
        if (!jd) { going--; ledger[role.url] = { url: role.url, company: role.company, title: role.title, location: role.location, at: now.toISOString(), score: 0, recommendation: "skip", label: "No description", fit: role.fit, why: "The posting's text could not be read.", gaps: [] }; continue; }
        try {
          const s = await deps.score(email, ready, role, jd, provider);
          failures = 0; run.scored++; going--;
          ledger[role.url] = {
            url: role.url, company: role.company, title: role.title, location: role.location, at: now.toISOString(), score: s.totalScore, recommendation: s.recommendation, label: s.recommendationLabel, fit: role.fit,
            why: s.scores.cv_match.reasoning.slice(0, 400), gaps: (s.scores.cv_match.gaps ?? []).slice(0, 4).map(g => g.slice(0, 160)), ...(role.reach && role.reach !== "here" ? { reach: role.reach } : !role.inPlace ? { reach: "elsewhere" as const } : {}), ...(role.closes ? { closes: role.closes } : {}),
          };
          if (worthApplying(s)) worth[role.url] = s;
          if (run.scored % 10 === 0) { keep(); step(`scoring: ${run.scored} done, ${Math.min(queue.length, Math.max(0, settings.score - run.scored))} to go`); }
        } catch (e) {
          going--;
          if (e instanceof AllowanceError) { stop = e.message; return; }
          if (++failures >= FAILURES_TO_STOP) stop ||= `scoring stopped after ${failures} failures in a row: ${(e as Error).message.slice(0, 160)}`;
        }
      }
    }));
    keep();
    run.left = fresh.filter(r => !ledger[r.url]).length;
    if (stop) run.notes.push(`${stop.charAt(0).toUpperCase()}${stop.slice(1)}. ${run.left} job${run.left === 1 ? " is" : "s are"} left for tomorrow.`);

    // ── Choose ── only from postings still open today
    const candidates = open.map(r => ledger[r.url]).filter((s): s is Scored => !!s && !!worth[s.url]);
    run.worth = candidates.length;
    const waiting = apps.filter(a => a.dailyPick && (a.status === "sourced" || a.status === "reviewed")).length;
    const room = Math.max(0, Math.min(settings.picks, settings.picks * 3 - waiting));
    if (!room && settings.picks) run.notes.push(`${waiting} earlier picks are still waiting for you, so nothing was added. Apply to them or skip them first.`);
    const { picks, held } = pickBest(candidates, apps, room, now);
    run.held = held.slice(0, 30);
    run.unread = open.filter(r => ledger[r.url]?.label === "No description" && r.reach !== "elsewhere" && !r.stretch).sort((a, b) => b.fit - a.fit).slice(0, 12).map(r => ({ url: r.url, title: r.title, company: r.company, location: r.location, reach: r.reach, kinds: r.kinds, ...(r.closes ? { closes: r.closes } : {}) }));
    // Few or none good enough: show the nearest ones, honestly labelled, rather than nothing.
    if (picks.length < 3) run.closest = open.map(r => ledger[r.url]).filter((s): s is Scored => !!s && !worth[s.url] && s.score > 0).sort((a, b) => b.score - a.score).slice(0, CLOSEST);

    // ── Save, then draft ── each pick is in the pipeline before any drafting starts
    const saved: Application[] = [];
    for (const [i, p] of picks.entries()) {
      const role = open.find(r => r.url === p.url)!;
      const app = await saveRole(email, ready, role, await deps.text(ready, role), worth[p.url], "Chosen by the daily list.", provider);
      const dailyPick: DailyPick = { date, rank: i + 1, why: p.why, gaps: p.gaps, ...(p.reach ? { reach: p.reach } : {}), ...(p.closes ? { closes: p.closes } : {}), resume: "failed", resumeNote: "not drafted yet", drafts: [] };
      applicationRepo.update(email, app.id, { dailyPick, nextAction: "On today's list: check the drafts, then apply on the company's site" });
      saved.push({ ...app, dailyPick });
      run.picked = i + 1;
    }
    const playbook = playbookForGeneration(email), outreach = Math.min(settings.outreach, isOwner(email) ? Infinity : limitsOf(email).plan?.outreachADay ?? Infinity);
    for (const [i, app] of saved.entries()) {
      step(`writing the resume for ${app.company} (${i + 1} of ${saved.length})`);
      try {
        const r = await deps.resume(ready.profile, app, provider, undefined, playbook);
        app.dailyPick = { ...app.dailyPick!, resume: "ready", resumeNote: r.evaluation.verdict === "FAIL" ? "The reviewer had comments: read them on the job's page." : undefined };
        applicationRepo.update(email, app.id, { resumeContent: r.data, resumeArchetype: r.archetype, resumeMarkdown: resumeContentToMarkdown(r.data), resumeExport: null, evaluations: { ...(app.evaluations ?? {}), resume: r.evaluation }, dailyPick: app.dailyPick });
      } catch (e) {
        app.dailyPick = { ...app.dailyPick!, resumeNote: (e as Error).message.slice(0, 200) };
        applicationRepo.update(email, app.id, { dailyPick: app.dailyPick });
      }
    }
    for (const [i, app] of saved.slice(0, outreach).entries()) {
      step(`researching ${app.company} and the people there (${i + 1} of ${Math.min(saved.length, outreach)})`);
      const { drafts, note, changes } = await outreachFor(email, app, ready.profile, provider, playbook, deps);
      app.dailyPick = { ...app.dailyPick!, drafts, ...(note ? { outreachNote: note } : {}) };
      applicationRepo.update(email, app.id, { ...changes, dailyPick: app.dailyPick });
    }

    // A day when nothing could be scored is a failed day: the next run tries again.
    if (failures >= FAILURES_TO_STOP && !run.scored) run.error = stop;
    run.finishedAt = new Date().toISOString();
    step("done");
    if (run.picked) notificationRepo.add(email, {
      type: "automation_run", title: `${run.picked} job${run.picked === 1 ? "" : "s"} worth applying to today`,
      body: `${saved.slice(0, 3).map(a => `${a.company}: ${a.role}`).join("; ")}${saved.length > 3 ? `; and ${saved.length - 3} more` : ""}. Open Today for the drafts.`,
    });
    return run;
  } catch (e) {
    run.error = (e as Error).message; run.finishedAt = new Date().toISOString();
    if (!isDeleted(email)) step("failed");
    return run;
  } finally { running.delete(email); turnOver(); }
}

async function outreachFor(email: string, app: Application, profile: Parameters<DailyDeps["people"]>[1], provider: ProviderSettings | undefined, playbook: ReturnType<typeof playbookForGeneration>, deps: DailyDeps): Promise<{ drafts: DailyDraft[]; note?: string; changes: Partial<Application> }> {
  const keys = withOwnerSearchKeys(email);
  if (!keys.exaApiKey) return { drafts: [], note: "No messages: researching a company needs an Exa key in Settings.", changes: {} };
  try { takeSearches(email, SEARCHES_PER_JOB); } catch (e) { return { drafts: [], note: (e as Error).message, changes: {} }; }
  const changes: Partial<Application> = {};
  try {
    const [brief, people] = await Promise.all([deps.brief(email, app, keys.exaApiKey, provider), deps.people(app, profile, keys).catch(() => null)]);
    changes.outreachBrief = brief;
    if (people) changes.peopleSet = people;
    if (!brief.angles.length) return { drafts: [], note: `No message: nothing found at ${app.company} was specific enough to be worth sending. Open the job to see what was turned down.`, changes };
    const boss = people?.hiringManager, friend = people?.referrals[0], recruiter = people?.recruiter;
    const to: [DailyDraft["kind"], ContactProfile & { email?: string }][] = [
      ...(boss ? [[boss.email ? "outreach-hm" : "linkedin-dm", { ...boss, role: "hiring_manager" }] as [DailyDraft["kind"], ContactProfile & { email?: string }]] : recruiter ? [["linkedin-dm", { ...recruiter, role: "recruiter" }] as [DailyDraft["kind"], ContactProfile]] : []),
      ...(friend ? [["referral-dm", { ...friend, role: "referral_candidate" }] as [DailyDraft["kind"], ContactProfile]] : []),
    ];
    if (!to.length) return { drafts: [], note: `The problem is found, but nobody to write to at ${app.company} yet. Open the job to look yourself.`, changes };
    const drafts: DailyDraft[] = [];
    for (const [kind, person] of to) {
      const d = await deps.draft({ action: kind, profile, app: { ...app, outreachBrief: brief }, target: person, providerSettings: provider, playbook });
      drafts.push({ kind, to: { name: person.name, title: person.title, linkedinUrl: person.linkedinUrl, email: person.email }, text: d.text, toCheck: [...d.toCheck, ...(d.confidentiality.ok ? [] : [`It contains ${d.confidentiality.labels.join(", ")}: remove that`])] });
    }
    return { drafts, changes };
  } catch (e) { return { drafts: [], note: `Messages were not written: ${(e as Error).message.slice(0, 200)}`, changes }; }
}
