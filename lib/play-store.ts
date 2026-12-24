// What you have faced: practised here, or lived for real. Kept in this browser only.
import { KINDS, type Kind, type Scene } from "./scenes";
import { getWins } from "./wins-store";
import { getBook, saveChapter } from "./learn-store";

export type Play = { scene: string; title: string; kind: Kind; chose: string; at: string };

const PLAYS = "careeros_plays";
const OWN = "careeros_scenes";

function read<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try { const v = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(key: string, v: unknown) {
  localStorage.setItem(key, JSON.stringify(v));
  window.dispatchEvent(new Event("careeros-play-change"));
}

export const getPlays = () => read<Play>(PLAYS);
export const getOwnScenes = () => read<Scene>(OWN);
export const addPlay = (p: Omit<Play, "at">) => write(PLAYS, [{ ...p, at: new Date().toISOString() }, ...getPlays()]);
export const addOwnScene = (s: Scene) => write(OWN, [s, ...getOwnScenes()]);
export const removeOwnScene = (id: string) => write(OWN, getOwnScenes().filter(s => s.id !== id));

/** Your range: for each kind of moment, how often you lived it and how many you practised. Practice is never counted as life. */
export function range(plays = getPlays(), wins = getWins()) {
  return KINDS.map(k => ({
    ...k,
    lived: wins.filter(w => w.kind === k.id).length,
    played: new Set(plays.filter(p => p.kind === k.id).map(p => p.scene)).size,
  }));
}

/** Puts what a moment taught you into your book, so it is asked again before it fades. */
export function keepLesson(s: Scene) {
  const old = getBook().find(c => c.id === "played"), now = new Date().toISOString();
  if (old?.lines.some(l => l.id === `played-${s.id}`)) return;
  const chapter = old ?? { id: "played", skill: "Career moments", title: "What playing taught me", world: "", lines: [], learnedAt: now };
  saveChapter({ ...chapter, lines: [...chapter.lines, { ...s.lesson, id: `played-${s.id}`, learnedAt: now }] });
}
export const hasLesson = (s: Scene) => !!getBook().find(c => c.id === "played")?.lines.some(l => l.id === `played-${s.id}`);
