"use client";
import type { Application } from "../../lib/store";
import { Hold, STAGE, Status, shapeOf } from "../components";

/** Where each stage sits, from the top. The mat is where a "no" lands. */
const LEVEL: Record<Status, number> = { offer: 11, interview: 27, applied: 43.5, reviewed: 60, sourced: 75.5, rejected: 93 };
const CLIMB: Status[] = ["offer", "interview", "applied", "reviewed", "sourced"];
export const MOST = 26;

const short = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

export default function Wall({ apps, pickedId, reach, onPick }: { apps: Application[]; pickedId?: string; reach: number; onPick: (id: string) => void }) {
  const crowd = Math.max(1, ...CLIMB.map(s => apps.filter(a => a.status === s).length));
  const placed = [...CLIMB, "rejected" as Status].flatMap((status, row) => {
    const here = apps.filter(a => a.status === status).slice(0, 7);
    return here.map((app, i) => {
      const step = 78 / here.length;
      const shift = here.length > 1 ? 0 : [18, -14, 8, -20, 14, 0][row];
      const x = 19 + step * (i + 0.5) + shift + (row % 2 ? 2.5 : -2.5);
      const size = (status === "rejected" ? 34 : 34 + Math.max(0, app.score - 4) * 9.5) * (crowd > 4 ? 0.8 : 1);
      return { app, x, y: LEVEL[status] + (status === "rejected" ? 0 : [1.5, -1.5, 0][i % 3]), size, near: 10 - app.score <= reach };
    });
  });
  const on = placed.find(p => p.app.id === pickedId);

  return (
    <div className="wall" role="group" aria-label="Your jobs on the wall. The higher, the nearer to an offer. The bigger, the better the fit.">
      {CLIMB.map(s => <div key={s} className="level" style={{ top: `${LEVEL[s] - 8}%` }}>{STAGE[s].name}</div>)}
      <div className="floor"><p>{STAGE.rejected.name}</p></div>
      {placed.map(({ app, x, y, size, near }) => (
        <button key={app.id} type="button" className={`job${near ? "" : " far"}${app.status === "rejected" ? " down" : ""}`} style={{ left: `${x}%`, top: `${y}%`, "--s": size } as React.CSSProperties}
          aria-pressed={app.id === pickedId} aria-label={`${app.role}, ${app.company}. ${STAGE[app.status].name}. Fit ${app.score.toFixed(1)}`} onClick={() => onPick(app.id)}>
          <Hold paint={STAGE[app.status].paint} shape={shapeOf(app.id)} />
          <span>{short(app.company, crowd > 4 ? 12 : 18)}</span>
        </button>
      ))}
      {on && on.app.status !== "rejected" && (
        <img src="/wall/climber.webp" alt="" className={`climber${on.x < 24 ? " flip" : ""}`} style={{ left: `${on.x}%`, top: `${on.y}%` }} />
      )}
    </div>
  );
}
