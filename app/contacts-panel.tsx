"use client";

import { MessageBox } from "./message-box";
import { noteSent } from "../lib/results-client";
import { useState } from "react";
import { Application } from "../lib/store";
import { Profile } from "../lib/profile";
import { addContact, Contact } from "../lib/contacts-store";
import { generateHMOutreach, generateLinkedInDM, generateReferralDM, generateCEOColdEmail, ContactProfile } from "../lib/generate";
import { queueDM, queueOutreach, queueReferralDM, queueCEOEmail, changeWaitingDraft, scheduleFollowUp, waitingDraftSent } from "../lib/notifications";
import { updateApplication } from "../lib/store";
import { briefIsCurrent } from "../lib/outreach-brief";
import { solverDraft } from "../lib/outreach-client";
import { OutreachStudio } from "./outreach-studio";
import { EvaluationPanel } from "./evaluation-panel";
import type { ArtifactEvaluation, EvaluatedKind } from "../lib/evaluation";

type SearchType = "hiring_manager" | "referral_candidate" | "ceo" | "executive";

type ContactCard = {
  name: string;
  title?: string;
  company: string;
  linkedinUrl?: string;
  email?: string;
  location?: string;
  source: "exa" | "apollo" | "you";
  confidence: "high" | "medium" | "low";
  snippet?: string;
  connection?: string;
};

const SEARCH_LABELS: Record<SearchType, string> = {
  hiring_manager: "Hiring manager",
  referral_candidate: "Referral",
  ceo: "CEO",
  executive: "Executive",
};

