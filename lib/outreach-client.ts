// Client calls for the outreach brief and the people set.
import { getModelSettings } from "./model-settings";
import type { OutreachBrief } from "./outreach-brief";
import type { PeopleSet } from "./people-set";
import type { Application } from "./store";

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
