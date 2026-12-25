"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { NotificationBell } from "./notifications";

export type Status = "sourced" | "reviewed" | "applied" | "interview" | "offer" | "rejected";
export const STATUSES: Status[] = ["sourced", "reviewed", "applied", "interview", "offer", "rejected"];

/** Every stage has one colour and one name, on every screen. Higher on the wall is nearer to an offer. */
export const STAGE: Record<Status, { name: string; paint: string; up: string }> = {
  sourced: { name: "Found", paint: "chalk", up: "I have read it" },
  reviewed: { name: "Looked at", paint: "yellow", up: "I have applied" },
  applied: { name: "Applied", paint: "blue", up: "They want to talk" },
  interview: { name: "Interview", paint: "pink", up: "They made an offer" },
  offer: { name: "Offer", paint: "mint", up: "" },
  rejected: { name: "They said no", paint: "stone", up: "" },
};

/** The same thing always gets the same shape of hold. */
export function shapeOf(id: string) {
  let n = 7;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return (n % 8) + 1;
}

export function Hold({ paint, shape, w = 24, h, className = "" }: { paint: string; shape: number; w?: number; h?: number; className?: string }) {
  return <img src={`/wall/${paint}-${shape}.webp`} alt="" width={w} height={h ?? w} className={`hold ${className}`} draggable={false} />;
}

export function Thing({ name, className }: { name: string; className?: string }) {
  return <img src={`/wall/${name}.webp`} alt="" className={className} draggable={false} />;
}

export function ThemeToggle() {
  const toggle = () => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("careeros-theme", next); } catch {}
  };

  return (
    <button onClick={toggle} className="round" aria-label="Switch between day and night" title="Day or night">
      <svg viewBox="0 0 20 20" width="20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M10 2.5a7.5 7.5 0 010 15z" fill="currentColor" /></svg>
    </button>
  );
}

export function ScoreBar({ score }: { score: number }) {
  return (
    <span className="fit" role="img" aria-label={`Fit ${score.toFixed(1)} out of 10`}>
      <b>{score.toFixed(1)}</b>
      <i style={{ "--w": `${Math.max(0, Math.min(10, score)) * 10}%` } as React.CSSProperties} />
    </span>
  );
}

export function ageOf(days: number) {
  if (days < 1) return "new";
  if (days < 7) return `${days} ${days === 1 ? "day" : "days"}`;
  return days < 30 ? `${Math.floor(days / 7)} wk` : `${Math.floor(days / 30)} mo`;
}

export function StatusPill({ status, days }: { status: string; days?: number }) {
  const s = STAGE[status as Status] ?? STAGE.sourced;
  return (
    <span className={`stage st-${status}`}>
      <Hold paint={s.paint} shape={1} w={22} />{s.name}
      {days !== undefined && <small>{ageOf(days)}</small>}
    </span>
  );
}

export function Logo() {
  return (
    <>
      <svg viewBox="78 56 360 384" aria-hidden="true">
        <path d="M98 361C108 345 131 338 149 347C166 355 181 374 177 392C174 412 151 427 131 425C110 424 91 409 91 391C90 380 92 370 98 361Z" fill="#FFC42E" />
        <path d="M178 240C191 224 215 215 235 221C256 227 280 246 286 268C294 294 277 319 252 331C230 342 203 337 183 322C162 306 158 284 165 264C168 254 172 247 178 240Z" fill="#FF5C9A" />
        <path d="M276 98C296 76 327 62 353 71C383 80 414 110 424 139C435 170 415 199 389 216C363 234 330 240 302 227C275 215 253 194 254 165C254 140 260 116 276 98Z" fill="#35C98B" />
        <g fill="#23123D"><circle cx="134" cy="383" r="8" /><circle cx="226" cy="279" r="10" /><circle cx="340" cy="153" r="12" /></g>
      </svg>
      <span>Career Operating System</span>
    </>
  );
}

type Page = { href: string; tab: string; head: string; about: string; thing?: string; /** Shown to the owner only, or to invited people only. */ who?: "owner" | "invited" };
type Place = { name: string; pages: Page[] };

