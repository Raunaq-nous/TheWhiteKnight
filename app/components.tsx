"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { NotificationBell } from "./notifications";
import { FULL, NAME } from "../lib/brand";
import { LOOKS } from "../lib/look";
import { setLook, useLook } from "./use-look";

export type Status = "sourced" | "reviewed" | "applied" | "interview" | "offer" | "rejected";
export const STATUSES: Status[] = ["sourced", "reviewed", "applied", "interview", "offer", "rejected"];

/** The chess look: six pieces, each in its own material. The pawn is you, the only piece that can become another. */
export type PieceName = "pawn" | "knight" | "bishop" | "rook" | "queen" | "king" | "stone";
const TALL: Record<PieceName, number> = { pawn: 0.7, stone: 0.7, knight: 0.86, rook: 0.84, bishop: 0.92, queen: 0.97, king: 1 };

export function Piece({ name, className = "" }: { name: PieceName; className?: string }) {
  return <img src={`/pieces/${name}.webp`} alt="" className={`piece ${className}`} style={{ "--t": TALL[name] } as React.CSSProperties} draggable={false} />;
}

/** Every stage has one colour and one name, on every screen and in both looks. */
export const STAGE: Record<Status, { name: string; paint: string; piece: PieceName; up: string }> = {
  sourced: { name: "Found", paint: "chalk", piece: "stone", up: "I have read it" },
  reviewed: { name: "Looked at", paint: "yellow", piece: "pawn", up: "I have applied" },
  applied: { name: "Applied", paint: "blue", piece: "knight", up: "They want to talk" },
  interview: { name: "Interview", paint: "pink", piece: "rook", up: "They made an offer" },
  offer: { name: "Offer", paint: "mint", piece: "queen", up: "" },
  rejected: { name: "They said no", paint: "stone", piece: "stone", up: "" },
};

/** A phrase that differs between the two looks. */
export function Say({ climb, chess }: { climb: React.ReactNode; chess: React.ReactNode }) {
  return <>{useLook() === "chess" ? chess : climb}</>;
}

/** The same thing always gets the same shape of hold. */
export function shapeOf(id: string) {
  let n = 7;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return (n % 8) + 1;
}

/** A hold on the wall. In the chess look it is a dot of the same colour, or a piece when one is named. */
const DOT: Record<string, string> = { chalk: "grey", pink: "red", mint: "green", stone: "none" };
export function Hold({ paint, shape, w = 24, h, className = "", piece }: { paint: string; shape: number; w?: number; h?: number; className?: string; piece?: PieceName }) {
  if (useLook() === "chess") return piece ? <Piece name={piece} className={className} /> : <i className={`dot d-${DOT[paint] ?? paint} ${className}`} aria-hidden="true" />;
  return <img src={`/wall/${paint}-${shape}.webp`} alt="" width={w} height={h ?? w} className={`hold ${className}`} draggable={false} />;
}

/** The object on a page: climbing gear, or the piece that stands for it. */
const AS_PIECE: Record<string, PieceName> = { sign: "knight", guide: "bishop", brush: "bishop", climber: "rook", shoes: "rook", lamp: "rook", glasses: "rook", rope: "queen", chalkbag: "king", clip: "king", drill: "king", mat: "stone" };
export function Thing({ name, className = "" }: { name: string; className?: string }) {
  if (useLook() === "chess") return <Piece name={AS_PIECE[name] ?? "pawn"} className={name === "mat" ? "down" : className} />;
  return <img src={`/wall/${name}.webp`} alt="" className={className} draggable={false} />;
}

/** The picture beside a form. */
export function DoorArt() {
  return useLook() === "chess" ? <div className="door-art"><Piece name="pawn" /></div> : <div className="door-art" role="img" aria-label="A person sits on a mat and looks up at a climbing wall" />;
}

