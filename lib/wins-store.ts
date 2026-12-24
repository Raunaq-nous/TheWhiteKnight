// Small things that went well, written down when they happen. They become the facts of the next resume or review.
import { getProfile, saveProfile } from "./profile";
import type { Kind } from "./scenes";

export type Win = { id: string; text: string; at: string; inProfile?: boolean; kind?: Kind };

const WINS = "careeros_wins";
const GOAL = "careeros_goal";

export function getWins(): Win[] {
  if (typeof window === "undefined") return [];
  try { const v = JSON.parse(localStorage.getItem(WINS) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function save(w: Win[]) {
  localStorage.setItem(WINS, JSON.stringify(w));
  window.dispatchEvent(new Event("careeros-wins-change"));
}
export function addWin(text: string, kind?: Kind) {
  save([{ id: `w${Date.now()}`, text: text.trim(), at: new Date().toISOString(), ...(kind && { kind }) }, ...getWins()]);
}
export const removeWin = (id: string) => save(getWins().filter(w => w.id !== id));

/** Adds the win to the role you hold now, so every later draft can use it. False when there is no role to add it to. */
export function winToProfile(id: string): boolean {
  const win = getWins().find(w => w.id === id), profile = getProfile();
  const role = profile?.experience.find(e => e.current) ?? profile?.experience[0];
  if (!win || !profile || !role) return false;
  role.bullets = [role.bullets.trimEnd(), win.text].filter(Boolean).join("\n");
  saveProfile(profile);
  save(getWins().map(w => (w.id === id ? { ...w, inProfile: true } : w)));
  return true;
}

export const getGoal = () => (typeof window === "undefined" ? "" : localStorage.getItem(GOAL) ?? "");
export const saveGoal = (text: string) => localStorage.setItem(GOAL, text.trim());
