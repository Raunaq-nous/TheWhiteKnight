"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { NotificationBell } from "./notifications";
import { NAME } from "../lib/brand";

export type Status = "sourced" | "reviewed" | "applied" | "interview" | "offer" | "rejected";
export const STATUSES: Status[] = ["sourced", "reviewed", "applied", "interview", "offer", "rejected"];

/** Six pieces, one for each place in the app. The pawn is you: the only piece that can become another. */
export type PieceName = "pawn" | "knight" | "bishop" | "rook" | "queen" | "king" | "stone";
const TALL: Record<PieceName, number> = { pawn: 0.7, stone: 0.7, knight: 0.86, rook: 0.84, bishop: 0.92, queen: 0.97, king: 1 };

export function Piece({ name, className = "" }: { name: PieceName; className?: string }) {
  return <img src={`/pieces/${name}.webp`} alt="" className={`piece ${className}`} style={{ "--t": TALL[name] } as React.CSSProperties} draggable={false} />;
}

/** Every stage has one name, one colour and one piece, on every screen. */
export const STAGE: Record<Status, { name: string; paint: string; piece: PieceName; up: string }> = {
  sourced: { name: "Found", paint: "grey", piece: "stone", up: "I have read it" },
  reviewed: { name: "Looked at", paint: "orange", piece: "pawn", up: "I have applied" },
  applied: { name: "Applied", paint: "blue", piece: "knight", up: "They want to talk" },
  interview: { name: "Interview", paint: "red", piece: "rook", up: "They made an offer" },
  offer: { name: "Offer", paint: "yellow", piece: "queen", up: "" },
  rejected: { name: "They said no", paint: "none", piece: "stone", up: "" },
};

export function Dot({ paint, className = "" }: { paint: string; className?: string }) {
  return <i className={`dot d-${paint} ${className}`} aria-hidden="true" />;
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
      <Dot paint={s.paint} />{s.name}
      {days !== undefined && <small>{ageOf(days)}</small>}
    </span>
  );
}

/** A pawn, which is also a person. */
export function Mark() {
  return <svg viewBox="0 0 64 64" aria-hidden="true"><path fill="currentColor" d="M32 3a13 13 0 0 1 9.300 22.100H45a3.500 3.500 0 0 1 0 7H42C43 41 46.500 45 51 48.500 53.500 50.500 55 53 55 56v1.500A3.500 3.500 0 0 1 51.500 61h-39A3.500 3.500 0 0 1 9 57.500V56c0-3 1.500-5.500 4-7.500C17.500 45 21 41 22 32.100H19a3.500 3.500 0 0 1 0-7h3.700A13 13 0 0 1 32 3Z" /></svg>;
}

export function Logo() {
  return <><Mark /><span>{NAME}</span></>;
}

type Page = { href: string; tab: string; head: string; about: string; piece?: PieceName; owner?: boolean };
type Place = { name: string; pages: Page[] };

/** Six places, six pieces. Each page asks one question. */
const PLACES: Place[] = [
  { name: "Today", pages: [{ href: "/", tab: "Today", head: "", about: "" }] },
  { name: "Play", pages: [{ href: "/play/", tab: "Play", head: "Play the long game", about: "Hard moments, before they happen to you. Choose, then see this week and three years on.", piece: "knight" }] },
  {
    name: "Learn", pages: [
      { href: "/learn/", tab: "Your book", head: "Your own book", about: "Written for you, with examples from your own day. It knows what you are about to forget.", piece: "bishop" },
      { href: "/skills/", tab: "What to learn", head: "What should you learn next?", about: "The gaps your saved jobs have in common, hardest first.", piece: "bishop" },
    ],
  },
  {
    name: "Jobs", pages: [
      { href: "/jobs/", tab: "The board", head: "", about: "" },
      { href: "/applications/", tab: "As a list", head: "Every job, best fit first", about: "All the jobs you have saved, in one list.", piece: "rook" },
      { href: "/ingest/", tab: "Add one job", head: "Seen a job? Bring it in", about: "Give it the link, the text or a photo. It tells you how well you fit, and why.", piece: "rook" },
      { href: "/batch/", tab: "Search for many", head: "What is new today?", about: "It reads the job sites, or a list you paste, and scores every job for you.", piece: "rook" },
      { href: "/companies/", tab: "Companies", head: "Where would you like to work?", about: "The search reads the careers pages of these companies.", piece: "rook" },
    ],
  },
  {
    name: "People", pages: [
      { href: "/contacts/", tab: "People", head: "Who is on your side?", about: "People at the places you want to be. One introduction can beat fifty forms.", piece: "queen" },
    ],
  },
  {
    name: "You", pages: [
      { href: "/profile/", tab: "What you have done", head: "What have you done?", about: "Every page and letter is written from these facts, and only these.", piece: "king" },
      { href: "/wins/", tab: "Your wins", head: "What went well?", about: "Write it down while you remember the number. Your next review, raise and resume are made of these.", piece: "king" },
      { href: "/persona/", tab: "What it knows", head: "What does it know about you?", about: "The files your drafts are based on, and old versions of your resume.", piece: "king", owner: true },
      { href: "/config/", tab: "What you want", head: "What is it looking for?", about: "Kinds of job, job sites and who you are.", piece: "king" },
      { href: "/settings/", tab: "Settings", head: "What does it run on?", about: "The model, the connected services and your invites.", piece: "king" },
    ],
  },
];

const bare = (path: string) => (path === "/" ? "/" : path.replace(/\/$/, ""));
const HOME_OF: Record<string, string> = { "/application": "/jobs", "/profile/edit": "/profile" };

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

  const place = PLACES.find(p => p.pages.some(x => bare(x.href) === at));
  const here = PLACES.flatMap(p => p.pages).find(x => bare(x.href) === path);

  return (
    <>
      <header className="bar">
        <Link href="/" className="brand" aria-label={`${NAME}, today`}><Logo /></Link>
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
        <Link href="/ingest/" className="btn key">Add a job</Link>
      </header>
      {here && !here.head && place && place.pages.length > 1 && (
        <div className="tabsrow"><nav className="sub" aria-label={place.name}>{place.pages.map(x => <Link key={x.href} href={x.href} aria-current={x === here ? "page" : undefined}>{x.tab}</Link>)}</nav></div>
      )}
      {here?.head && place && (
        <div className="head">
          <div className={`head-in${here.piece ? " has-img" : ""}`}>
            <h1>{here.head}</h1>
            <p>{here.about}</p>
            {place.pages.length > 1 && (
              <nav className="sub" aria-label={place.name}>
                {place.pages.filter(x => !x.owner || owner).map(x => <Link key={x.href} href={x.href} aria-current={x === here ? "page" : undefined}>{x.tab}</Link>)}
              </nav>
            )}
          </div>
          {here.piece && <Piece name={here.piece} className="head-img" />}
        </div>
      )}
    </>
  );
}

export function Footer() {
  return (
    <footer className="foot fine">
      <p className="word" aria-hidden="true">{NAME.toLowerCase()}</p>
      Version 0.4.0. Your jobs, book and profile stay in this browser.
    </footer>
  );
}
