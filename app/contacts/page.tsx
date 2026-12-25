"use client";

import { useState, useEffect } from "react";
import { Header, Footer, Thing, Say } from "../components";
import { Contact, ContactRole, getContacts, addContact, deleteContact, searchContacts } from "../../lib/contacts-store";

const ROLE_LABELS: Record<ContactRole, string> = {
  hiring_manager: "Hiring manager",
  referral_candidate: "Referral",
  ceo: "CEO",
  executive: "Executive",
  recruiter: "Recruiter",
  other: "Other",
};

export default function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Partial<Contact>>({ role: "hiring_manager", source: "manual", company: "", name: "" });

  const refresh = () => setContacts(getContacts());

  useEffect(() => {
    refresh();
    window.addEventListener("careeros-contacts-change", refresh);
    return () => window.removeEventListener("careeros-contacts-change", refresh);
  }, []);

  const filtered = query ? searchContacts(query) : contacts;

  const handleAdd = () => {
    if (!draft.name || !draft.company) return;
    addContact({
      name: draft.name,
      title: draft.title,
      company: draft.company,
      role: (draft.role ?? "hiring_manager") as ContactRole,
      linkedinUrl: draft.linkedinUrl,
      email: draft.email,
      location: draft.location,
      source: "manual",
      notes: draft.notes,
    });
    setDraft({ role: "hiring_manager", source: "manual", company: "", name: "" });
    setAdding(false);
    refresh();
  };

  const field = (key: "name" | "company" | "title" | "linkedinUrl" | "email" | "location" | "notes", label: string) => (
    <label className="field"><span>{label}</span><input value={draft[key] ?? ""} onChange={e => setDraft({ ...draft, [key]: e.target.value })} /></label>
  );

  return (
    <>
      <Header />
      <main className="page stack">
        <div className="line">
          <input className="grow" type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search people" placeholder="Search by name, company, title, email or tag" />
          <button className="btn main" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "Add a person"}</button>
        </div>

        {adding && (
          <section className="panel pad on stack">
            <h2>Who is it?</h2>
            <div className="two">
              {field("name", "Full name")}{field("company", "Company")}{field("title", "Title")}
              <label className="field"><span>They are a</span>
                <select value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value as ContactRole })}>
                  <option value="hiring_manager">Hiring manager</option>
                  <option value="referral_candidate">Referral candidate</option>
                  <option value="ceo">CEO</option>
                  <option value="executive">Executive</option>
                  <option value="recruiter">Recruiter</option>
                  <option value="other">Other</option>
                </select>
              </label>
              {field("linkedinUrl", "LinkedIn link")}{field("email", "Email")}{field("location", "Location")}{field("notes", "Notes")}
            </div>
            <p><button className="btn main" onClick={handleAdd} disabled={!draft.name || !draft.company}>Save this person</button></p>
          </section>
        )}

        {filtered.length === 0 ? (
          <div className="wallpaper empty">
            <Thing name="rope" />
            <div>{contacts.length === 0 ? <><h3><Say climb="Nobody on your rope yet" chess="Nobody here yet" /></h3><p>Add a person, or open a job and press &quot;Find contacts&quot;. It looks for the hiring manager, people who could refer you, and who runs it.</p></> : <h3>No matches</h3>}</div>
          </div>
        ) : (
          <div className="cards">
            {filtered.map(c => (
              <article key={c.id} className="panel stack tight">
                <div><h3>{c.name}</h3>{c.title && <p>{c.title}</p>}<p>{c.company}{c.location ? `, ${c.location}` : ""}</p></div>
                <p><span className="tag">{ROLE_LABELS[c.role]}</span></p>
                {c.notes && <p>{c.notes}</p>}
                <div className="line">
                  {c.linkedinUrl && <a href={c.linkedinUrl} target="_blank" rel="noopener noreferrer" className="btn small">LinkedIn</a>}
                  {c.email && <a href={`mailto:${c.email}`} className="btn small" style={{ wordBreak: "break-all" }}>{c.email}</a>}
                </div>
                <div className="line apart">
                  <small>Added from {c.source}{c.lastContactedAt ? `, contacted ${c.lastContactedAt.split("T")[0]}` : ""}</small>
                  <button className="btn small plain" onClick={() => { if (confirm(`Delete ${c.name}?`)) { deleteContact(c.id); refresh(); } }} aria-label={`Delete ${c.name}`}>Delete</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
