"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { NotificationBell } from "./notifications";

export function ThemeToggle() {
  const toggle = () => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("careeros-theme", next); } catch {}
  };

  return (
    <button onClick={toggle} className="round" aria-label="Switch between light and dark" title="Light or dark">
      <svg viewBox="0 0 20 20" width="18" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M10 2.5a7.5 7.5 0 010 15z" fill="currentColor" /></svg>
    </button>
  );
}

export function ScoreBar({ score }: { score: number }) {
  return (
    <span className="score" role="img" aria-label={`Fit ${score.toFixed(1)} out of 10`}>
      <span className="score-bar"><i style={{ width: `${Math.max(0, Math.min(10, score)) * 10}%` }} /></span>
      <span className="score-value">{score.toFixed(1)}</span>
    </span>
  );
}

export function StatusPill({ status, days }: { status: string; days: number }) {
  const age = days < 1 ? "new" : days < 7 ? `${days} d` : days < 30 ? `${Math.floor(days / 7)} wk` : `${Math.floor(days / 30)} mo`;
  return <span className={`pill pill-${status}`}>{status}, {age}</span>;
}

export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 26 26" width="32" aria-hidden="true"><circle cx="13" cy="13" r="13" fill="#8cc5dd" /><ellipse cx="8.5" cy="18" rx="5" ry="3" fill="#f4f7f7" /><ellipse cx="17" cy="10.5" rx="5.8" ry="3.5" fill="#f0772b" /></svg>
      CareerOS
    </span>
  );
}

type NavLink = { href: string; label: string; head: string; about: string };
const GROUPS: { question: string; links: NavLink[] }[] = [
  {
    question: "Where am I?", links: [
      { href: "/", label: "Pipeline", head: "", about: "" },
      { href: "/applications/", label: "Applications", head: "Every job, best fit first", about: "All the jobs you have saved, in one list." },
    ],
  },
  {
    question: "What is out there?", links: [
      { href: "/ingest/", label: "Add a job", head: "Seen a job? Bring it in", about: "Paste it, fetch it or photograph it, and see how close you are." },
      { href: "/batch/", label: "Batch", head: "What is new today?", about: "Read the job sites, or a list you paste, and score many at once." },
      { href: "/companies/", label: "Companies", head: "Where would you like to work?", about: "The companies the scan reads." },
      { href: "/contacts/", label: "Contacts", head: "Who do you know there?", about: "People at the places you are applying to." },
    ],
  },
  {
    question: "Who am I?", links: [
      { href: "/profile/", label: "Profile", head: "What have you done?", about: "The facts every page and letter is written from." },
      { href: "/skills/", label: "Skill Builder", head: "What should you learn next?", about: "The gaps your saved jobs have in common." },
      { href: "/persona/", label: "Persona", head: "What does it know about you?", about: "The files your drafts are based on, and old versions of your page." },
    ],
  },
  {
    question: "How is it set up?", links: [
      { href: "/config/", label: "Config", head: "What is it looking for?", about: "Kinds of job, job sites and who you are." },
      { href: "/settings/", label: "Settings", head: "What does it run on?", about: "The model, the connected services and your invite codes." },
    ],
  },
];

const bare = (path: string) => (path === "/" ? "/" : path.replace(/\/$/, ""));

export function Header() {
  const path = bare(usePathname() ?? "/");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me").then(r => r.json()).then(d => {
      if (d.user?.email) setUserEmail(d.user.email);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  };

  const isHere = (href: string) => bare(href) === path || (path === "/application" && href === "/applications/") || (path === "/profile/edit" && href === "/profile/");
  const here = GROUPS.flatMap(g => g.links).find(l => bare(l.href) === path);

  return (
    <>
      <header className="rail">
        <div className="rail-top">
          <Link href="/" className="home" onClick={() => setOpen(false)}><Logo /></Link>
          <div className="rail-tools">
            <ThemeToggle />
            <NotificationBell />
            <button className="btn menu-btn" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls="menu">{open ? "Close" : "Menu"}</button>
          </div>
        </div>
        <nav id="menu" aria-label="Main" className={open ? "open" : ""}>
          <ol>
            {GROUPS.map((group, i) => (
              <li key={group.question}>
                <p><i>{i + 1}</i>{group.question}</p>
                <ul>
                  {group.links.map(l => (
                    <li key={l.href}><Link href={l.href} aria-current={isHere(l.href) ? "page" : undefined} onClick={() => setOpen(false)}>{l.label}</Link></li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
          {userEmail && (
            <div className="who">
              <span>{userEmail.split("@")[0]}</span>
              <button onClick={handleLogout} className="btn">Sign out</button>
            </div>
          )}
        </nav>
      </header>
      {here?.head && (
        <div className="container page-head">
          <h1>{here.head}</h1>
          <p><b>{here.label}</b> {here.about}</p>
        </div>
      )}
    </>
  );
}

export function Footer() {
  return (
    <footer className="site-foot">
      <span className="label">CareerOS v0.1.0, serverless edition</span>
    </footer>
  );
}
