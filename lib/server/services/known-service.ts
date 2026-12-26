import "server-only";
// Keeps one person's note, talks and events. It sends nothing.
import { z } from "zod";
import { EPISODE, FITS, NO_DRAFT, NOBODY_YET, type EpisodeStage, type Known } from "../../known";
import { getUserSingleton, setUserSingleton } from "../user-singletons";

const KEY = "known", S = (n: number) => z.string().max(n), Id = z.string().min(1).max(60), Url = z.string().max(500).optional().transform(u => (u && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined)), Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Shape = z.object({
  letter: z.object({ topic: S(140), readers: S(200), every: z.union([z.literal(7), z.literal(14), z.literal(30)]), draft: z.object({ format: z.enum(["one", "two", "quote"]), subject: S(200), link: S(500), why: S(2000), link2: S(500), quote: S(600) }), issues: z.array(z.object({ id: Id, at: S(40), subject: S(200), text: S(5000), to: z.array(Id).max(500) })).transform(a => a.slice(-60)) }),
  show: z.object({ who: S(120), problem: S(160), field: S(120), fits: z.array(z.string()).max(10).transform(a => a.filter(f => FITS.some(([k]) => k === f))), episodes: z.array(z.object({ id: Id, name: S(120).min(1), company: S(120), contactId: Id.optional(), stage: z.enum(Object.keys(EPISODE) as [EpisodeStage]), when: Day.optional(), link: Url, thanked: z.boolean().optional() })).max(200) }),
  events: z.array(z.object({ id: Id, name: S(160).min(1), date: Day, link: Url, why: S(300).optional(), meet: z.array(z.object({ name: S(120).min(1), company: S(120), met: z.boolean().optional(), followed: z.boolean().optional() })).max(40) })).max(100),
});
export class KnownError extends Error {}
export function getKnown(email: string): Known { const k = getUserSingleton<Known>(email, KEY); return k ? { letter: { ...NOBODY_YET.letter, ...k.letter, draft: { ...NO_DRAFT, ...k.letter?.draft } }, show: { ...NOBODY_YET.show, ...k.show }, events: k.events ?? [] } : NOBODY_YET; }
export function saveKnown(email: string, raw: unknown): Known {
  const r = Shape.safeParse(raw);
  if (!r.success) throw new KnownError(`That could not be saved: ${r.error.issues[0]?.path.join(" ") || "something"} is not right.`);
  setUserSingleton(email, KEY, r.data); return getKnown(email);
}
