// What you have faced: practised here, or lived for real. Kept in the person's account.
import { KINDS, type Kind, type Scene } from "./scenes";
import { readList, writePart } from "./growth-store";
import { getWins } from "./wins-store";
import { getBook, saveChapter } from "./learn-store";

export type Play = { scene: string; title: string; kind: Kind; chose: string; at: string };

const write = (part: "plays" | "scenes", v: unknown) => writePart(part, v, "careeros-play-change");

export const getPlays = () => readList<Play>("plays");
export const getOwnScenes = () => readList<Scene>("scenes");
export const addPlay = (p: Omit<Play, "at">) => write("plays", [{ ...p, at: new Date().toISOString() }, ...getPlays()]);
export const addOwnScene = (s: Scene) => write("scenes", [s, ...getOwnScenes()]);
export const removeOwnScene = (id: string) => write("scenes", getOwnScenes().filter(s => s.id !== id));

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
