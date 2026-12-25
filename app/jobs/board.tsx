"use client";
import type { Application } from "../../lib/store";
import { Piece, STAGE, Status } from "../components";

/** Each rank is a stage, nearest to an offer at the top. The bigger the piece, the better the fit. */
const RANKS: Status[] = ["offer", "interview", "applied", "reviewed", "sourced"];
const FILES = 7;

const short = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

export default function Board({ apps, pickedId, reach, onPick }: { apps: Application[]; pickedId?: string; reach: number; onPick: (id: string) => void }) {
  const gone = apps.filter(a => a.status === "rejected").slice(0, FILES);
  const piece = (app: Application, style: React.CSSProperties) => (
    <button key={app.id} type="button" className={`job${10 - app.score <= reach || app.status === "rejected" ? "" : " far"}`} style={style} aria-pressed={app.id === pickedId}
      aria-label={`${app.role}, ${app.company}. ${STAGE[app.status].name}. Fit ${app.score.toFixed(1)}`} onClick={() => onPick(app.id)}>
      <Piece name={STAGE[app.status].piece} className={app.status === "rejected" ? "down" : ""} />
      <span>{short(app.company, 14)}</span>
    </button>
  );
  return (
    <div className="table" role="group" tabIndex={0} aria-label="Your jobs on the board. The higher, the nearer to an offer. The bigger, the better the fit.">
      <div className="chess">
        {RANKS.map((s, r) => <small key={s} style={{ gridArea: `${r + 1} / 1` }}>{STAGE[s].name}</small>)}
        {RANKS.flatMap((s, r) => {
          const here = apps.filter(a => a.status === s).slice(0, FILES);
          return here.map((app, i) => piece(app, { gridArea: `${r + 1} / ${Math.round(((i + 0.5) * FILES) / here.length - 0.5 + (here.length % 2 && here.length < 4 ? [1, -1, 0, 1, -1][r] : 0)) + 2}`, "--p": `${52 + Math.max(0, app.score - 4) * 11}px` } as React.CSSProperties));
        })}
      </div>
      {gone.length > 0 && <div className="gone"><small>{STAGE.rejected.name}</small>{gone.map(a => piece(a, { "--p": "62px" } as React.CSSProperties))}</div>}
    </div>
  );
}
