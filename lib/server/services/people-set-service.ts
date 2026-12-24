import "server-only";
// Finds the people for one job (lib/people-set.ts ranks them). Discovery
// only, through Exa and Apollo with the server-side keys: nothing is sent,
// and LinkedIn itself is never fetched.

import { exaSearch, type ExaResult } from "../../exa-client";
import { apolloPeopleSearch } from "../../apollo-client";
import type { IntegrationSettings } from "../../integration-settings";
import type { Profile } from "../../profile";
import type { Application } from "../../store";
import { managerTitles, rankPeople, sharedGround, type FoundPerson, type PeopleSet } from "../../people-set";
import { parseApolloPerson, parseExaProfile } from "../../contact-cards";
import { providerFailureReason, providerKey, PROVIDER_LABEL, type Provider } from "./contact-search-service";

type Deps = { exa: typeof exaSearch; apollo: typeof apolloPeopleSearch };

export async function buildPeopleSet(app: Application, profile: Profile, saved: IntegrationSettings, deps: Deps = { exa: exaSearch, apollo: apolloPeopleSearch }, env: Record<string, string | undefined> = process.env): Promise<PeopleSet> {
  const exa = providerKey("exa", saved, env), apollo = providerKey("apollo", saved, env);
  if (!exa.key && !apollo.key) throw new Error(exa.problem ?? apollo.problem ?? "Finding people needs an Exa or Apollo key. Add one in Settings, Integrations.");
  const people: FoundPerson[] = [];
  const failures = new Set<string>();
  const run = async (provider: Provider, f: () => Promise<FoundPerson[]>) => {
    try { people.push(...await f()); }
    catch (e) { failures.add(`${PROVIDER_LABEL[provider]}: ${providerFailureReason(provider, e).reason}.`); }
  };
  const place = app.location?.split(/[,;]/)[0]?.replace(/remote.*/i, "").trim() ?? "";
  const titles = managerTitles(app.role);
  const jobs: Promise<void>[] = [];
  if (exa.key) {
    const g = sharedGround(profile);
    const queries = [
      // Hiring managers first: by title near the job, by title anywhere, and whoever runs the region.
      `${titles.slice(0, 3).join(" or ")} at ${app.company}${place ? `, ${place}` : ""}`,
      `${titles.slice(0, 5).join(" or ")} at ${app.company}`,
      `General manager, country head or regional lead at ${app.company}${place ? `, ${place}` : ""}`,
      `Founder or CEO of ${app.company}`,
      ...(profile.stage === "student" || profile.stage === "early" ? [`University or early careers recruiter at ${app.company}${place ? `, ${place}` : ""}`] : []),
      `${app.role} at ${app.company}${place ? `, ${place}` : ""}`,
      ...g.employers.slice(0, 3).map(e => `works at ${app.company}, previously at ${e}`),
      ...g.schools.slice(0, 2).map(s => `works at ${app.company}, studied at ${s}`),
    ];
    for (const q of queries) jobs.push(run("exa", async () => {
      const found: ExaResult[] = await deps.exa(q, exa.key!, { numResults: 10, category: "people", type: "auto", contents: { text: true } });
      return found.flatMap(r => { const c = parseExaProfile(r, app.company); return c ? [{ ...c, text: r.text?.slice(0, 6_000) }] : []; });
    }));
  }
  if (apollo.key) for (const personTitles of [titles, [app.role]]) jobs.push(run("apollo", async () => {
    const r = await deps.apollo(apollo.key!, { organizationName: app.company, personTitles, perPage: 15 });
    return r.people.flatMap(p => { const c = parseApolloPerson(p, app.company); return c ? [c] : []; });
  }));
  await Promise.all(jobs);
  if (!people.length && failures.size) throw new Error([...failures].join(" "));
  const set = rankPeople(people, { profile, role: app.role, location: app.location });
  return { ...set, notes: [...set.notes, ...failures] };
}
