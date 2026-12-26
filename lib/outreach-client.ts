// Client calls for the outreach brief and the people set.
import { getModelSettings } from "./model-settings";
import type { OutreachBrief } from "./outreach-brief";
import type { ProblemSolver } from "./problem-solver";
import type { PeopleSet } from "./people-set";
import { updateApplication, type Application } from "./store";

async function post<T>(url: string, body: unknown): Promise<T & { error?: string }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Request failed: ${res.status}`), { data });
  return data;
}

export async function fetchOutreachBrief(app: Application, ownProblem?: string): Promise<OutreachBrief> {
  const s = getModelSettings();
  const providerSettings = s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined;
  return (await post<{ brief: OutreachBrief }>("/api/outreach/brief", { app, ownProblem, providerSettings })).brief;
}

export type ManualSearch = { label: string; url: string };
export async function fetchPeopleSet(app: Application): Promise<{ set: PeopleSet; manual: ManualSearch[] }> {
  return post<{ set: PeopleSet; manual: ManualSearch[] }>("/api/contacts/people-set", { app });
}

export type Made = { text: string; toCheck: string[]; solver: ProblemSolver };
/** A message from the posting's own problem (lib/problem-solver.ts): works for everyone, with no web research. */
export async function solverDraft(app: Application, channel: "email" | "linkedin", to: { name: string; title?: string } | undefined, as: "hiring" | "referral" | "founder"): Promise<Made> {
  if (!app.solver) await post("/api/solver", { action: "make", appId: app.id });
  const d = await post<{ solver: ProblemSolver; message: { draft: string; toCheck: string[] } }>("/api/solver", { action: "message", appId: app.id, channel, to, as, keep: false });
  void updateApplication(app.id, { solver: d.solver });
  return { text: d.message.draft, toCheck: d.message.toCheck, solver: d.solver };
}
/** True when the reason nothing was found is that this account has no web research. */
export const noResearch = (e: unknown): boolean => !!(e as { data?: { noResearch?: boolean } })?.data?.noResearch;
