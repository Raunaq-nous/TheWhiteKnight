// END-TO-END SMOKE TEST: the parts that do not touch the network or the
// database, so they can be unit-tested. scripts/e2e.ts uses them.
//   - runStep: runs one step, collects its checks, and turns a thrown error
//     into FAIL with the underlying reason (for a network failure: the host
//     and error code, not "fetch failed"). A failed step never stops the run.
//   - redactor: removes secret values from anything printed or written.
//   - renderReport: the markdown written to e2e-report.md.

import { describeNetworkError } from "./net-error";
import { assessTrackFit } from "./track-fit";
import { trackById } from "./career-tracks";

export type CheckLine = { ok: boolean; label: string; detail?: string };
export type StepStatus = "PASS" | "FAIL";
export type StepResult = { n: number; title: string; status: StepStatus; checks: CheckLine[]; notes: string[]; reason?: string; ms: number };

export type Checker = {
  /**
   * Records a check; the step fails if any check fails. `failDetail` is the
   * reason shown when it fails; `passDetail` is information shown when it passes.
   */
  check(label: string, ok: boolean, failDetail?: string, passDetail?: string): boolean;
  /** Information that is not a pass or fail (counts, scores, model names). */
  note(text: string): void;
};

/** The reason a step threw, with the cause under a bare "fetch failed" made visible. */
export function describeFailure(e: unknown): string {
  const net = describeNetworkError(e);
  if (net) return `${net.plain}${net.host || net.code ? ` [${[net.host ? `host=${net.host}` : "", net.code ? `code=${net.code}` : ""].filter(Boolean).join(" ")}]` : ""}`;
  if (e instanceof Error) return e.message || e.name;
  return String(e);
}

export async function runStep(n: number, title: string, fn: (c: Checker) => Promise<void>, now: () => number = Date.now): Promise<StepResult> {
  const checks: CheckLine[] = [];
  const notes: string[] = [];
  const started = now();
  const c: Checker = {
    check(label, ok, failDetail, passDetail) {
      const detail = ok ? passDetail : failDetail;
      checks.push({ ok, label, ...(detail ? { detail } : {}) });
      return ok;
    },
    note(text) { notes.push(text); },
  };
  let reason: string | undefined;
  try {
    await fn(c);
  } catch (e) {
    reason = describeFailure(e);
  }
  const failed = checks.filter(x => !x.ok);
  if (!reason && failed.length) reason = failed.map(f => f.detail ? `${f.label}: ${f.detail}` : f.label).join("; ");
  const status: StepStatus = reason ? "FAIL" : "PASS";
  return { n, title, status, checks, notes, ...(reason ? { reason } : {}), ms: now() - started };
}

/** Environment variable names whose values are secrets (by name), and values long enough to matter. */
export function secretValues(env: Record<string, string | undefined>, extra: (string | undefined)[] = []): string[] {
  const out = new Set<string>();
  for (const [k, v] of Object.entries(env)) {
    if (v && v.length >= 8 && /(KEY|TOKEN|SECRET|PASSWORD|PASS|AUTH|CREDENTIAL)/i.test(k)) out.add(v);
  }
  for (const v of extra) if (v && v.length >= 8) out.add(v);
  return [...out].sort((a, b) => b.length - a.length);
}

/** A function that replaces every secret value (and its url-encoded form) with [redacted]. */
export function redactor(secrets: string[]): (text: string) => string {
  const needles = secrets.flatMap(s => [s, encodeURIComponent(s)]).filter((s, i, a) => s.length >= 8 && a.indexOf(s) === i);
  return (text: string) => needles.reduce((t, n) => t.split(n).join("[redacted]"), text);
}

export function renderStepConsole(r: StepResult): string {
  const lines = [`${r.status === "PASS" ? "PASS" : "FAIL"}  ${r.n}. ${r.title}  (${(r.ms / 1000).toFixed(1)}s)`];
  for (const c of r.checks) lines.push(`      ${c.ok ? "ok  " : "FAIL"} ${c.label}${c.detail ? `: ${c.detail}` : ""}`);
  for (const n of r.notes) lines.push(`      ${n}`);
  if (r.status === "FAIL" && r.reason) lines.push(`      reason: ${r.reason}`);
  return lines.join("\n");
}

export type ReportMeta = {
  startedAt: string;
  finishedAt: string;
  account: string;
  baseUrl: string;
  spendUsd: number;
  spendCapUsd: number;
  modelCalls: number;
};

