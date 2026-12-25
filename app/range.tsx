"use client";
import { Piece } from "./components";
import type { Kind } from "../lib/scenes";

type Met = { id: Kind; name: string; lived: number; played: number };

/** Eight kinds of moment, eight squares. A pawn that crosses all eight becomes a queen. */
export function Range({ map, current, onPick, label }: { map: Met[]; current?: Kind; onPick?: (id: Kind) => void; label?: string }) {
  const row = [...map.filter(k => k.lived), ...map.filter(k => !k.lived && k.played), ...map.filter(k => !k.lived && !k.played)];
  const met = row.filter(k => k.lived || k.played).length;
  const inside = (k: Met, i: number) => <>
    {i === Math.max(0, met - 1) && met < 8 ? <Piece name="pawn" /> : i === 7 ? <Piece name="queen" className={met < 8 ? "ghost" : ""} /> : null}
    <span>{k.name}<small>{k.lived ? `${k.lived} lived` : k.played ? `${k.played} practised` : "not yet"}</small></span>
  </>;
  const look = (k: Met) => (k.lived ? "lived" : k.played ? "tried" : "never");
  return (
    <div className="range" role={label ? "img" : "group"} aria-label={label ?? "Your range"}>
      {row.map((k, i) => onPick
        ? <button key={k.id} className={look(k)} aria-pressed={k.id === current} onClick={() => onPick(k.id)}>{inside(k, i)}</button>
        : <div key={k.id} className={look(k)}>{inside(k, i)}</div>)}
    </div>
  );
}
