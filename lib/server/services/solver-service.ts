import "server-only";
// Works out the problem, the roadblocks and the small tool for one job, and
// writes the message from them. Everything said to come from the posting or
// from the person is checked against their exact words here, not by the model.
import { z } from "zod";
import { chat, chatJSON, type ProviderSettings } from "../../ai-client";
import { quoteIsIn, chosenAngle } from "../../outreach-brief";
import { isTheirs } from "../../open-help";
import { currentEmployers, mentionsCompany, outreachProfile } from "../../outreach-profile";
import { buildProfileContext } from "../../prompts";
import { SOLVER_KINDS, solverMessagePrompt, solverProblems, solverPrompt, type ProblemSolver, type SolverMessage } from "../../problem-solver";
import { screenDraft } from "../draft-confidentiality";
import { getGrowth } from "../growth";
import { withStage } from "../personal";
import { applicationRepo, profileRepo, settingsRepo } from "../repositories";
import { checkClaims } from "./outreach-brief-service";

export class SolverError extends Error { constructor(m: string, readonly status = 400) { super(m); } }
const S = z.string().catch("");
const Out = z.object({
  problem: z.string(), quote: S, who: S, kind: z.enum(SOLVER_KINDS).catch("other"),
  roadblocks: z.array(z.object({ title: z.string(), when: S, quote: S, answer: z.string(), basis: z.enum(["done", "would_try"]).catch("would_try"), yours: S })).min(1),
  tool: z.object({ name: z.string(), does: z.string(), input: S, output: S, shows: S, steps: z.array(z.string()).min(2), hours: z.coerce.number().catch(8), learn: z.array(z.string()).catch([]) }),
});
const model = (email: string): ProviderSettings | undefined => { const m = settingsRepo.getModelSettings(email); return m.provider !== "together" ? { provider: m.provider, model: m.model, apiKey: m.apiKey } : undefined; };

/** Subjects in their own book: the only thing a message may say they are studying. */
export function studyingOf(email: string): string[] {
  const book = getGrowth(email)?.book;
  return Array.isArray(book) ? [...new Set(book.map(c => String((c as { skill?: string }).skill ?? "").trim()).filter(Boolean))].slice(0, 8) : [];
}
function load(email: string, appId: string) {
  const app = applicationRepo.getById(email, appId), raw = profileRepo.get(email);
  if (!app) throw new SolverError("That job is no longer on your list.", 404);
  if (!raw) throw new SolverError("Set up your profile first.");
  const full = withStage(email, raw), safe = outreachProfile(full);
  return { app, full, safe, facts: buildProfileContext(safe).slice(0, 14_000) };
}