export function renderReport(results: StepResult[], meta: ReportMeta): string {
  const passed = results.filter(r => r.status === "PASS").length;
  const lines = [
    "# CareerOS end-to-end smoke test",
    "",
    `Run: ${meta.startedAt} to ${meta.finishedAt}`,
    `Account: ${meta.account}`,
    `App: ${meta.baseUrl}`,
    `Model spend: $${meta.spendUsd.toFixed(4)} of a $${meta.spendCapUsd.toFixed(2)} cap (${meta.modelCalls} model calls this process)`,
    `Result: ${passed} of ${results.length} steps passed${passed === results.length ? "" : `, ${results.length - passed} failed`}`,
    "",
    "| # | Step | Result | Reason |",
    "| --- | --- | --- | --- |",
    ...results.map(r => `| ${r.n} | ${r.title} | ${r.status} | ${r.status === "FAIL" ? (r.reason ?? "").replace(/\|/g, "/").replace(/\n/g, " ") : ""} |`),
    "",
  ];
  for (const r of results) {
    lines.push(`## ${r.n}. ${r.title}: ${r.status}`, "");
    for (const c of r.checks) lines.push(`- ${c.ok ? "PASS" : "FAIL"} ${c.label}${c.detail ? `: ${c.detail}` : ""}`);
    for (const n of r.notes) lines.push(`- ${n}`);
    if (r.status === "FAIL" && r.reason) lines.push("", `Reason: ${r.reason}`);
    lines.push("");
  }
  return lines.join("\n");
}

// ─── Choosing the job to test with ──────────────────────────────────────────

export type JobChoice<T> = { job: T; score: number; trackId: string | null; trackLabel: string | null; fits: boolean; reason: string };

/**
 * Ranks a board's postings by how well their TITLES match the career tracks
 * (a track title match counts 5, each track keyword in the title counts 1;
 * the same scoring the app uses to classify a job, on the title alone, since
 * a board listing has no description yet). A title that fits a track ranks
 * above one that does not; a job with a location ranks above one without;
 * ties keep the board's order. Best first.
 */
export function rankJobsByTracks<T extends { title: string; location?: string | null }>(jobs: T[]): JobChoice<T>[] {
  const rows = jobs.map((job, index) => {
    const fit = assessTrackFit({ role: job.title, jdRaw: "" });
    const track = fit ? trackById(fit.id) : undefined;
    const score = fit ? Math.max(...fit.scores.map(s => s.score)) : 0;
    const fits = !!fit && (fit.titleMatch || fit.keywordHits > 0) && !/another function/.test(fit.why);
    const reason = !fit
      ? "no track word in the title"
      : fit.titleMatch ? `title matches ${track?.label}`
      : fit.keywordHits ? `${fit.keywordHits} ${track?.label} keyword(s) in the title`
      : "no track evidence in the title";
    return { index, job, score, trackId: fit?.id ?? null, trackLabel: track?.label ?? null, fits, reason };
  });
  rows.sort((a, b) => Number(b.fits) - Number(a.fits) || b.score - a.score || Number(!!b.job.location) - Number(!!a.job.location) || a.index - b.index);
  return rows.map(r => ({ job: r.job, score: r.score, trackId: r.trackId, trackLabel: r.trackLabel, fits: r.fits, reason: r.reason }));
}

// ─── The independent reviewer's verdict ─────────────────────────────────────

export type ReviewerVerdict = {
  verdict: "PASS" | "FAIL"; attempts: number; regenerated: boolean; error?: string;
  criteria: { label: string; pass: boolean; finding: string }[];
};

/**
 * Reports the reviewer's verdict on a draft. By default it is information: a
 * draft the reviewer fails is the reviewer doing its job, and only a
 * technical error (the reviewer could not run) fails the step. With `strict`
 * (E2E_STRICT=1) a FAIL verdict fails the step too.
 */
export function reportReviewer(c: Checker, what: string, ev: ReviewerVerdict, strict = false): void {
  const failing = ev.criteria.filter(x => !x.pass).map(x => `${x.label}: ${x.finding}`);
  c.check(`independent reviewer ran on the ${what}`, !ev.error, `the reviewer call failed: ${ev.error}`);
  c.note(`reviewer on the ${what}: ${ev.verdict} after ${ev.attempts} attempt(s)${ev.regenerated ? ", regenerated once" : ""}${failing.length ? `; findings: ${failing.join("; ")}` : ""}`);
  if (strict) c.check(`independent reviewer passes the ${what} (E2E_STRICT)`, ev.verdict === "PASS", failing.join("; ") || "verdict FAIL");
}