export function LookPicker() {
  const look = useLook();
  return (
    <div className="looks" role="group" aria-label="Choose a look">
      {LOOKS.map(l => (
        <button key={l.id} type="button" aria-pressed={look === l.id} onClick={() => setLook(l.id)}>
          <i>{l.id === "climb" ? <><img src="/wall/yellow-5.webp" alt="" /><img src="/wall/climber.webp" alt="" /><img src="/wall/blue-3.webp" alt="" /></> : <><img src="/pieces/knight.webp" alt="" /><img src="/pieces/pawn.webp" alt="" /><img src="/pieces/queen.webp" alt="" /></>}</i>
          <b>{l.name}</b><small>{l.about}</small>
        </button>
      ))}
    </div>
  );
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

/** A carabiner, the clip that keeps a climber safe on the rope. It is also the C of COS. The gate is always orange. */
export function Mark() {
  return <svg viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(20 32 32)" fill="none" strokeLinecap="round"><path d="M44.500 22V21A14 14 0 0 0 30.500 7H29A13.500 13.500 0 0 0 15.500 20.500V42A15 15 0 0 0 30.500 57 14 14 0 0 0 44.500 43" stroke="currentColor" strokeWidth="10.500"/><path d="M44.500 25 35.500 37.500" stroke="var(--signal)" strokeWidth="7.500"/></g></svg>;
}

export function Logo() {
  return <><Mark /><span>{NAME}</span></>;
}

type Page = { href: string; tab: string; head: string; chess?: string; about: string; thing?: string; /** Shown to the owner only, or to invited people only. */ who?: "owner" | "invited" };
type Place = { name: string; pages: Page[] };

/** Six places. Each page asks one question and shows one object. */
const PLACES: Place[] = [
  { name: "Today", pages: [{ href: "/", tab: "Today", head: "", about: "" }] },
  { name: "Play", pages: [{ href: "/play/", tab: "Play", head: "Play the long game", about: "Hard moments, before they happen to you. Choose, then see this week and three years on.", thing: "sign" }] },
  {
    name: "Learn", pages: [
      { href: "/learn/", tab: "Your book", head: "Your own guidebook", chess: "Your own book", about: "Written for you, with examples from your own day. It knows what you are about to forget.", thing: "guide" },
      { href: "/grow/", tab: "Opportunities", head: "What would make you stronger?", about: "Competitions, open source, research, fellowships and paid projects that suit you, with help to start.", thing: "chalkbag" },
      { href: "/skills/", tab: "What to learn", head: "What should you learn next?", about: "The gaps your saved jobs have in common, hardest first.", thing: "brush" },
    ],
  },
  {
    name: "Jobs", pages: [
      { href: "/jobs/", tab: "The wall", chess: "The board", head: "", about: "" },
      { href: "/today/", tab: "Today's picks", head: "What is worth climbing today?", chess: "Which moves are worth it today?", about: "The few best jobs from this morning's search, with a resume and messages ready for you to check.", thing: "lamp" },
      { href: "/applications/", tab: "As a list", head: "Every job, best fit first", about: "All the jobs you have saved, in one list.", thing: "climber" },
      { href: "/ingest/", tab: "Add one job", head: "Seen a job? Bring it in", about: "Give it the link, the text or a photo. It tells you how well you fit, and why.", thing: "shoes" },
      { href: "/batch/", tab: "Search for many", head: "What is new today?", about: "It reads the companies' own job boards for the work you want, and scores the ones you choose.", thing: "lamp" },
      { href: "/aim/", tab: "Where to aim", head: "Which companies do you want?", about: "Many jobs are talked about before they are posted. Name the companies, show the list to people who know them, and be there first.", thing: "sign" },
      { href: "/companies/", tab: "Companies", head: "Where would you like to work?", about: "The search reads the careers pages of these companies.", thing: "glasses" },
      { href: "/approvals/", tab: "To approve", head: "What needs your yes?", about: "Nothing goes out until you approve it here.", thing: "rope" },
      { href: "/analytics/", tab: "How it is going", head: "What is working?", about: "Which jobs, resumes and messages lead to a conversation.", thing: "glasses" },
    ],
  },
  {
    name: "People", pages: [
      { href: "/contacts/", tab: "People", head: "Who can hold the rope?", chess: "Who is on your side?", about: "People at the places you want to be. One introduction can beat fifty forms.", thing: "rope" },
      { href: "/known/", tab: "Be known", head: "Who thinks of you first?", about: "A useful link now and then, a good conversation, an event with a plan. Small and regular, so that people remember you when something opens.", thing: "guide" },
      { href: "/help/", tab: "Projects to help", head: "Who could use your help?", about: "Researchers and open projects around the world where your own experience would be useful. Give first; the introductions follow.", thing: "sign" },
      { href: "/invite/", tab: "Invite someone", head: "Who else is looking?", about: "Give a friend their own account here. They get their own plan, jobs and drafts, and neither of you sees the other's.", thing: "shoes", who: "owner" },
    ],
  },
  {
    name: "You", pages: [
      { href: "/profile/", tab: "What you have done", head: "What have you done?", about: "Every page and letter is written from these facts, and only these.", thing: "chalkbag" },
      { href: "/wins/", tab: "Your wins", head: "What went well?", about: "Write it down while you remember the number. Your next review, raise and resume are made of these.", thing: "clip" },
      { href: "/answers/", tab: "Answers", head: "What do forms keep asking?", about: "Type it once. It goes on every application you approve, and nothing here is ever guessed.", thing: "chalkbag" },
      { href: "/portfolio/", tab: "Your work", head: "What can you show them?", about: "Your projects, from your website, GitHub or a PDF. Messages link to these.", thing: "chalkbag" },
      { href: "/start/", tab: "Your plan", head: "", about: "", who: "invited" },
      { href: "/playbook/", tab: "Your rules", head: "How should it write for you?", about: "Rules it learned from your edits. None is used until you accept it.", thing: "brush" },
      { href: "/persona/", tab: "What it knows", head: "What does it know about you?", about: "The files your drafts are based on, and old versions of your resume.", thing: "chalkbag", who: "owner" },
      { href: "/config/", tab: "What you want", head: "What is it looking for?", about: "Kinds of job, job sites and who you are.", thing: "glasses" },
      { href: "/plans/", tab: "Plans", head: "Which plan suits you?", about: "Thirty days at a time. You pay once, and nothing renews by itself.", thing: "clip", who: "invited" },
      { href: "/settings/", tab: "Settings", head: "What does it run on?", about: "Your data, the connected services and how the search runs.", thing: "drill" },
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

  const mine = (x: Page) => !x.who || (x.who === "owner") === owner;
  const chess = useLook() === "chess";
  const tabOf = (x: Page) => (chess && !x.head && x.chess) || x.tab;
  const place = PLACES.find(p => p.pages.some(x => bare(x.href) === at));
  const here = PLACES.flatMap(p => p.pages).find(x => bare(x.href) === path);

  return (
    <>
      <header className="bar">
        <Link href="/" className="brand" aria-label={`${NAME}, ${FULL}, today`}><Logo /></Link>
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
        <Link href="/ingest/" className="btn main key">Add a job</Link>
      </header>
      {here && !here.head && place && place.pages.length > 1 && (
        <div className="tabsrow"><nav className="sub" aria-label={place.name}>{place.pages.filter(mine).map(x => <Link key={x.href} href={x.href} aria-current={x === here ? "page" : undefined}>{tabOf(x)}</Link>)}</nav></div>
      )}
      {here?.head && place && (
        <div className="head">
          <div className={`head-in${here.thing ? " has-img" : ""}`}>
            <h1>{(chess && here.chess) || here.head}</h1>
            <p>{here.about}</p>
            {place.pages.length > 1 && (
              <nav className="sub" aria-label={place.name}>
                {place.pages.filter(mine).map(x => <Link key={x.href} href={x.href} aria-current={x === here ? "page" : undefined}>{tabOf(x)}</Link>)}
              </nav>
            )}
          </div>
          {here.thing && <Thing name={here.thing} className="head-img" />}
        </div>
      )}
    </>
  );
}

export const SellerLinks = () => <span className="line" style={{ marginTop: 10, gap: 14 }}><Link href="/plans/">Plans</Link><Link href="/terms/">Terms</Link><Link href="/privacy/">Privacy</Link><Link href="/refunds/">Refunds</Link><Link href="/contact/">Contact</Link></span>;

export function Footer() {
  return (
    <footer className="foot fine">
      {useLook() === "chess" && <p className="word" aria-hidden="true">{FULL.toLowerCase()}</p>}
      {FULL}. Nothing is sent or submitted until you say so. <SellerLinks />
    </footer>
  );
}
