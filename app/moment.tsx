"use client";
import { Hold, Say } from "./components";
import type { Scene, Way } from "../lib/scenes";

/** Where a choice leads: this week, and three years on. */
export function Then({ way }: { way: Way }) {
  return (
    <div className="then" role="status">
      <div><small>This week</small><p>{way.week}</p></div>
      <div className="late"><small>Three years on</small><p>{way.years}</p></div>
    </div>
  );
}

export function Ways({ scene, tried, onPick }: { scene: Scene; tried?: number[]; onPick: (i: number) => void }) {
  return (
    <div className="ways" role="group" aria-label={scene.ask}>
      {scene.ways.map((w, i) => (
        <button key={w.do} onClick={() => onPick(i)}><Say climb={<Hold paint={["yellow", "blue", "mint"][i]} shape={[2, 5, 1][i]} />} chess={<b className="key-of" aria-hidden="true">{"ABC"[i]}</b>} /><span className="grow">{w.do}</span>{tried?.includes(i) && <small>seen</small>}</button>
      ))}
    </div>
  );
}