export async function makeSolver(email: string, appId: string, own = "", now = new Date()): Promise<ProblemSolver> {
  const { app, facts } = load(email, appId), posting = (app.jdRaw ?? "").trim().slice(0, 14_000);
  if (posting.length < 200) throw new SolverError("This job has no posting text to work from. Open The posting and paste it in first.", 422);
  const angle = chosenAngle(app), studying = studyingOf(email), clean = (s: string, n = 500) => screenDraft(s.trim().slice(0, n)).text;
  const out = await chatJSON<z.infer<typeof Out>>([{ role: "user", content: solverPrompt(app, { posting, facts, studying, own: own.trim().slice(0, 600), research: angle && angle.source.title !== "your own note" ? `${angle.problem}\n${(angle.evidence ?? []).map(e => `"${e.quote}" (${e.title})`).join("\n")}`.slice(0, 2_500) : undefined }) }], { temperature: 0.4, maxTokens: 3_500, task: "gap_analysis" }, model(email), Out);
  const quote = quoteIsIn(out.quote, posting, 4) ? out.quote.trim() : "";
  if (!quote && !own.trim()) throw new SolverError("Nothing came back that the posting really shows. Try again, or write the problem yourself.", 502);
  const roadblocks = out.roadblocks.filter(r => r.title.trim() && r.answer.trim()).slice(0, 4).map((r, i) => {
    // "I have done this" needs their own words behind it; otherwise it is what they would try.
    const done = r.basis === "done" && isTheirs(r.yours, facts);
    return { id: `r${i + 1}`, title: clean(r.title, 120), when: clean(r.when, 300), quote: quoteIsIn(r.quote, posting, 4) ? r.quote.trim().slice(0, 300) : "", answer: clean(r.answer), basis: done ? "done" as const : "would_try" as const, yours: done ? r.yours.trim().slice(0, 300) : "" };
  });
  if (roadblocks.length < 2) throw new SolverError("Too little came back to be useful. Try again.", 502);
  const t = out.tool, before = app.solver?.tool;
  const solver: ProblemSolver = {
    problem: clean(out.problem), quote, who: clean(out.who, 200), kind: out.kind, studying, roadblocks, madeAt: now.toISOString(),
    // Something they are already building, or built, is not swapped for a new idea.
    tool: before && before.status !== "idea" ? before : { name: clean(t.name, 80), does: clean(t.does, 300), input: clean(t.input, 200), output: clean(t.output, 200), shows: clean(t.shows, 300), steps: t.steps.map(s => clean(s, 220)).filter(Boolean).slice(0, 6), hours: Math.min(40, Math.max(2, Math.round(t.hours) || 8)), learn: t.learn.map(s => clean(s, 50)).filter(Boolean).slice(0, 3), status: "idea" },
  };
  applicationRepo.update(email, appId, { solver });
  return solver;
}

export async function writeSolverMessage(email: string, appId: string, channel: "email" | "linkedin", to?: { name: string; title?: string }, opts: { as?: "hiring" | "referral" | "founder"; keep?: boolean } = {}): Promise<{ solver: ProblemSolver; message: SolverMessage }> {
  const { app, full, safe, facts } = load(email, appId), s = app.solver;
  if (!s) throw new SolverError("Work out the problem first.");
  const signOff = channel === "email" ? [safe.name, [safe.email, safe.phone].filter(Boolean).join(" | ")].filter(Boolean).join(", then ") : safe.name.split(" ")[0];
  const prompt = solverMessagePrompt(app, s, { channel, from: safe.name, facts, to: to?.name.trim() ? { name: to.name.trim().slice(0, 100), title: to.title?.slice(0, 120) } : undefined, signOff, as: opts.as }), known = prompt.split("\nTASK\n")[0];
  const write = async (more = "") => screenDraft((await chat([{ role: "user", content: prompt + more }], { temperature: 0.5, maxTokens: 1_300, task: "drafting" }, model(email))).trim());
  const wrong = async (t: string) => [...solverProblems(t, s), ...currentEmployers(full).filter(c => mentionsCompany(t, c)).map(c => `It names your current employer, ${c}: leave that out`), ...await checkClaims(t, known, model(email))];
  let d = await write(), bad = await wrong(d.text);
  if (bad.length) { d = await write(`\n\nYour last draft:\n${d.text}\n\nWhat is wrong with it:\n- ${bad.join("\n- ")}\nWrite it again without those problems. Drop a claim rather than soften it.`); bad = await wrong(d.text); }
  if (!d.text) throw new SolverError("Nothing came back. Try again.", 502);
  const message: SolverMessage = { channel, ...(to?.name ? { to: to.name } : {}), draft: d.text, toCheck: [...new Set([...d.labels.map(l => `It names something confidential: ${l}`), ...bad])] };
  // Read again: the person may have changed the tool while this was being written.
  const fresh = applicationRepo.getById(email, appId)?.solver ?? s;
  if (opts.keep === false) return { solver: fresh, message };
  const solver = { ...fresh, messages: [...(fresh.messages ?? []).filter(m => m.channel !== channel), message] };
  applicationRepo.update(email, appId, { solver });
  return { solver, message };
}
