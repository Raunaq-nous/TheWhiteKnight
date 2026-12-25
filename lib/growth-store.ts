// What a person learns, practises and writes down: their book, plays, wins and
// goal. Kept in their account on the server, like their jobs, so every device
// shows the same thing.
import { getCache, updateCacheGrowth, wt_saveSettings } from "./data-cache";

export const GROWTH_PARTS = ["book", "log", "plays", "scenes", "wins", "goal"] as const;
export type GrowthPart = (typeof GROWTH_PARTS)[number];
export type Growth = Partial<Record<GrowthPart, unknown>>;

export function readList<T>(part: Exclude<GrowthPart, "goal">): T[] {
  const v = getCache().growth?.[part];
  return Array.isArray(v) ? (v as T[]) : [];
}
export const readGoal = (): string => { const v = getCache().growth?.goal; return typeof v === "string" ? v : ""; };

export function writePart(part: GrowthPart, value: unknown, event?: string): void {
  updateCacheGrowth({ ...getCache().growth, [part]: value });
  if (event) window.dispatchEvent(new Event(event));
  void wt_saveSettings(`growth_${part}`, value);
}
