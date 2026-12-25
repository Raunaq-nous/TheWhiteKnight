import "server-only";
// The server side of lib/growth-store.ts: one small record per person.
import { GROWTH_PARTS, type Growth, type GrowthPart } from "../growth-store";
import { getUserSingleton, setUserSingleton } from "./user-singletons";

const KEY = "growth", MOST = 600_000, KEEP: Record<GrowthPart, number> = { book: 200, log: 5000, plays: 1000, scenes: 200, wins: 1000, goal: 0 };
export const getGrowth = (email: string): Growth => getUserSingleton<Growth>(email, KEY) ?? {};
export const isGrowthPart = (p: string): p is GrowthPart => (GROWTH_PARTS as readonly string[]).includes(p);

/** Saves one part. Returns what is wrong, or null. */
export function saveGrowth(email: string, part: string, value: unknown): string | null {
  if (!isGrowthPart(part)) return "Unknown kind of data";
  if (part === "goal" ? typeof value !== "string" : !Array.isArray(value) || value.some(v => !v || typeof v !== "object")) return "That is not the right shape";
  // The answers are kept oldest first, everything else newest first.
  const kept = part === "goal" ? (value as string).trim().slice(0, 200) : part === "log" ? (value as unknown[]).slice(-KEEP.log) : (value as unknown[]).slice(0, KEEP[part]);
  if (JSON.stringify(kept).length > MOST) return "That is too much to keep";
  setUserSingleton(email, KEY, { ...getGrowth(email), [part]: kept });
  return null;
}
export function restoreGrowth(email: string, g: unknown): void {
  if (g && typeof g === "object") for (const [k, v] of Object.entries(g)) saveGrowth(email, k, v);
}
