"use client";

import { useState } from "react";
import type { Application } from "../lib/store";
import { getContactsByCompany } from "../lib/contacts-store";
import { withPerson, type AddAs, type PeopleSet } from "../lib/people-set";
import { validAddress } from "../lib/mail-message";

const ROLES: [AddAs, string][] = [["hiring", "They run the team"], ["referral", "They could refer me"], ["founder", "They lead the company"]];

/** Someone the person found themselves: a name is enough, the rest helps. Works without any search. */
export function AddPerson({ app, onAdd }: { app: Application; onAdd: (set: PeopleSet) => void }) {
  const [name, setName] = useState(""), [title, setTitle] = useState(""), [email, setEmail] = useState(""), [link, setLink] = useState(""), [as, setAs] = useState<AddAs>("hiring");
  const badMail = !!email.trim() && !validAddress(email.trim()), badLink = !!link.trim() && !/^https?:\/\/\S+\.\S+/.test(link.trim());
  const known = getContactsByCompany(app.company).filter(c => c.name && c.company).slice(0, 6);
  const add = (p: { name: string; title?: string; email?: string; linkedinUrl?: string }, role = as) => { onAdd(withPerson(app.peopleSet ?? null, { ...p, company: app.company }, role)); setName(""); setTitle(""); setEmail(""); setLink(""); };
  const search = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${app.company} ${app.role.split(/[,(]/)[0]} manager`)}`;
  return (
    <div className="well stack tight add-person">
      <h4>Someone you found yourself</h4>
      <p className="fine">Look at <a href={search} target="_blank" rel="noopener noreferrer">who works at {app.company} on LinkedIn</a>, then put them here.</p>
      {known.length > 0 && <div className="line"><span>From your contacts:</span>{known.map(c => <button key={c.id} type="button" className="chip" onClick={() => add({ name: c.name, title: c.title, email: c.email, linkedinUrl: c.linkedinUrl }, c.role === "referral_candidate" ? "referral" : c.role === "ceo" ? "founder" : "hiring")}>{c.name}</button>)}</div>}
      <div className="two"><label className="field"><span>Name</span><input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoComplete="off" /></label><label className="field"><span>What they do <small>If you know</small></span><input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} autoComplete="off" /></label></div>
      <div className="two"><label className="field"><span>Email <small>If you know</small></span><input type="email" value={email} onChange={e => setEmail(e.target.value)} aria-invalid={badMail} autoCapitalize="none" autoComplete="off" /></label><label className="field"><span>LinkedIn page <small>If you know</small></span><input type="url" value={link} onChange={e => setLink(e.target.value)} aria-invalid={badLink} placeholder="https://" autoCapitalize="none" autoComplete="off" /></label></div>
      <div className="chips" role="group" aria-label="Who they are to you">{ROLES.map(([id, l]) => <button key={id} type="button" className="chip" aria-pressed={as === id} onClick={() => setAs(id)}>{l}</button>)}</div>
      <p><button type="button" className="btn small main" disabled={!name.trim() || badMail || badLink} onClick={() => add({ name: name.trim(), title: title.trim() || undefined, email: email.trim() || undefined, linkedinUrl: link.trim() || undefined })}>Add them</button></p>
    </div>
  );
}
