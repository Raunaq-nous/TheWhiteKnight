"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Header, Footer } from "../components";
import { getProfile, saveProfile, getSeedProfile, Profile } from "../../lib/profile";
import { ProfileEnrichBox } from "../profile-enrich-box";
import { ProfileHealthPanel } from "../profile-health-panel";
import { ProfileInterviewBox } from "../profile-interview-box";
import { PortfolioSyncBox } from "../portfolio-sync-box";

function ContactLink({ href, label }: { href: string; label: string }) {
  return <a href={href.startsWith("http") ? href : `https://${href}`} target="_blank" rel="noopener noreferrer">{label}</a>;
}

/** One part of the profile, with a link to the place where you change it. */
function Part({ title, tab, children }: { title: string; tab: string; children: React.ReactNode }) {
  return (
    <section className="panel pad stack">
      <div className="line apart"><h2>{title}</h2><Link href={`/profile/edit/?tab=${tab}`} className="btn small" aria-label={`Edit ${title}`}>Edit</Link></div>
      {children}
    </section>
  );
}

const lines = (text?: string) => (text ?? "").split("\n").map(l => l.trim()).filter(Boolean);

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let p = getProfile();
    if (!p) {
      // First launch: load seed profile
      p = getSeedProfile();
      saveProfile(p);
    }
    setProfile(p);
    setLoading(false);

    const handler = () => setProfile(getProfile());
    window.addEventListener("careeros-profile-change", handler);
    return () => window.removeEventListener("careeros-profile-change", handler);
  }, []);

  if (loading) return <><Header /><main className="page">Loading...</main><Footer /></>;

  if (!profile) return null;

  return (
    <>
      <Header />
      <main className="page stack">
        <section className="panel pad on">
          <div className="line apart start turn">
            <div className="stack tight">
              <h2 style={{ fontSize: 46 }}>{profile.name}</h2>
              <p style={{ fontSize: 19, maxWidth: "40em" }}>{profile.headline}</p>
              <p>{[profile.email, profile.phone, profile.location].filter(Boolean).join(", ")}{profile.locationsOpenTo && <><br />Open to: {profile.locationsOpenTo}</>}</p>
              <p className="line" style={{ gap: 18 }}>
                {profile.linkedin && <ContactLink href={profile.linkedin} label="LinkedIn" />}
                {profile.github && <ContactLink href={profile.github} label="GitHub" />}
                {profile.portfolio && <ContactLink href={profile.portfolio} label="Portfolio" />}
              </p>
            </div>
            <div className="stack tight" style={{ justifyItems: "end", flexShrink: 0 }}><Link href="/profile/edit/" className="btn main">Edit profile</Link><small>Updated {profile.updatedAt?.split("T")[0]}</small></div>
          </div>
        </section>

        {!profile.stage && <ProfileHealthPanel />}
        <ProfileEnrichBox />
        {!profile.stage && <PortfolioSyncBox />}
        <ProfileInterviewBox />

        <div className="cols">
          <div className="stack">
            <Part title="Experience" tab="Experience">
              <ol className="rows">
                {profile.experience.map(exp => (
                  <li key={exp.id}>
                    <div className="grow stack tight">
                      <div className="line apart start"><div><h3>{exp.company}</h3><p>{exp.role}</p></div><div style={{ textAlign: "right" }}>{exp.current && <span className="tag is-good">Current</span>}<br /><small>{exp.tenure}<br />{exp.location}</small></div></div>
                      {exp.bullets && <ul className="dots">{lines(exp.bullets).map((b, i) => <li key={i}>{b}</li>)}</ul>}
                    </div>
                  </li>
                ))}
              </ol>
            </Part>
            <Part title={`Things you built (${profile.projects.length})`} tab="Projects">
              <div className="two">
                {profile.projects.map(proj => (
                  <article key={proj.id} className="well stack tight">
                    <h3>{proj.name}</h3><p>{proj.description}</p><small>{proj.stack}</small>
                    {proj.repoUrl && <p><ContactLink href={proj.repoUrl} label="View repo" /></p>}
                  </article>
                ))}
              </div>
            </Part>
          </div>
          <div className="stack">
            <Part title="Skills" tab="Skills">
              {Object.entries(profile.skills).map(([category, skills]) => (
                <div key={category} className="stack tight"><h4>{category}</h4><div className="tags">{skills.split(",").map(s => s.trim()).filter(Boolean).map(skill => <span key={skill} className="tag">{skill}</span>)}</div></div>
              ))}
            </Part>
            <Part title="Education" tab="Education">
              {profile.education.map(edu => (
                <div key={edu.id} className="stack tight">
                  <div><h3>{edu.institution}</h3><p>{edu.degree}, {edu.field}</p><small>{edu.years}{edu.gpa && `, GPA: ${edu.gpa}`}</small></div>
                  {edu.achievements && <ul className="dots">{lines(edu.achievements).map((a, i) => <li key={i}>{a}</li>)}</ul>}
                </div>
              ))}
            </Part>
            <Part title={`Publications (${profile.publications.length})`} tab="Publications">
              <ul className="rows">{profile.publications.map(pub => <li key={pub.id}><p>{pub.title}<br /><small>{pub.publication}, {pub.year}</small></p></li>)}</ul>
            </Part>
            <Part title={`Certifications (${profile.certifications.length})`} tab="Certifications">
              <ul className="rows">{profile.certifications.map(cert => <li key={cert.id}><p className="grow">{cert.name}{cert.issuer && <><br /><small>{cert.issuer}</small></>}</p>{cert.date && <small>{cert.date}</small>}</li>)}</ul>
            </Part>
            {profile.voiceNotes && <Part title="How you sound" tab="Voice"><pre className="scroll" style={{ maxHeight: 460 }} tabIndex={0}>{profile.voiceNotes}</pre></Part>}
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
