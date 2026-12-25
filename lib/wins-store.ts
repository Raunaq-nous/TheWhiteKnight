// Small things that went well, written down when they happen. They become the facts of the next resume or review.
import { getProfile, saveProfile } from "./profile";
import { readGoal, readList, writePart } from "./growth-store";
import type { Kind } from "./scenes";

export type Win = { id: string; text: string; at: string; inProfile?: boolean; kind?: Kind };

export const getWins = (): Win[] => readList<Win>("wins");
const save = (w: Win[]) => writePart("wins", w, "careeros-wins-change");
export function addWin(text: string, kind?: Kind) {
  save([{ id: `w${Date.now()}`, text: text.trim(), at: new Date().toISOString(), ...(kind && { kind }) }, ...getWins()]);
}
export const removeWin = (id: string) => save(getWins().filter(w => w.id !== id));

/** Adds the win to the role you hold now, so every later draft can use it. False when there is no role to add it to. */
export function winToProfile(id: string): boolean {
  const win = getWins().find(w => w.id === id), profile = getProfile();
  const role = profile?.experience.find(e => e.current) ?? profile?.experience[0];
  if (!win || !profile || !role) return false;
  void saveProfile({ ...profile, experience: profile.experience.map(e => (e === role ? { ...e, bullets: [e.bullets.trimEnd(), win.text].filter(Boolean).join("\n") } : e)) });
  save(getWins().map(w => (w.id === id ? { ...w, inProfile: true } : w)));
  return true;
}

export const getGoal = readGoal;
export const saveGoal = (text: string) => writePart("goal", text.trim());
