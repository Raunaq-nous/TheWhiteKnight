// END-TO-END SMOKE TEST: the parts that do not touch the network or the
// database, so they can be unit-tested. scripts/e2e.ts uses them.
//   - runStep: runs one step, collects its checks, and turns a thrown error
//     into FAIL with the underlying reason (for a network failure: the host
//     and error code, not "fetch failed"). A failed step never stops the run.
//   - redactor: removes secret values from anything printed or written.
//   - renderReport: the markdown written to e2e-report.md.

import { describeNetworkError } from "./net-error";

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