/** Four places. Each page asks one question and shows one object. */
const PLACES: Place[] = [
  {
    name: "The wall", pages: [
      { href: "/", tab: "The wall", head: "", about: "" },
      { href: "/today/", tab: "Today", head: "What is worth climbing today?", about: "The few best jobs from this morning's search, with a resume and messages ready for you to check.", thing: "lamp" },
      { href: "/applications/", tab: "As a list", head: "Every job, best fit first", about: "All the jobs you have saved, in one list.", thing: "climber" },
      { href: "/approvals/", tab: "To approve", head: "What needs your yes?", about: "Nothing goes out until you approve it here.", thing: "rope" },
      { href: "/analytics/", tab: "How it is going", head: "What is working?", about: "Which jobs, resumes and messages lead to a conversation.", thing: "glasses" },
    ],
  },
  {
    name: "Find jobs", pages: [
      { href: "/ingest/", tab: "Add one job", head: "Seen a job? Bring it in", about: "Give it the link, the text or a photo. It tells you how well you fit, and why.", thing: "shoes" },
      { href: "/batch/", tab: "Search for many", head: "What is new today?", about: "It reads the companies' own job boards for the work you want, and scores the ones you choose.", thing: "lamp" },
      { href: "/grow/", tab: "Opportunities", head: "What would make you stronger?", about: "Competitions, open source, research, fellowships and paid projects that suit you, with help to start.", thing: "chalkbag" },
      { href: "/companies/", tab: "Companies", head: "Where would you like to work?", about: "The search reads the careers pages of these companies.", thing: "glasses" },
    ],
  },
  {
    name: "People", pages: [
      { href: "/contacts/", tab: "People", head: "Who can hold the rope?", about: "People at the places you are applying to. One introduction can beat fifty forms.", thing: "rope" },
      { href: "/invite/", tab: "Invite someone", head: "Who else is looking?", about: "Give a friend their own account here. They get their own plan, jobs and drafts, and neither of you sees the other's.", thing: "shoes", who: "owner" },
    ],
  },
  {
    name: "You", pages: [
      { href: "/profile/", tab: "What you have done", head: "What have you done?", about: "Every page and letter is written from these facts, and only these.", thing: "chalkbag" },
      { href: "/answers/", tab: "Answers", head: "What do forms keep asking?", about: "Type it once. It goes on every application you approve, and nothing here is ever guessed.", thing: "chalkbag" },
      { href: "/portfolio/", tab: "Your work", head: "What can you show them?", about: "Your projects, from your website, GitHub or a PDF. Messages link to these.", thing: "chalkbag" },
      { href: "/start/", tab: "Your plan", head: "", about: "", who: "invited" },
      { href: "/skills/", tab: "What to learn", head: "What should you learn next?", about: "The gaps your saved jobs have in common, hardest first.", thing: "brush" },
      { href: "/playbook/", tab: "Your rules", head: "How should it write for you?", about: "Rules it learned from your edits. None is used until you accept it.", thing: "brush" },
      { href: "/persona/", tab: "What it knows", head: "What does it know about you?", about: "The files your drafts are based on, and old versions of your resume.", thing: "chalkbag", who: "owner" },
      { href: "/config/", tab: "What you want", head: "What is it looking for?", about: "Kinds of job, job sites and who you are.", thing: "glasses" },
      { href: "/settings/", tab: "Settings", head: "What does it run on?", about: "Your data, the connected services and how the search runs.", thing: "drill" },
    ],
  },
];

const bare = (path: string) => (path === "/" ? "/" : path.replace(/\/$/, ""));
const HOME_OF: Record<string, string> = { "/application": "/", "/profile/edit": "/profile" };

export function Header() {
  const path = bare(usePathname() ?? "/");
  const at = HOME_OF[path] ?? path;
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [owner, setOwner] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me").then(r => r.json()).then(d => {
      if (d.user?.email) setUserEmail(d.user.email);
      setOwner(!!d.user?.isAdmin);
    }).catch(() => {});
  }, []);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  };

  const mine = (x: Page) => !x.who || (x.who === "owner") === owner;
  const place = PLACES.find(p => p.pages.some(x => bare(x.href) === at));
  const here = PLACES.flatMap(p => p.pages).find(x => bare(x.href) === path);

  return (
    <>
      <header className="bar">
        <Link href="/" className="brand" aria-label="Career Operating System, the wall"><Logo /></Link>
        <nav className="places" aria-label="Main">
          {PLACES.map(p => <Link key={p.name} href={p.pages[0].href} aria-current={p === place ? "page" : undefined}>{p.name}</Link>)}
        </nav>
        <ThemeToggle />
        <NotificationBell />
        {userEmail && (
          <button onClick={handleLogout} className="round" aria-label={`Sign out ${userEmail}`} title={`Sign out ${userEmail}`}>
            <svg viewBox="0 0 20 20" width="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3H4.5v14H8M12 6.5 15.5 10 12 13.5M15 10H8" /></svg>
          </button>
        )}
        <Link href="/ingest/" className="btn main">Add a job</Link>
      </header>
      {here?.head && place && (
        <div className="head">
          <div className={`head-in${here.thing ? " has-img" : ""}`}>
            <h1>{here.head}</h1>
            <p>{here.about}</p>
            {place.pages.length > 1 && (
              <nav className="sub" aria-label={place.name}>
                {place.pages.filter(mine).map(x => <Link key={x.href} href={x.href} aria-current={x === here ? "page" : undefined}>{x.tab}</Link>)}
              </nav>
            )}
          </div>
          {here.thing && <Thing name={here.thing} className="head-img" />}
        </div>
      )}
    </>
  );
}

export function Footer() {
  return (
    <footer className="foot fine">
      Career Operating System. Nothing is sent or submitted until you say so.
    </footer>
  );
}
