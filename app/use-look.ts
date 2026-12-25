"use client";
import { useSyncExternalStore } from "react";
import { LOOK_KEY, type Look } from "../lib/look";

const now = (): Look => (document.documentElement.dataset.look === "chess" ? "chess" : "climb");
const listen = (f: () => void) => { window.addEventListener("look", f); return () => window.removeEventListener("look", f); };

export const useLook = () => useSyncExternalStore<Look>(listen, now, () => "climb");

export function setLook(look: Look) {
  document.documentElement.dataset.look = look;
  try { localStorage.setItem(LOOK_KEY, look); } catch {}
  window.dispatchEvent(new Event("look"));
}
