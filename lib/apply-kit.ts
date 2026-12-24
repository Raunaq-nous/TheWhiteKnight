// THE APPLICATION KIT: every question on one job's form with its answer and who
// gave it. The person approves it once; the browser extension then fills
// exactly that, and nothing else. Pure and client-safe.

import type { AnswerFrom, FormQuestion } from "./answer-sheet";

export type KitItem = FormQuestion & { from: AnswerFrom; answer: string | string[]; why?: string; personal?: boolean; toCheck?: string[] };
export type ApplyKit = {
  appId: string; system: "greenhouse"; board: string; job: string; applyUrl: string; company: string; role: string; readAt: string;
  items: KitItem[]; aiRule: string | null; notes: string[];
  resume: { ready: boolean; fileName: string; pages?: number; note?: string };
  approvedAt: string | null;
};

export type FormRef = { board: string; job: string };
const HOST = /^(job-boards|boards)(\.eu)?\.greenhouse\.io$/;
/** The board and job a Greenhouse page is for, from its address: the hosted page or the form inside a company's own site. */
export function greenhouseRef(raw: string): FormRef | null {
  let u: URL; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || !HOST.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/([\w-]+)\/jobs\/(\d+)/);
  if (m) return { board: m[1].toLowerCase(), job: m[2] };
  const board = u.searchParams.get("for"), job = u.searchParams.get("token");
  return u.pathname.startsWith("/embed/job_app") && board && /^[\w-]+$/.test(board) && job && /^\d+$/.test(job) ? { board: board.toLowerCase(), job } : null;
}
export const jobIdIn = (url: string): string | null => greenhouseRef(url)?.job ?? url.match(/[?&]gh_jid=(\d+)/)?.[1] ?? null;
/** Opens the form itself for every company, also those that show it only inside their own site. */
export const formUrl = (r: FormRef) => `https://job-boards.greenhouse.io/embed/job_app?for=${r.board}&token=${r.job}`;

export const answered = (i: Pick<KitItem, "answer">) => (Array.isArray(i.answer) ? i.answer.length > 0 : i.answer.trim().length > 0);
export const countKit = (k: ApplyKit) => {
  const asked = k.items.filter(i => i.from !== "skip");
  return { asked: asked.length, ready: asked.filter(i => (i.from === "resume" ? k.resume.ready : answered(i))).length, yours: asked.filter(i => i.required && (i.from === "resume" ? !k.resume.ready : !answered(i))).length };
};
