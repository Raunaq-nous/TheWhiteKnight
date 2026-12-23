"use client";
import type { Application } from "../lib/store";

/** Still water seen from a low bank. The nearer a stone, the better the fit. The orange one is picked. */
const YOU = { x: 500, y: 640 };
const FLAT = 0.6;
const TALL = 1.9;
const reachOf = (gap: number) => 190 + gap * 66;
// Angles that keep neighbours apart, best fit first.
const ANGLES = [90, 38, 142, 66, 116, 22, 158, 80, 50, 128, 30, 150, 102, 58];

export function Stone({ x, y, s, hot }: { x: number; y: number; s: number; hot?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {hot && [1.15, 1.5, 1.9].map(k => <ellipse key={k} cy="14" rx={126 * k} ry={46 * k} className="ripple" opacity={1.1 / k - 0.35} />)}
      <ellipse cx="6" cy="40" rx="122" ry="38" className="shade" />
      <path d="M-126 6C-124 -38 -64 -62 4 -60C78 -58 128 -30 126 4C124 38 62 52 -6 50C-76 48 -127 36 -126 6Z" fill={hot ? "url(#hot)" : "url(#grey)"} />
      <path d="M-84 -26Q-20 -56 58 -42" stroke="#fff" strokeWidth="9" opacity=".45" strokeLinecap="round" fill="none" />
    </g>
  );
}

const short = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

export default function Water({ apps, pickedId, reach, onPick }: { apps: Application[]; pickedId?: string; reach: number; onPick: (id: string) => void }) {
  const placed = apps.slice(0, ANGLES.length).map((app, i) => {
    const gap = 10 - Math.max(4, Math.min(10, app.score));
    const a = (ANGLES[i] * Math.PI) / 180;
    const x = Math.max(100, Math.min(865, YOU.x + reachOf(gap) * Math.cos(a) * 1.05));
    const y = YOU.y - reachOf(gap) * Math.sin(a) * FLAT * TALL;
    return { app, near: 10 - app.score <= reach, x, y, s: 0.2 + 0.4 * Math.max(0, (y + 60) / 700) };
  }).sort((a, b) => a.y - b.y);
  return (
    <svg className="water" viewBox="0 -40 1000 790" preserveAspectRatio="xMidYMax meet" role="group" aria-label="Your jobs as stones in water. The nearer, the better the fit.">
      <defs>
        <radialGradient id="grey" cx=".38" cy=".2" r=".95"><stop offset="0" stopColor="#fbfbf8" /><stop offset=".5" stopColor="#cdd0cf" /><stop offset="1" stopColor="#7f8f98" /></radialGradient>
        <radialGradient id="hot" cx=".38" cy=".2" r=".95"><stop offset="0" stopColor="#ffc58e" /><stop offset=".5" stopColor="#f5853a" /><stop offset="1" stopColor="#b9480f" /></radialGradient>
      </defs>
      <ellipse cx={YOU.x} cy={YOU.y} rx={reachOf(reach) * 1.05} ry={reachOf(reach) * FLAT * TALL} className="reach" />
      {placed.map(({ app, near, x, y, s }) => (
        <g key={app.id} role="button" tabIndex={0} className={`stone${near ? "" : " far"}`} aria-pressed={app.id === pickedId} aria-label={`${app.role}, ${app.company}, fit ${app.score.toFixed(1)}`}
          onClick={() => onPick(app.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(app.id); } }}>
          <Stone x={x} y={y} s={s} hot={app.id === pickedId} />
        </g>
      ))}
      {placed.map(({ app, near, x, y, s }) => (
        <text key={app.id} x={x} y={y + 62 * s + 24} textAnchor="middle" className={`name${app.id === pickedId ? " on" : ""}${near ? "" : " far"}`}>{short(app.company, 22)}</text>
      ))}
      <Stone x={YOU.x} y={YOU.y} s={0.68} />
      <text x={YOU.x} y={YOU.y + 8} textAnchor="middle" className="you">You</text>
    </svg>
  );
}