export function ContactsPanel({ app, profile, onClose, onApp }: { app: Application; profile: Profile; onClose: () => void; /** What changed on the job, for the rest of the page. */ onApp?: (changes: Partial<Application>) => void }) {
  const [searchType, setSearchType] = useState<SearchType>("hiring_manager");
  const [results, setResults] = useState<ContactCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // The independent review of the last draft (shown, never hidden).
  const [lastEvaluation, setLastEvaluation] = useState<ArtifactEvaluation | null>(null);
  const [drafting, setDrafting] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());

  const search = async () => {
    setLoading(true);
    setError("");
    setResults([]);
    try {
      const res = await fetch("/api/contacts/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company: app.company,
          role: searchType,
          jobRole: app.role,
          location: app.location,
          numResults: 10,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Search failed");
      setResults(data.contacts ?? []);
      // A provider that could not run says why (the other one still ran).
      const notes: string[] = data.errors ?? [];
      if (data.contacts?.length === 0) notes.unshift("No matches found. Try a different role type.");
      if (notes.length) setError(notes.join(" · "));
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  };

  const saveAndDraft = async (c: ContactCard, action: "dm" | "referral" | "outreach" | "ceo-email", as: SearchType = searchType, forApp: Application = app): Promise<{ text: string; toCheck: string[] } | null> => {
    const target: ContactProfile = {
      name: c.name,
      title: c.title,
      company: c.company,
      linkedinUrl: c.linkedinUrl,
      location: c.location,
      role: as,
      connection: c.connection,
    };
    const cardKey = c.linkedinUrl ?? c.email ?? c.name;
    setDrafting(`${cardKey}-${action}`);

    try {
    const stored: Contact = await addContact({
      name: c.name,
      title: c.title,
      company: c.company,
      role: as,
      linkedinUrl: c.linkedinUrl,
      email: c.email,
      location: c.location,
      source: c.source === "you" ? "manual" : c.source,
      applicationSlugs: [app.slug],
    });
    setSavedIds(prev => new Set(prev).add(cardKey));

      let content = "";
      let evaluation: ArtifactEvaluation | null = null;
      let toCheck: string[] | undefined;
      // Without research there is still the posting: the message is built on the problem worked out from it.
      const own = !briefIsCurrent(forApp.outreachBrief) ? await solverDraft(forApp, action === "outreach" || action === "ceo-email" ? "email" : "linkedin", { name: c.name, title: c.title }, action === "referral" ? "referral" : action === "ceo-email" ? "founder" : "hiring") : null;
      if (own) { content = own.text; toCheck = own.toCheck; onApp?.({ solver: own.solver }); }
      if (action === "dm") {
        if (!own) ({ content, evaluation, toCheck } = await generateLinkedInDM(profile, forApp, target));
        queueDM(app.slug, app.company, app.role, content, { name: c.name, linkedinUrl: c.linkedinUrl, contactId: stored.id }, toCheck);
      } else if (action === "referral") {
        if (!own) ({ content, evaluation, toCheck } = await generateReferralDM(profile, forApp, target));
        queueReferralDM(app.slug, app.company, app.role, content, { name: c.name, linkedinUrl: c.linkedinUrl, contactId: stored.id }, toCheck);
      } else if (action === "outreach") {
        if (!own) ({ content, evaluation, toCheck } = await generateHMOutreach(profile, forApp, target));
        queueOutreach(app.slug, app.company, app.role, content, { name: c.name, email: c.email, linkedinUrl: c.linkedinUrl, contactId: stored.id }, toCheck);
      } else if (action === "ceo-email") {
        if (!own) ({ content, evaluation, toCheck } = await generateCEOColdEmail(profile, forApp, target));
        queueCEOEmail(app.slug, app.company, app.role, content, { name: c.name, email: c.email, linkedinUrl: c.linkedinUrl, contactId: stored.id }, toCheck);
      }
      setLastEvaluation(evaluation);
      const kind: Record<string, EvaluatedKind> = { dm: "linkedin-dm", referral: "referral-dm", outreach: "outreach-hm", "ceo-email": "ceo-cold-email" };
      if (evaluation && kind[action]) updateApplication(app.id, { evaluations: { ...(app.evaluations ?? {}), [kind[action]]: evaluation } });
      setWritten(w => ({ ...w, [`${cardKey}-${action}`]: { text: content, toCheck: toCheck ?? [] } }));
      return { text: content, toCheck: toCheck ?? [] };
    } catch (e: any) {
      setError(`Draft failed: ${e.message}`);
      return null;
    } finally {
      setDrafting(null);
    }
  };

  const [written, setWritten] = useState<Record<string, { text: string; toCheck: string[] }>>({});
  const draft = (c: ContactCard, key: string, action: "dm" | "referral" | "outreach" | "ceo-email", label: string) => (
    <button className="btn small" onClick={() => saveAndDraft(c, action)} disabled={!!drafting}>{drafting === `${key}-${action}` ? "Writing..." : label}</button>
  );

  return (
    <section className="panel pad on stack">
      <div className="line apart"><h2>Who can open the door at {app.company}?</h2><button className="btn small" onClick={onClose}>Close</button></div>
      <div className="line apart">
        <div className="chips">
          {(Object.keys(SEARCH_LABELS) as SearchType[]).map(t => <button key={t} className="chip" aria-pressed={searchType === t} onClick={() => setSearchType(t)}>{SEARCH_LABELS[t]}</button>)}
        </div>
        <button className="btn main" onClick={search} disabled={loading}>{loading ? "Searching..." : "Search"}</button>
      </div>
      <OutreachStudio app={app} profile={profile} onApp={onApp} onDraft={(c, action, as, forApp) => saveAndDraft(c, action, as, forApp)} />
      {error && <p className="say bad" role="alert">{error}</p>}
      <EvaluationPanel evaluation={lastEvaluation} />
      {results.length > 0 && (
        <>
          <ul className="rows scroll">
            {results.map((c, i) => {
              const key = c.linkedinUrl ?? c.email ?? c.name;
              return (
                <li key={`${key}-${i}`}>
                  <div className="grow stack tight">
                    <div className="line apart start">
                      <div><h3>{c.name}</h3>{c.title && <p>{c.title}</p>}{c.location && <small>{c.location}</small>}</div>
                      <span className="line"><span className={`tag ${c.confidence === "high" ? "is-good" : ""}`}>{c.confidence} confidence</span><span className="tag">{c.source}</span></span>
                    </div>
                    {c.snippet && <p className="fine">{c.snippet}</p>}
                    <div className="line">
                      {c.linkedinUrl && <a href={c.linkedinUrl} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
                      {c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}
                      {savedIds.has(key) && <span className="is-good">Saved</span>}
                    </div>
                    <div className="line">
                      {(searchType === "hiring_manager" || searchType === "executive") && <>{draft(c, key, "outreach", "Draft email")}{draft(c, key, "dm", "Draft DM")}</>}
                      {searchType === "referral_candidate" && draft(c, key, "referral", "Draft referral DM")}
                      {searchType === "ceo" && draft(c, key, "ceo-email", "Draft CEO cold email")}
                    </div>
                    {(["outreach", "dm", "referral", "ceo-email"] as const).map(a => { const k = `${key}-${a}`, w = written[k]; return w && (
                      <MessageBox key={a} kind={({ outreach: "email", dm: "linkedin", referral: "referral", "ceo-email": "ceo" } as const)[a]} draft={w.text} toCheck={w.toCheck} to={c.email} name={c.name} linkedinUrl={c.linkedinUrl} appId={app.id} hasResume={!!app.resumeContent} subjectIdea={a === "ceo-email" ? `An idea for ${app.company}` : `${app.role} at ${app.company}`}
                        onChange={text => { changeWaitingDraft(app.slug, w.text, text); setWritten(x => ({ ...x, [k]: { ...x[k], text } })); }}
                        onSent={final => { waitingDraftSent(app.slug, final, w.text); void noteSent(app.id, ({ outreach: "email", dm: "linkedin", referral: "referral", "ceo-email": "ceo" } as const)[a], c.name, c.title); scheduleFollowUp(app.slug, app.company, app.role, 5, { name: c.name }); }} />); })}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="fine">Each message is also in your inbox, top right.</p>
        </>
      )}
    </section>
  );
}
