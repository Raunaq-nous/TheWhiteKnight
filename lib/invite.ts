import type { Look } from "./look";

/** A first name from a link. Letters, spaces, dots, hyphens and apostrophes only, so a link cannot put a message on the page. */
export function nameFrom(raw: string | null | undefined): string {
  const name = (raw ?? "").normalize("NFC").trim();
  return name.length <= 30 && /^[\p{L}\p{M}]+(?:[ .'\u2019-]{1,2}[\p{L}\p{M}]+){0,2}\.?$/u.test(name) ? name : "";
}

export const codeFrom = (raw: string | null | undefined) => (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);

export function inviteLink(origin: string, code: string, to: string, from: string, look: Look = "climb"): string {
  const q = new URLSearchParams({ invite: code });
  if (nameFrom(to)) q.set("for", nameFrom(to));
  if (nameFrom(from)) q.set("from", nameFrom(from));
  if (look !== "climb") q.set("look", look);
  return `${origin}/welcome/?${q}`;
}
